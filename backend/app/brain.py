"""What Pendy asks the models. Each function backs one visible feature."""

import re
from datetime import date, timedelta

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
    start = date.fromisoformat(today)
    days = [start + timedelta(n) for n in range(14)]
    calendar = ", ".join(f"{d.strftime('%A')} {d.isoformat()}" for d in days)
    task = await sarvam.chat(
        [
            {"role": "system", "content": STYLE},
            {
                "role": "user",
                "content": (
                    f"Today is {start.strftime('%A')} {today}. The next 14 days: {calendar}.\n"
                    "Turn what the person said into one task.\n"
                    "title: a short imperative task title in the same language they used (max 10 words).\n"
                    "due: the deadline as YYYY-MM-DD if they gave or implied one (look weekdays up in the list above), "
                    "else an empty string.\n"
                    "tags: 0-2 lowercase one-word English tags such as home, study, money, work.\n\n"
                    f"They said: {text}"
                ),
            },
        ],
        schema=schema,
        reasoning="none",
        max_tokens=400,
    )
    if task.get("due", "") < today:  # a deadline in the past is a misread, not something they said
        task["due"] = ""
    return task


DUMP_WHO = ["pendy", "you"]


_WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]


def _weekday_date(words: str, today: date) -> str:
    """'by Friday' -> the coming Friday; 'tomorrow' -> tomorrow. Empty when the words name no such day."""
    low = words.lower()
    if "tomorrow" in low:
        return (today + timedelta(1)).isoformat()
    if re.search(r"\btoday\b|\btonight\b", low):
        return today.isoformat()
    for n, name in enumerate(_WEEKDAYS):
        if re.search(rf"\b{name[:3]}(?:{name[3:]})?\b", low):
            ahead = (n - today.weekday()) % 7
            if ahead == 0 or "next" in low.split():
                ahead = ahead or 7
            return (today + timedelta(ahead)).isoformat()
    return ""


async def triage(text: str, today: str, now: str, lang: str) -> dict:
    """Splits a brain dump into tasks and decides which ones the agent can do by itself."""
    item = _obj(
        {
            "title": STR,
            "deadline_words": STR,
            "due": STR,
            "tags": STR_LIST,
            "who": {"type": "string", "enum": DUMP_WHO},
            "goal": STR,
            "first_step": STR,
            "remind_at": STR,
        }
    )
    schema = _obj({"items": {"type": "array", "items": item}, "summary": STR})
    start = date.fromisoformat(today)
    calendar = ", ".join(f"{d.strftime('%A')} {d.isoformat()}" for d in (start + timedelta(n) for n in range(14)))
    out = await sarvam.chat(
        [
            {"role": "system", "content": STYLE},
            {
                "role": "user",
                "content": (
                    f"Today is {start.strftime('%A')} {today}, the time is {now}. The next 14 days: {calendar}.\n"
                    "The person dumped everything they are putting off. Split it into separate tasks (at most 8), "
                    "in the order they said them. For each:\n"
                    "title: short imperative title in the language they used (max 10 words).\n"
                    "deadline_words: the words they used for this task's deadline, in English (e.g. 'by Friday', 'on Monday', "
                    "'by 5 January', 'tomorrow'), or empty if they gave none.\n"
                    "due: deadline as YYYY-MM-DD only if they gave or implied one (look weekdays up above), else empty. Never guess.\n"
                    "tags: 0-2 lowercase one-word English tags such as college, money, home, job, family.\n"
                    "who: 'pendy' when an AI agent can do the real work by writing: an email, letter, application, message, "
                    "reply, plan, checklist, bill split or translation that the person only has to check and send. "
                    "'you' when it needs the person's body, money or presence: paying, calling, buying, going somewhere, "
                    "studying, practising, cleaning, submitting in person.\n"
                    "goal: for 'pendy', one clear instruction for the agent in English that keeps every detail they gave "
                    "(names, amounts, dates, who it goes to). Add nothing they did not say. For 'you', empty.\n"
                    f"first_step: for 'you', one tiny first action under 2 minutes, in {config.lang_name(lang)}. For 'pendy', empty.\n"
                    "remind_at: for 'you', a sensible local time YYYY-MM-DDTHH:MM after now and before the deadline "
                    "(daytime, 08:00-21:00), else empty. For 'pendy', empty.\n"
                    f"summary: one warm sentence in {config.lang_name(lang)} on what Pendy will do and what is left for them.\n\n"
                    f"They said: {text}"
                ),
            },
        ],
        schema=schema,
        # With a schema the API skips reasoning; "low" only spent the token budget and cut the answer short.
        reasoning="none",
        temperature=0.2,
        max_tokens=6000,
    )
    stamp = f"{today}T{now}"
    items = []
    for i in out.get("items", [])[:8]:
        if not str(i.get("title", "")).strip():
            continue
        words = str(i.get("deadline_words", "")).strip()
        due = i.get("due", "") if re.fullmatch(r"\d{4}-\d{2}-\d{2}", i.get("due", "") or "") and i["due"] >= today else ""
        # No deadline words, no deadline; weekday maths is done here, exactly, not by the model.
        due = (_weekday_date(words, start) or due) if words else ""
        remind = i.get("remind_at", "") or ""
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}", remind) or remind <= stamp or (due and remind[:10] > due):
            remind = ""
        who = i.get("who") if i.get("who") in DUMP_WHO else "you"
        if who == "you" and not remind:
            # Every task left to the person gets a nudge: the evening before the deadline, else tomorrow evening.
            day = date.fromisoformat(due) - timedelta(1) if due else start + timedelta(1)
            remind = f"{max(day, start).isoformat()}T19:00"
            if remind <= stamp:
                remind = f"{(start + timedelta(1)).isoformat()}T09:00" if not due or due > today else ""
        goal = str(i.get("goal", "")).strip()
        if who == "pendy" and not goal:
            goal = i["title"]
        items.append(
            {
                "title": str(i["title"])[:200],
                "due": due,
                "tags": [str(t)[:20] for t in (i.get("tags") or [])[:2]],
                "who": who,
                "goal": goal[:1000] if who == "pendy" else "",
                "first_step": str(i.get("first_step", ""))[:200] if who == "you" else "",
                "remind_at": remind if who == "you" else "",
            }
        )
    return {"items": items, "summary": str(out.get("summary", ""))[:400]}


