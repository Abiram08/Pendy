"""What Pendy asks the models. Each function backs one visible feature."""

import re
from datetime import date, timedelta

from . import config, sarvam

STYLE = (
    "You are Pendy, a calm helper for people who keep putting a task off. "
    "Be warm, short and concrete. Never lecture, never guilt-trip. "
    "Never invent facts such as dates, amounts, names or ID numbers: use only what you are given. "
    "Speak to the person as 'you'. In India, to 'revise' a subject means to study it again, not to edit a document."
)


def _obj(props: dict) -> dict:
    return {"type": "object", "properties": props, "required": list(props), "additionalProperties": False}


STR = {"type": "string"}
STR_LIST = {"type": "array", "items": STR}


def _lang_rule(lang: str) -> str:
    return f"Write every user-facing sentence in {config.lang_name(lang)}."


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
            "rounds": STR_LIST,
            "key_dates": {"type": "array", "items": _obj({"label": STR, "date": STR})},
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
                    "rounds: the selection process as the post lists it (e.g. 'Online test: aptitude, coding', 'Technical interview'), in order; empty if not given.\n"
                    "key_dates: every dated event the post gives (registration closes, online test, interview), label as written, date YYYY-MM-DD. Never guess.\n"
                    "summary: 2 plain English sentences.\n"
                    f"first_step: one tiny first action under 2 minutes, in {config.lang_name(lang)}.\n\n"
                    f"JOB POST:\n{post[:10000]}\n\nRESUME:\n{resume[:6000] or '(none given)'}"
                ),
            },
        ],
        schema=schema,
        reasoning="none",
        temperature=0.1,
        max_tokens=6000,
    )


# ---------- Prism decisions ----------

def _score_index(ans: dict) -> int:
    """A Prism score as 0 to 4. Names are not expected here, so anything else counts as the middle."""
    score = ans.get("score")
    return min(4, max(0, round(score))) if isinstance(score, (int, float)) else 2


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


