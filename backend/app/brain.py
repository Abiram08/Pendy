"""What Pendy asks the models. Each function backs one visible feature."""

from . import config, sarvam

STYLE = (
    "You are Pendy, a calm helper for people who keep putting a task off. "
    "Be warm, short and concrete. Never lecture, never guilt-trip. "
    "Never invent facts such as dates, amounts, names or ID numbers: use only what you are given."
)


def _obj(props: dict) -> dict:
    return {"type": "object", "properties": props, "required": list(props), "additionalProperties": False}


STR = {"type": "string"}
STR_LIST = {"type": "array", "items": STR}


def _lang_rule(lang: str) -> str:
    return f"Write every user-facing sentence in {config.lang_name(lang)}."


# ---------- Capture ----------

async def parse_task(text: str, today: str, lang: str) -> dict:
    schema = _obj({"title": STR, "due": STR, "tags": STR_LIST})
    return await sarvam.chat(
        [
            {"role": "system", "content": STYLE},
            {
                "role": "user",
                "content": (
                    f"Today is {today}. Turn what the person said into one task.\n"
                    "title: a short imperative task title in the same language they used (max 10 words).\n"
                    "due: the deadline as YYYY-MM-DD if they gave or implied one, else an empty string.\n"
                    "tags: 0-2 lowercase one-word English tags such as home, study, money, work.\n\n"
                    f"They said: {text}"
                ),
            },
        ],
        schema=schema,
        reasoning="none",
        max_tokens=400,
    )


async def read_notice(markdown: str, today: str, lang: str) -> dict:
    detail = _obj({"label": STR, "why": STR})
    when = _obj({"label": STR, "date": STR})
    schema = _obj(
        {
            "title": STR,
            "due": STR,
            "issuer": STR,
            "summary": STR,
            "required_details": {"type": "array", "items": detail},
            "documents_to_attach": STR_LIST,
            "key_dates": {"type": "array", "items": when},
            "amounts": STR_LIST,
            "first_step": STR,
        }
    )
    return await sarvam.chat(
        [
            {"role": "system", "content": STYLE},
            {
                "role": "user",
                "content": (
                    f"Today is {today}. Below is a document a person received (a notice, form, bill or letter), "
                    "as Markdown from OCR. Work out what they must do.\n"
                    "title: one short English task title starting with a verb, e.g. 'Apply for the merit scholarship'.\n"
                    "due: the final deadline as YYYY-MM-DD, or empty if none.\n"
                    "issuer: who sent it.\n"
                    "summary: 2-3 plain English sentences explaining what it is and what to do.\n"
                    "required_details: personal details the person must provide to respond (label in English, why in a few words).\n"
                    "documents_to_attach: documents they must attach.\n"
                    "key_dates: every date in the document, YYYY-MM-DD.\n"
                    "amounts: every money amount exactly as written.\n"
                    f"first_step: one tiny first action that takes under 2 minutes, in {config.lang_name(lang)}.\n\n"
                    f"DOCUMENT:\n{markdown[:12000]}"
                ),
            },
        ],
        schema=schema,
        max_tokens=4000,
    )


# ---------- Prism decisions ----------

URGENCY_LEVELS = ["can wait", "this month", "this week", "soon", "urgent"]


async def urgency(title: str, due: str, today: str, context: str = "") -> dict:
    state = f"Today: {today}\nTask: {title}\nDeadline: {due or 'none given'}\nContext: {context[:1500]}"
    answers = await sarvam.decide(
        state,
        {
            "urgency": {
                "type": "score",
                "instructions": "How urgently should this person act, considering the deadline and the cost of missing it?",
                "criteria": [
                    "Can wait: no deadline or months away, little cost to delay",
                    "This month: deadline in a few weeks",
                    "This week: deadline within about 7 days or a real cost to delay",
                    "Soon: deadline in 2-3 days or a penalty, loss of money or opportunity",
                    "Urgent: due today or tomorrow, or already overdue",
                ],
            }
        },
    )
    ans = answers.get("urgency", {})
    level = _score_index(ans)
    return {"level": level, "label": URGENCY_LEVELS[level], "confidence": ans.get("confidence")}