async def read_job(post: str, resume: str, role: str, today: str, lang: str) -> dict:
    status = {"type": "string", "enum": ["meets", "does_not_meet", "unknown"]}
    rule = _obj({"rule": STR, "status": status, "evidence": STR})
    schema = _obj(
        {
            "company": STR,
            "role": STR,
            "title": STR,
            "due": STR,
            "due_text": STR,
            "eligibility": {"type": "array", "items": rule},
            "required_skills": STR_LIST,
            "missing_skills": STR_LIST,
            "how_to_apply": STR,
            "apply_to": STR,
            "asks_for": STR_LIST,
            "summary": STR,
            "first_step": STR,
        }
    )
    return await sarvam.chat(
        [
            {"role": "system", "content": STYLE},
            {
                "role": "user",
                "content": (
                    f"Today is {today}. A college student targeting '{role or 'software roles'}' pasted a job or internship post. "
                    "Compare it with their resume. Use ONLY what is written in the two texts.\n"
                    "company, role: as written in the post.\n"
                    "title: short task title, e.g. 'Apply: SDE Intern at Acme'.\n"
                    "due: application deadline as YYYY-MM-DD, or empty if the post gives none. Never guess.\n"
                    "due_text: the deadline words exactly as written, or empty.\n"
                    "eligibility: each rule about WHO may apply (degree, branch, batch, CGPA, backlogs, location, availability, start date); "
                    "rule: copied word for word from the post. Not stipend, perks, skills or open invitations ('X can also apply'). "
                    "status 'meets' or 'does_not_meet' ONLY if the resume states the fact; otherwise 'unknown'. "
                    "A rule that allows several values (e.g. '2027 or 2028', 'CSE/IT/ECE') is met if ANY one matches. "
                    "A degree written as '2023 - 2027' means the student graduates (batch / year of passing) in 2027. "
                    "Before writing 'does_not_meet', re-read the rule and the resume: only use it when they clearly conflict. "
                    "evidence: the resume words you relied on, or 'not in resume'.\n"
                    "required_skills: skills the post asks for.\n"
                    "missing_skills: required skills the resume does not mention.\n"
                    "how_to_apply: how to apply, as written. apply_to: the exact email address or link from the post; "
                    "if it gives none but starts with 'Job link:', use that link; otherwise empty.\n"
                    "asks_for: what the application must include (cover letter, resume, subject line format...).\n"
                    "summary: 2 plain English sentences.\n"
                    f"first_step: one tiny first action under 2 minutes, in {config.lang_name(lang)}.\n\n"
                    f"JOB POST:\n{post[:10000]}\n\nRESUME:\n{resume[:6000] or '(none given)'}"
                ),
            },
        ],
        schema=schema,
        # Not "medium": with a JSON schema the API skips reasoning anyway, and medium sometimes returns "..." placeholders.
        reasoning="low",
        temperature=0.1,
        max_tokens=6000,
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


# ---------- Second check ----------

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
                    "Also check every claim about the person (skills, skill level, marks, projects, experience): "
                    "flag any that the sources do not state, or that overstate them (e.g. 'proficient' when the source says 'basics'). "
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


# ---------- Today's 3 ----------

async def pick_application(apps: list[dict], today: str) -> str | None:
    """Prism chooses which open application to work on today."""
    if not apps:
        return None
    if len(apps) == 1:
        return apps[0]["id"]
    options = {f"a{i}": f"{a['title']} (deadline: {a.get('due') or 'none given'})" for i, a in enumerate(apps[:20])}
    answers = await sarvam.decide(
        f"Today is {today}. A student has these unfinished job applications.",
        {
            "pick": {
                "type": "choice",
                "instructions": "Which ONE application should the student work on today? Prefer the nearest real deadline.",
                "criteria": options,
            }
        },
    )
    choice = answers.get("pick", {}).get("choice")
    index = int(choice[1:]) if isinstance(choice, str) and choice[1:].isdigit() else 0
    return apps[min(index, len(apps) - 1)]["id"]


async def plan_today(role: str, weak: list[str], app_title: str, coding_title: str, done_concepts: list[str], lang: str) -> dict:
    schema = _obj(
        {
            "concept_title": STR,
            "concept_topic": STR,
            "why_application": STR,
            "why_coding": STR,
            "why_concept": STR,
        }
    )
    return await sarvam.chat(
        [
            {"role": "system", "content": STYLE + " " + _lang_rule(lang)},
            {
                "role": "user",
                "content": (
                    f"A student preparing for '{role or 'software roles'}' placements keeps putting off practice. "
                    f"Weak topics: {', '.join(weak) or 'not given'}. Concepts already done: {', '.join(done_concepts[-15:]) or 'none'}.\n"
                    f"Today's application: {app_title or 'none'}. Today's coding problem: {coding_title}.\n"
                    "Pick ONE small interview concept for today that takes about 5 minutes to learn, from their weak topics, "
                    "not one already done. concept_title: short and specific, in English (e.g. 'BFS vs DFS: when to use which'). "
                    "concept_topic: the weak topic it belongs to. "
                    "why_application, why_coding, why_concept: one short encouraging line each saying why it is today's pick "
                    "If there is an application, why_application must not be empty: say why today, using its deadline. "
                    "Leave it empty only when the application is 'none'."
                ),
            },
        ],
        schema=schema,
        reasoning="none",
        max_tokens=600,
    )


async def explain_concept(title: str, topic: str, role: str, lang: str) -> dict:
    schema = _obj({"explainer": STR, "example": STR, "interview_question": STR, "answer_hint": STR})
    return await sarvam.chat(
        [
            {"role": "system", "content": STYLE + " " + _lang_rule(lang) + " Keep technical terms in English."},
            {
                "role": "user",
                "content": (
                    f"Teach a college student preparing for '{role or 'software'}' interviews this concept in about 5 minutes: "
                    f"{title} (topic: {topic}).\n"
                    "explainer: under 150 words, simple. example: one concrete example. "
                    "interview_question: one question an interviewer might ask on it. answer_hint: 2-3 lines on how to answer."
                ),
            },
        ],
        schema=schema,
        reasoning="none",
        max_tokens=1200,
    )


# ---------- Voice mock ----------

MOCK_LEVELS = ["Not yet", "Getting there", "Okay", "Good", "Strong"]


async def mock_question(role: str, weak: list[str], asked: list[str], lang: str) -> dict:
    schema = _obj({"question": STR, "topic": STR, "rubric": STR})
    return await sarvam.chat(
        [
            {"role": "system", "content": STYLE},
            {
                "role": "user",
                "content": (
                    f"Ask a college student preparing for '{role or 'software'}' placement interviews ONE short interview question "
                    f"they can answer out loud in under 30 seconds. Prefer their weak topics: {', '.join(weak) or 'any core CS topic'}. "
                    f"Do not repeat: {' | '.join(asked[-10:]) or 'none'}.\n"
                    f"question: in {config.lang_name(lang)}, keeping technical terms in English. "
                    "topic: the topic in English. rubric: 2-3 English lines on what a good answer covers."
                ),
            },
        ],
        schema=schema,
        reasoning="none",
        max_tokens=500,
        temperature=0.8,
    )


async def grade_answer(question: str, rubric: str, answer: str, lang: str) -> dict:
    """Prism scores the spoken answer; Sarvam 105B explains the score."""
    answers = await sarvam.decide(
        f"Interview question: {question}\nWhat a good answer covers: {rubric}\nCandidate's spoken answer (transcribed): {answer}",
        {
            "quality": {
                "type": "score",
                "instructions": "How good is this answer for a fresher placement interview?",
                "criteria": [
                    "Not yet: wrong, off-topic or empty",
                    "Getting there: partly right but missing the main idea",
                    "Okay: main idea right, little detail or structure",
                    "Good: correct and clear with some detail",
                    "Strong: correct, structured, with an example or trade-off",
                ],
            }
        },
    )
    raw = answers.get("quality", {})
    level = _score_index({"score": raw.get("score")}) if raw else 2
    level = min(level, len(MOCK_LEVELS) - 1)
    schema = _obj({"went_well": STR, "improve": STR, "stronger_answer": STR})
    feedback = await sarvam.chat(
        [
            {"role": "system", "content": STYLE + " " + _lang_rule(lang) + " Keep technical terms in English."},
            {
                "role": "user",
                "content": (
                    f"Question: {question}\nGood answer covers: {rubric}\nStudent said: {answer}\n"
                    f"Their answer was rated '{MOCK_LEVELS[level]}'. Be kind and specific. "
                    "went_well: one line. improve: one or two concrete lines. "
                    "stronger_answer: a model answer they could say in about 30 seconds."
                ),
            },
        ],
        schema=schema,
        reasoning="none",
        max_tokens=900,
    )
    return {"level": level, "label": MOCK_LEVELS[level], **feedback}


# ---------- Routines ----------

async def briefing(kind: str, lang: str, due_today: list[str], done_today: list[str], soon: list[str], moved: int) -> str:
    if kind == "morning":
        brief = (
            "It is the student's morning briefing. Greet them briefly, name today's tasks (at most 3), mention any deadline "
            "coming soon, and say the single first thing to start with."
        )
    else:
        brief = (
            "It is the student's evening wrap-up. Name what they finished today and praise it briefly. If tasks were moved "
            "to tomorrow, say so kindly without guilt. End with one line about tomorrow."
        )
    return await sarvam.chat(
        [
            {"role": "system", "content": STYLE + " " + _lang_rule(lang) + " Keep task names and technical terms in English."},
            {
                "role": "user",
                "content": (
                    f"{brief}\nToday's tasks: {'; '.join(due_today[:6]) or 'none'}\n"
                    f"Finished today: {'; '.join(done_today[:8]) or 'nothing yet'}\n"
                    f"Deadlines in the next 3 days: {'; '.join(soon[:4]) or 'none'}\n"
                    f"Tasks moved to tomorrow: {moved}\n"
                    "Speak in 2-4 short sentences, like a friend. No lists, no emojis."
                ),
            },
        ],
        model=config.CHAT_MODEL_FAST,
        reasoning=None,
        max_tokens=250,
        temperature=0.7,
    )