async def break_down(title: str, context: str, lang: str) -> list[str]:
    """A short checklist for a task that feels like a lump."""
    out = await sarvam.chat(
        [
            {"role": "system", "content": STYLE + " " + _lang_rule(lang)},
            {
                "role": "user",
                "content": (
                    f"Task: {title}\nWhat they noted about it: {context[:3000] or 'nothing'}\n"
                    "Break it into 3 to 6 steps they can tick off, in order. Each is one concrete action of at most 10 words, "
                    "and the first takes under 2 minutes. Do not number them. Use only what they told you: "
                    "no invented names, amounts, dates, places or links."
                ),
            },
        ],
        schema=_obj({"steps": STR_LIST}),
        reasoning="none",
        max_tokens=600,
    )
    steps = [re.sub(r"^\s*(?:\d+[.)]|[-*•])\s*", "", str(s)).strip()[:160] for s in out.get("steps", [])]
    return [s for s in steps if s and s != "..."][:6]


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
                    "Flag any promise made for them that they did not make, and any mention of an attachment they did not mention. "
                    "Polite wording, today's date and the year of a date are not issues. "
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
    mood = "Celebrate that briefly, then name the next tiny step." if progressed else (
        "It does not sound like the task moved much. Be kind, say that sitting down to it counts, and offer one tiny step for next time."
    )
    return await sarvam.chat(
        [
            {"role": "system", "content": STYLE + " " + _lang_rule(lang)},
            {"role": "user", "content": f'I just spent ten minutes on "{title}". How it went: "{said}"\n\nReply to me. {mood} Two short spoken sentences, and nothing about me that I did not say.'},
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
                    f"Task: {title}\nThe person will do it at: {when}\n{f'Place: {where}' if where else ''}\n"
                    "Write an implementation intention in the person's own voice, as 'I'. plan: one sentence of the form "
                    f"'When it is <time>{' and I am <place>' if where else ''}, I will <first concrete action>.' first_action: the concrete first action alone."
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
                    f"they can answer out loud in under 30 seconds. Ask about a basic, well-known idea with a plain 'what is' or "
                    f"'when would you' question. Never build a claim into the question. Prefer their weak topics: {', '.join(weak) or 'any core CS topic'}. "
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
                    "went_well: one line about something in the answer that fits the question. If nothing does, say only that starting to "
                    "speak is the hard part, and never praise words that have nothing to do with the question. improve: one or two concrete lines. "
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
            "It is the person's morning briefing. Greet them briefly, name today's tasks (at most 3), mention any deadline "
            "coming soon, and say the single first thing to start with."
        )
    else:
        brief = (
            "It is the person's evening wrap-up. Name what they finished today and praise it briefly. If tasks were moved "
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


# ---------- Capture ----------

# What a task comes down to. The first group is work the agent can do by writing; the rest needs the person.
PENDY_KINDS = ["message_someone", "email_or_letter", "plan_or_list", "work_out_sums", "translate", "write_something"]
REPEATS = ["day", "weekday", "week", "month"]
YOUR_KINDS = ["pay", "phone_call", "buy", "go_somewhere", "study_or_practise", "do_by_hand"]
# How people name days, by the start of the word: English, then Tamil, Hindi/Marathi, Telugu, Kannada, Malayalam,
# Bengali, Gujarati, Punjabi, Odia, and the common spellings in English letters. Monday first.
_DAY_STEMS = [
    ["monday", "mon", "திங்க", "सोम", "సోమ", "ಸೋಮ", "തിങ്ക", "সোম", "સોમ", "ਸੋਮ", "ସୋମ", "thingal", "thinkal", "somvar", "somwar"],
    ["tuesday", "tue", "tues", "செவ்வா", "मंगल", "మంగళ", "ಮಂಗಳ", "ചൊവ്വ", "মঙ্গল", "મંગળ", "ਮੰਗਲ", "ମଙ୍ଗଳ", "sevvai", "chevvai", "mangalvar", "mangalwar"],
    ["wednesday", "wed", "புதன்", "बुध", "బుధ", "ಬುಧ", "ബുധ", "বুধ", "બુધ", "ਬੁੱਧ", "ବୁଧ", "budhan", "pudhan", "budhvar", "budhwar"],
    ["thursday", "thu", "thur", "thurs", "வியாழ", "गुरु", "గురు", "ಗುರು", "വ്യാഴ", "বৃহস্পতি", "ગુરુ", "ਵੀਰ", "ਗੁਰੂ", "ଗୁରୁ", "viyazh", "viyalan", "guruvar", "guruwar"],
    ["friday", "fri", "வெள்ளி", "शुक्र", "శుక్ర", "ಶುಕ್ರ", "വെള്ളി", "শুক্র", "શુક્ર", "ਸ਼ੁੱਕਰ", "ଶୁକ୍ର", "velli", "shukravar", "shukrawar", "sukravar"],
    ["saturday", "sat", "சனி", "शनि", "శని", "ಶನಿ", "ശനി", "শনি", "શનિ", "ਸ਼ਨੀ", "ଶନି", "sani", "shanivar", "shaniwar"],
    ["sunday", "sun", "ஞாயி", "रवि", "इतवार", "ఆది", "ಭಾನು", "ಆದಿ", "ഞായ", "রবি", "રવિ", "ਐਤ", "ରବି", "nyayiru", "ravivar", "raviwar", "itwar"],
]
_TOMORROW = ["tomorrow", "நாளை", "कल", "उद्या", "రేపు", "ನಾಳೆ", "നാളെ", "কাল", "આવતીકાલ", "કાલ", "ਕੱਲ੍ਹ", "ਭਲਕੇ", "କାଲି", "naalai", "nalaiku", "naalaiku"]
_TODAY = ["today", "tonight", "இன்று", "இன்னைக்", "இன்னிக்", "आज", "ఈరోజు", "ఇవాళ", "ಇಂದು", "ಇವತ್ತು", "ഇന്ന്", "আজ", "આજ", "ਅੱਜ", "ଆଜି", "innaiku", "inniku"]
# After next week, the model's own reading is better than simple weekday counting.
_FAR = re.compile(r"next|after|following|அடுத்த|अगले|पुढ|వచ్చే|ಮುಂದಿನ|അടുത്ത|আগামী|આવતા|ਅਗਲੇ|ଆସନ୍ତା|adutha|agle", re.I)


def _names(words: list[str], stems: list[str]) -> bool:
    # English and typed-in-English names must match whole words ("sun" is not in "sunny"); other scripts take endings.
    return any(w == s if s.isascii() and len(s) < 5 else w.startswith(s) for w in words for s in stems)


def day_named(said: str, today: date) -> str:
    """'by Friday', 'வெள்ளிக்கிழமைக்குள்ள' or 'shukravar tak' -> the coming Friday. Empty when no plain day is named."""
    words = [w.strip(".,;:!?'\"()।") for w in said.lower().split()]
    if _FAR.search(said):
        return ""
    if _names(words, _TODAY):
        return today.isoformat()
    if _names(words, _TOMORROW):
        return (today + timedelta(1)).isoformat()
    for n, stems in enumerate(_DAY_STEMS):
        if _names(words, stems):
            return (today + timedelta((n - today.weekday()) % 7 or 7)).isoformat()
    if _THIS_WEEK.search(said):
        return (today + timedelta(6 - today.weekday())).isoformat()
    return ""


# "Every" in each language, joined to the noun or not, and the words that already mean daily or monthly.
_EVERY = re.compile(r"\b(every|each)\b|ஒவ்வொரு|हर |प्रत्येक|दर |ప్రతి|ಪ್ರತಿ|എല്ലാ|প্রতি|દર|ਹਰ|ପ୍ରତି|\b(ovvoru|har|prathi|prati)\b", re.I)
_OFTEN = {
    "weekday": re.compile(r"\b(every|each) (week|working) ?day\b|\b(on )?weekdays\b", re.I),
    "day": re.compile(
        r"\b(daily|every ?day|each day|every (morning|evening|night))\b|தினமும்|தினசரி|ஒவ்வொரு நாளும்|रोज|हर दिन|प्रतिदिन|ప్రతి ?రోజ|రోజూ|ಪ್ರತಿ ?ದಿನ|ದಿನಾಲೂ|"
        r"ദിവസവും|ദിവസേന|প্রতিদিন|রোজ|દરરોજ|રોજ|ਰੋਜ਼|ਹਰ ਦਿਨ|ପ୍ରତିଦିନ|ସବୁଦିନ|\b(dhinamum|dinamum|thinamum|har din|roz|rozana)\b", re.I),
    "month": re.compile(
        r"\b(monthly|every month|each month)\b|ஒவ்வொரு மாத|மாதந்தோறும்|மாசாமாசம்|हर मही|हर माह|दर महिन|ప్రతి నెల|ಪ್ರತಿ ತಿಂಗಳ|എല്ലാ മാസ|প্রতি মাস|દર મહિન|ਹਰ ਮਹੀਨ|ପ୍ରତି ମାସ|\b(ovvoru maasam|har mahine)\b", re.I),
    "week": re.compile(
        r"\b(weekly|every week|each week)\b|ஒவ்வொரு வார|வாரந்தோறும்|வாராவாரம்|हर ह[फफ़]|हर सप्ताह|दर आठवड|ప్రతి వార|ಪ್ರತಿ ವಾರ|എല്ലാ ആഴ്ച|প্রতি সপ্তাহ|દર અઠવાડ|ਹਰ ਹਫ|ପ୍ରତି ସପ୍ତାହ|\b(ovvoru vaaram|har hafte)\b", re.I),
}


def how_often(said: str) -> str:
    """'every Sunday' -> week, 'தினமும்' -> day. Empty when nothing says it comes back."""
    for name, words in _OFTEN.items():
        if words.search(said):
            return name
    # "Every" next to the name of a day.
    for m in _EVERY.finditer(said):
        after = [w.strip(".,;:!?'\"()।") for w in said[m.end():].lower().split()[:1]]
        if any(_names(after, stems) for stems in _DAY_STEMS):
            return "week"
    return ""


_THIS_WEEK = re.compile(r"this week|week-?end|இந்த வார|इस ह[फफ़]|इस सप्ताह|या आठवड|ఈ వార|ಈ ವಾರ|ഈ ആഴ്ച|এই সপ্তাহ|આ અઠવાડ|ਇਸ ਹਫ|indha vaar|intha vaar|is hafte|iss hafte", re.I)


def _squash(s: str) -> str:
    return re.sub(r"[\s.,;:!?'\"।]+", "", s.lower())


def _belongs(title: str, deadline: str, text: str) -> bool:
    """Whether a deadline was said about this task: some sentence with the deadline must also mention the task."""
    task = {w[:4] for w in re.findall(r"[^\W\d_][\w\u0900-\u0DFF]{2,}", title.lower())}
    for sentence in re.split(r"[.!?।\n]+", text.lower()):
        if _squash(deadline) in _squash(sentence) and any(w[:4] in task for w in re.findall(r"[^\W\d_][\w\u0900-\u0DFF]{2,}", sentence)):
            return True
    return False


def real_date(s: str) -> str:
    try:
        return date.fromisoformat(s).isoformat()
    except ValueError:
        return ""


_SCRIPTS = {
    "ta-IN": (0x0B80, 0x0BFF), "hi-IN": (0x0900, 0x097F), "te-IN": (0x0C00, 0x0C7F), "kn-IN": (0x0C80, 0x0CFF), "ml-IN": (0x0D00, 0x0D7F),
    "bn-IN": (0x0980, 0x09FF), "gu-IN": (0x0A80, 0x0AFF), "pa-IN": (0x0A00, 0x0A7F), "od-IN": (0x0B00, 0x0B7F),
}


def language_of(text: str, guess: str) -> str:
    """The letters settle the language when they can; the model once called Odia Telugu. Hindi and Marathi share letters."""
    counts = {code: sum(lo <= ord(c) <= hi for c in text) for code, (lo, hi) in _SCRIPTS.items()}
    code = max(counts, key=counts.get)
    if counts[code] <= 0.3 * sum(c.isascii() and c.isalpha() for c in text):
        return guess
    return "mr-IN" if code == "hi-IN" and guess == "mr-IN" else code


async def triage(text: str, today: str, now: str, lang: str, notice: str = "") -> dict:
    """Splits a brain dump into tasks and decides which ones the agent can do by itself."""
    start = date.fromisoformat(today)
    days = [start + timedelta(n) for n in range(14)]
    months = [f"{start.year + (start.month - 1 + n) // 12}-{(start.month - 1 + n) % 12 + 1:02}" for n in range(12)]
    item = _obj(
        {
            "title": STR,
            "deadline_words": STR,
            "repeat_words": STR,
            "repeat": {"type": "string", "enum": ["", *REPEATS]},
            "due_month": {"type": "string", "enum": ["", *months]},
            "due_day": {"type": "string", "enum": ["", *(str(d) for d in range(1, 32))]},
            "tags": STR_LIST,
            "kind": {"type": "string", "enum": PENDY_KINDS + YOUR_KINDS},
            "goal": STR,
            "first_step": STR,
            # Picked from fixed lists: asked for a free date and time, the model can loop on digits until it is cut off.
            "remind_day": {"type": "string", "enum": ["", *(d.isoformat() for d in days)]},
            "remind_time": {"type": "string", "enum": ["", *(f"{h:02}:{m}" for h in range(6, 23) for m in ("00", "30"))]},
        }
    )
    language = {"type": "string", "enum": list(config.LANGUAGES)}
    schema = _obj({"language": language, "items": {"type": "array", "items": item}, "summary": STR})
    calendar = ", ".join(f"{d.strftime('%A')} {d.isoformat()}" for d in days)
    out = await sarvam.chat(
        [
            {"role": "system", "content": STYLE},
            {
                "role": "user",
                "content": (
                    f"Today is {start.strftime('%A')} {today}, the time is {now}. The next 14 days: {calendar}.\n"
                    "language: the code of the language they mainly used, even when it is typed in English letters "
                    f"(Tanglish is ta-IN, Hinglish is hi-IN). If unsure: {lang}.\n"
                    "The person dumped everything they are putting off. Split it into separate tasks (at most 8), "
                    "in the order they said them. For each:\n"
                    "title: short imperative title in the language they used (max 10 words).\n"
                    "deadline_words: this task's own deadline, copied exactly from what they said, in their language and spelling. "
                    "Empty if they gave this task no deadline. Never borrow another task's deadline.\n"
                    "repeat_words: only if they said this task comes back regularly, those words copied exactly (every day, every Monday, "
                    "monthly, हर महीने, தினமும்), else empty. repeat: how often that is, else empty.\n"
                    "due_month and due_day: the deadline, only if they gave or implied one (look weekdays up above), else both empty. Never guess.\n"
                    "tags: 0-2 lowercase one-word English tags such as college, money, home, job, family.\n"
                    "kind: what the task comes down to. message_someone: telling, asking, informing, reminding, replying to or "
                    "chasing a person (बताना है, சொல்லணும், cheppali). email_or_letter: applications, leave letters, complaints, "
                    "cancellations. plan_or_list: a plan, checklist or schedule. work_out_sums: splitting or adding up money. "
                    "write_something: any other text. An AI agent does all of these; the person only checks and sends. "
                    "pay, phone_call (only if they said to call), buy, go_somewhere, study_or_practise, do_by_hand: "
                    "only the person can do these.\n"
                    "goal: for the agent's kinds, one clear instruction to the agent in English that keeps every detail they gave "
                    "(names, amounts, dates, who it goes to). Add nothing they did not say. For the person's kinds, empty.\n"
                    "first_step: for the person's kinds, the smallest physical action that starts it, under 2 minutes, in that same "
                    "language. Never repeat the title. For 'pay the electricity bill': 'Open your payment app and find the biller.' "
                    "For 'revise maths': 'Open your notes to the first chapter and read one page.' Else empty.\n"
                    "remind_day and remind_time: when to nudge them, after now and before the deadline. Use the time they asked "
                    "for if they gave one, else a sensible daytime one.\n"
                    "summary: one warm sentence in that same language on what Pendy can take over and what is left for them.\n\n"
                    + (f"They attached this document. Only turn it into tasks where it asks something of them:\n{notice}\n\n" if notice else "")
                    + f"They said: {text or 'Tell me what I have to do from this document.'}"
                ),
            },
        ],
        schema=schema,
        # With a schema the API skips reasoning; "low" only spent the token budget and cut the answer short.
        reasoning="none",
        temperature=0.2,
        max_tokens=3500,
    )
    stamp = f"{today}T{now}"
    heard = _squash(f"{text} {notice}")
    # A deadline said once but claimed by several tasks goes only to the ones it was said about.
    said = [str(i.get("deadline_words", "")).strip() for i in out.get("items", [])]
    claimed = {w for w in said if w and said.count(w) > 1}
    items = []
    for i in out.get("items", [])[:8]:
        if not str(i.get("title", "")).strip():
            continue
        title = str(i["title"]).strip()[:200]
        title = title[:1].upper() + title[1:]
        words = str(i.get("deadline_words", "")).strip()
        due = real_date(f"{i.get('due_month') or ''}-{str(i.get('due_day') or '').zfill(2)}")
        due = due if due >= today else ""
        # Only a deadline they really said counts, and plain days are worked out here, exactly, not by the model.
        if _squash(words) not in heard or (words in claimed and not _belongs(title, words, text)):
            words = ""
        due = (day_named(words, start) or due) if words else ""
        often = str(i.get("repeat_words", "")).strip()
        often = often if _squash(often) in heard else ""
        # The words themselves decide; the model's own reading only fills in where they don't.
        known = " ".join([often, words, title if _squash(title) in heard else ""])
        repeat = how_often(known) or (i.get("repeat") if often and i.get("repeat") in REPEATS else "")
        often = often or known
        if repeat and not due:
            # It needs a first day to count from.
            first = start + timedelta((7 - start.weekday()) if repeat == "weekday" and start.weekday() > 4 else 0)
            due = day_named(often, start) or (first.isoformat() if repeat in ("day", "weekday") else "")
        remind = f"{i.get('remind_day') or ''}T{i.get('remind_time') or ''}"
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}", remind) or remind <= stamp or (due and remind[:10] > due):
            remind = ""
        elif not due and remind[:10] > days[2].isoformat() and day_named(text, start) != remind[:10]:
            remind = ""  # nobody asked for that wait; a loose task gets its nudge tomorrow
        who = "pendy" if i.get("kind") in PENDY_KINDS else "you"
        if not remind:
            # Every task gets a nudge: the evening before the deadline, else tomorrow evening.
            day = date.fromisoformat(due) - timedelta(1) if due else start + timedelta(1)
            remind = f"{max(day, start).isoformat()}T19:00"
            if remind <= stamp:
                remind = f"{(start + timedelta(1)).isoformat()}T09:00" if not due or due > today else ""
        step = str(i.get("first_step", "")).strip()[:200]
        if step.lower().rstrip(".") == title.lower().rstrip("."):
            step = ""  # a repeated title helps nobody start
        goal = str(i.get("goal", "")).strip()
        if who == "pendy" and not goal:
            goal = i["title"]
        items.append(
            {
                "title": title,
                "due": due,
                "repeat": repeat,
                "tags": [str(t)[:20] for t in (i.get("tags") or [])[:2]],
                "who": who,
                "goal": goal[:1000] if who == "pendy" else "",
                "first_step": step if who == "you" else "",
                "remind_at": remind,
            }
        )
    spoken = out.get("language") if out.get("language") in config.LANGUAGES else lang
    spoken = language_of(text or notice, spoken)
    return {"items": items, "summary": str(out.get("summary", ""))[:400], "lang": spoken}