def _score_index(ans: dict) -> int:
    score = ans.get("score")
    if isinstance(score, (int, float)):
        value = int(round(score))
        # Prism may count levels from 0 or from 1.
        if value >= len(URGENCY_LEVELS):
            value = len(URGENCY_LEVELS) - 1
        return max(0, value)
    if isinstance(score, str):
        for i, name in enumerate(URGENCY_LEVELS):
            if score.lower().startswith(name.split()[0]):
                return i
    return 2


REASONS = {
    "too_big": "The task feels too big, overwhelming or has too many parts",
    "dont_know": "They do not know how to do it, what to write, or where to start",
    "dont_feel": "They just do not feel like it: boring, unpleasant, low energy or low mood",
    "not_today": "Bad timing: busy today, no time now, want to do it on another day",
}


async def classify_reason(text: str) -> dict:
    answers = await sarvam.decide(
        f"A person was asked why they want to postpone a task. They answered: {text}",
        {"reason": {"type": "choice", "instructions": "Which reason best matches their answer?", "criteria": REASONS}},
    )
    ans = answers.get("reason", {})
    choice = ans.get("choice")
    return {"reason": choice if choice in REASONS else "too_big", "confidence": ans.get("confidence")}


async def made_progress(task: str, said: str) -> float:
    answers = await sarvam.decide(
        f"Task: {task}\nAfter a 10-minute work session the person said: {said}",
        {"progress": {"type": "noul", "instructions": "Did the person make any real progress on the task?"}},
    )
    return float(answers.get("progress", {}).get("noul", 0.5))


# ---------- Later: too big ----------

DREAD_SIZE = {
    1: "a step that takes about 5 minutes",
    2: "a step that takes about 3 minutes",
    3: "a step that takes about 2 minutes",
    4: "a very small step that takes about 1 minute",
    5: "the tiniest possible step, under 30 seconds, like opening a file",
}


async def tiny_step(title: str, context: str, lang: str, dread: int) -> dict:
    schema = _obj({"step": STR, "why": STR, "next_steps": STR_LIST})
    return await sarvam.chat(
        [
            {"role": "system", "content": STYLE + " " + _lang_rule(lang)},
            {
                "role": "user",
                "content": (
                    f"Task: {title}\nContext: {context[:3000] or 'none'}\n"
                    f"The person rates their dread {dread}/5. Give {DREAD_SIZE.get(dread, DREAD_SIZE[3])} that starts this task. "
                    "step: one physical, specific action. why: one short line on why this is a good first move. "
                    "next_steps: the next 3 small steps after it."
                ),
            },
        ],
        schema=schema,
        reasoning="none",
        max_tokens=800,
    )


# ---------- Later: don't know how ----------

async def missing_details(title: str, source: str, lang: str) -> dict:
    q = _obj({"id": STR, "question": STR, "hint": STR})
    schema = _obj({"questions": {"type": "array", "items": q}})
    return await sarvam.chat(
        [
            {"role": "system", "content": STYLE},
            {
                "role": "user",
                "content": (
                    f"Task: {title}\nSource document:\n{source[:8000] or 'none'}\n\n"
                    "To write this for the person, which personal details are missing? Ask at most 5 short questions, "
                    "most important first. Skip anything already in the document. "
                    f"id: snake_case English key. question: in {config.lang_name(lang)}. hint: an example answer format in {config.lang_name(lang)}."
                ),
            },
        ],
        schema=schema,
        reasoning="none",
        max_tokens=1000,
    )


async def write_draft(title: str, source: str, answers: dict, lang: str) -> dict:
    schema = _obj({"subject": STR, "body": STR})
    facts = "\n".join(f"- {k}: {v}" for k, v in answers.items() if v)
    return await sarvam.chat(
        [
            {"role": "system", "content": STYLE},
            {
                "role": "user",
                "content": (
                    f"Task: {title}\nSource document:\n{source[:8000] or 'none'}\n\n"
                    f"Details from the person (may be in an Indian language; keep names and numbers exact, "
                    f"write names in English letters):\n{facts or 'none'}\n\n"
                    f"Write the first draft they need (letter, application, email or reply) in {config.lang_name(lang)}. "
                    "Use a polite, formal tone suitable for the recipient. Include the date, reference numbers and amounts "
                    "exactly as in the source. Where a needed detail is missing, write a clear placeholder like [your address]. "
                    "body: the full draft with line breaks. subject: a short subject line."
                ),
            },
        ],
        schema=schema,
        max_tokens=4000,
    )


async def check_draft(draft: str, source: str, answers: dict) -> dict:
    """Second model (Token Factory) cross-checks dates, amounts, names and numbers."""
    issue = _obj({"what": STR, "in_draft": STR, "expected": STR})
    schema = _obj({"ok": {"type": "boolean"}, "issues": {"type": "array", "items": issue}, "summary": STR})
    facts = "\n".join(f"- {k}: {v}" for k, v in answers.items() if v)
    return await sarvam.chat(
        [
            {
                "role": "system",
                "content": "You are a careful proofreader. Compare a draft against its sources. Report only real mismatches.",
            },
            {
                "role": "user",
                "content": (
                    f"SOURCE DOCUMENT:\n{source[:8000] or 'none'}\n\nDETAILS GIVEN BY THE PERSON:\n{facts or 'none'}\n\n"
                    f"DRAFT:\n{draft[:6000]}\n\n"
                    "Check every date, deadline, money amount, name, reference or ID number in the draft. "
                    "List each one that is wrong, missing from the sources, or contradicts them. "
                    "Placeholders in square brackets are fine. ok is true only if there are no issues. "
                    "summary: one short English sentence."
                ),
            },
        ],
        model=config.CHECK_MODEL,
        schema=schema,
        reasoning="none",
        max_tokens=1500,
        temperature=0,
    )


# ---------- Later: don't feel like it ----------

async def pep_line(title: str, lang: str) -> str:
    return await sarvam.chat(
        [
            {"role": "system", "content": STYLE + " " + _lang_rule(lang)},
            {
                "role": "user",
                "content": (
                    f"The person is about to start a 10-minute session on: {title}. They don't feel like it. "
                    "Say two short spoken sentences: acknowledge the feeling, then invite them to just do 10 minutes "
                    "and stop after if they want. No emojis."
                ),
            },
        ],
        model=config.CHAT_MODEL_FAST,
        reasoning=None,
        max_tokens=200,
        temperature=0.7,
    )


async def checkin_reply(title: str, said: str, progressed: bool, lang: str) -> str:
    mood = "They made progress: celebrate briefly and name the next tiny step." if progressed else (
        "They did not get far: be kind, say starting counts, and offer one tiny step for next time."
    )
    return await sarvam.chat(
        [
            {"role": "system", "content": STYLE + " " + _lang_rule(lang)},
            {"role": "user", "content": f"Task: {title}\nAfter 10 minutes they said: {said}\n{mood} Two short spoken sentences."},
        ],
        model=config.CHAT_MODEL_FAST,
        reasoning=None,
        max_tokens=200,
        temperature=0.7,
    )


# ---------- Later: not today ----------

async def if_then_plan(title: str, when: str, where: str, lang: str) -> dict:
    schema = _obj({"plan": STR, "first_action": STR})
    return await sarvam.chat(
        [
            {"role": "system", "content": STYLE + " " + _lang_rule(lang)},
            {
                "role": "user",
                "content": (
                    f"Task: {title}\nThe person will do it at: {when}\nPlace: {where or 'not given'}\n"
                    "Write an implementation intention. plan: one sentence of the form 'If it is <time> and I am <place>, "
                    "then I will <first concrete action>.' first_action: the concrete first action alone."
                ),
            },
        ],
        schema=schema,
        reasoning="none",
        max_tokens=400,
    )


# ---------- Reminders ----------

async def reminder_line(title: str, step: str, reward: str, lang: str) -> str:
    extra = f"Their first tiny step: {step}. " if step else ""
    extra += f"When they finish they get: {reward}. Mention it." if reward else ""
    return await sarvam.chat(
        [
            {"role": "system", "content": STYLE + " " + _lang_rule(lang)},
            {
                "role": "user",
                "content": (
                    f"It is reminder time for the task: {title}. {extra}\n"
                    "Say one or two short, friendly spoken sentences that nudge them to start right now. No emojis."
                ),
            },
        ],
        model=config.CHAT_MODEL_FAST,
        reasoning=None,
        max_tokens=150,
        temperature=0.7,
    )
