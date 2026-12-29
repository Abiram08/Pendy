"""Pendy's agent: Sarvam 105B plans and acts with tools until the task is done or it needs the person.

The browser holds the conversation between turns. Each turn runs on the server until the agent asks the
person something (ask_user) or finishes, one JSON event at a time, so the page can show the work live.
"""

import ast
import json
import operator
import re
import textwrap
from collections.abc import AsyncIterator
from datetime import date, datetime, timedelta, timezone

from . import brain, config, sarvam

MAX_TURNS = 10
MAX_CHECKED = 4
MAX_BLANKS = 2

S = {"type": "string"}


def _fn(name: str, description: str, props: dict) -> dict:
    return {
        "type": "function",
        "function": {
            "name": name,
            "description": description,
            "parameters": {"type": "object", "properties": props, "required": list(props)},
        },
    }


def _obj(props: dict) -> dict:
    return {"type": "object", "properties": props, "required": list(props)}


PLAN_BY = ["ask_user", "write_document", "prepare_message", "calculate", "add_subtasks", "prep_plan", "set_reminder", "translate", "you"]

PREP_KINDS = ["coding", "concept", "mock", "task"]
# Must match the topics of the practice problem list in frontend/src/lib/problems.ts.
CODING_TOPICS = ["Arrays", "Strings", "Hashing", "Linked lists", "Trees", "Graphs", "Dynamic programming", "Recursion and backtracking", "SQL"]
MAX_PREP_DAYS = 45

TOOLS = [
    _fn(
        "make_plan",
        "Call first, once: the short plan you will follow, 2 to 6 steps in the person's language. "
        "by is the tool YOU will call for the step (write_document for drafting, prepare_message for a message, calculate "
        "for sums...). Use 'you' only for what only the person can do (send it, pay, sign, attend), at most twice.",
        {"steps": {"type": "array", "items": _obj({"step": S, "by": {"type": "string", "enum": PLAN_BY}})}},
    ),
    _fn(
        "ask_user",
        "Ask the person for details only they know (name, ID or account numbers, addresses, choices). "
        "Ask everything you need in ONE call, at most 3 questions, in the person's language. "
        "When the likely answers are few (yes/no, a date range, a choice), give them as options so the person can tap one.",
        {
            "questions": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {"id": S, "question": S, "hint": S, "options": {"type": "array", "items": S}},
                    "required": ["id", "question", "hint"],
                },
            }
        },
    ),
    _fn(
        "write_document",
        "Write a complete, ready-to-use document that is not sent to anyone as a message: study plan, checklist, notes, "
        "form answers, or a cover letter to upload. A second model checks dates, amounts and numbers automatically and reports back.",
        {"kind": S, "title": S, "content": S},
    ),
    _fn(
        "prepare_message",
        "Prepare the full letter, email or message for the person to send themselves. A second model checks it. channel is whatsapp, email or sms. "
        "to is a phone number, email address or name (empty if unknown). subject is empty unless email.",
        {"channel": {"type": "string", "enum": ["whatsapp", "email", "sms"]}, "to": S, "subject": S, "body": S},
    ),
    _fn(
        "calculate",
        "Do arithmetic exactly (bill splits, totals, savings per week). Digits, + - * / ( ) and . only.",
        {"expression": S},
    ),
    _fn(
        "add_subtasks",
        "Add follow-up tasks to the person's to-do list. due is YYYY-MM-DD or empty.",
        {"items": {"type": "array", "items": _obj({"title": S, "due": S})}},
    ),
    _fn(
        "prep_plan",
        "Only for a placement drive or job post with a test or interview. The day-by-day prep plan from today up to the test or deadline: at most 7 items, at most one per day, "
        "date YYYY-MM-DD. Base it ONLY on what the post says (selection rounds, test sections, required skills) and the "
        "student's weak topics. kind: coding (one practice problem; topic must be one of: "
        + ", ".join(CODING_TOPICS)
        + "), concept (learn one interview concept, e.g. DBMS normalisation; topic is the subject), mock (practise one "
        "spoken interview answer), task (a practical step the post asks for, e.g. register on the portal, keep marksheets ready). "
        "title: short, in the student's language.",
        {
            "items": {
                "type": "array",
                "items": _obj({"date": S, "title": S, "kind": {"type": "string", "enum": PREP_KINDS}, "topic": S}),
            }
        },
    ),
    _fn(
        "set_reminder",
        "Schedule a spoken reminder. when is local time YYYY-MM-DDTHH:MM in the future. note says what to do then.",
        {"when": S, "note": S},
    ),
    _fn(
        "translate",
        "Translate text for the person, e.g. so they understand an English notice.",
        {"text": S, "target_language": {"type": "string", "enum": list(config.LANGUAGES)}},
    ),
    _fn(
        "finish",
        "Call last, when the work is done or as far as you can take it. summary: what you did, 2-3 short "
        "sentences in the person's language. next_step: the single thing the person must do now, in their language.",
        {"summary": S, "next_step": S},
    ),
]


def system_prompt(lang: str, today: str) -> str:
    name = config.lang_name(lang)
    return f"""You are Pendy, an AI agent that does the everyday tasks people keep putting off, so they are left with only the final click. Most users live in India: leave letters, complaint emails to a bank or landlord, awkward replies, bill splits, fee and document checklists, applications, plans, messages in another language. Many are more comfortable in {name} than English.

Today is {today}. Talk to the person (plan, questions, summary, next step) in {name}. Write each document in the language its recipient needs: companies, colleges and banks in English unless the person says otherwise; a named language when they ask for one; messages to family in the person's language.

How you work:
1. Call make_plan first with 2 to 6 short steps, so the person sees what you will do and what is left for them.
2. Understand the goal, any attached post or document, and what you know about the person.
3. Ask only for facts the work needs that are not in the goal, the document or what you know (a name, a date, an amount, an address, a link). Never ask about wording, formatting or tone; decide those yourself. Never ask for a phone number, group name or chat for a message the person sends themselves: use WhatsApp for friends, family and groups, leave to empty, and they pick the chat. If nothing is missing, ask nothing. Otherwise call ask_user ONCE with all of them (at most 3). A small gap is not worth a question: use a clear placeholder like [your roll number] and carry on.
4. Never invent facts: names, amounts, dates, deadlines, reasons, eligibility or resume details (projects, marks, CGPA, skills, links). Keep skill levels exactly as the resume puts them: 'Java (basics)' is basic Java, never 'proficient in Java'.
5. Do the actual work: produce the finished thing. Anything that goes to a person or an office (a leave letter, a complaint, a request, a reply) is one prepare_message call, by email unless they say otherwise; the whole letter is the body, never an attachment, and no write_document is needed. An email body reads like an email: greet the person by name, say it, sign off. No 'To', 'Date' or 'Subject' lines and no address block in it. Leave out a roll number, class or department you don't have unless the recipient can't act without it: at most 2 placeholders in a message, each used once. Never promise anything the person didn't. Use write_document only for what nobody is sent: plans, checklists, notes, form answers, and a cover letter a job post asks to upload. Use an exact address or number only if the person or the document gave it. Use calculate for every sum or split. If the second check reports a real problem, fix it by calling the same tool again.
6. When there is a deadline, call set_reminder once, at a sensible time before it. Call add_subtasks only for separate real-world things the person still has to do, never for sending what you prepared.
7. Call finish.

When the task is a placement drive or job post: write the application it asks for (cover letter, email or answers; when it goes by email also prepare_message with the exact address and subject format from the post; when it goes through a portal, a short checklist of what the form asks for, from the post only). Then call prep_plan with the day-by-day prep up to the test, then set_reminder before the application deadline.

You cannot send, submit, pay, browse or call anyone. You get everything ready; the person does the final click. Be efficient: one plan, one round of questions, few tool calls, no chatter."""


# ---------- Safe arithmetic ----------

_OPS = {
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.Mult: operator.mul,
    ast.Div: operator.truediv,
    ast.USub: operator.neg,
    ast.UAdd: operator.pos,
}


def _eval(node):
    if isinstance(node, ast.Expression):
        return _eval(node.body)
    if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)):
        return node.value
    if isinstance(node, ast.BinOp) and type(node.op) in _OPS:
        return _OPS[type(node.op)](_eval(node.left), _eval(node.right))
    if isinstance(node, ast.UnaryOp) and type(node.op) in _OPS:
        return _OPS[type(node.op)](_eval(node.operand))
    raise ValueError("unsupported")


def calculate(expression: str) -> str:
    expr = expression.replace(",", "").replace("₹", "").replace("x", "*").replace("×", "*")
    if not re.fullmatch(r"[\d\s+\-*/().]{1,200}", expr):
        return "error: use only digits and + - * / ( )"
    try:
        value = _eval(ast.parse(expr, mode="eval"))
    except (ValueError, SyntaxError, ZeroDivisionError):
        return "error: could not compute"
    return f"{value:.2f}".rstrip("0").rstrip(".") if isinstance(value, float) else str(value)


# ---------- The loop ----------

def _blanks(args: dict) -> list[str]:
    return list(dict.fromkeys(re.findall(r"\[[^\]\n]{2,60}\]", f"{args.get('subject', '')} {args.get('body') or args.get('content') or ''}")))


_GREETING = re.compile(r"^\s*(dear|respected|hi|hello|good (morning|afternoon|evening)|to whom|sir|madam|வணக்கம்|மதிப்பிற்குரிய|आदरणीय|नमस्ते|प्रिय|माननीय)\b", re.I | re.M)


def _email_body(body: str) -> str:
    """Models like to put a paper letter's address, date and subject on top. In an email those have their own places."""
    head = _GREETING.search(body)
    return body[head.start():].strip() if head and re.search(r"^\s*(to|date|subject)\b\s*[:,]?", body[: head.start()], re.I | re.M) else body.strip()


_EMOJI = re.compile("[ \t]*(?:[\U0001F000-\U0001FAFF\u2600-\u27BF\u2B50\u2B55][\uFE0F\u200D]*)+")
_CATCH_UP = re.compile(r"[ \t]*[^.!?\n]*\bI(?:'ll|’ll| will| shall)\b[^.!?\n]*\b(?:catch up|make up|missed)\b[^.!?\n]*[.!?]", re.I)


def _own_words(body: str, known: str) -> str:
    """Drops what the model likes to add on the person's behalf: emojis, and "I will catch up on missed work" promises."""
    if not _EMOJI.search(known):
        body = _EMOJI.sub("", body)
    if not re.search(r"\b(catch(ing)? up|make up|missed)\b", known, re.I):
        body = _CATCH_UP.sub("", body)
    return re.sub(r"\n{3,}", "\n\n", body).strip()


def _args(call: dict) -> dict:
    try:
        args = json.loads(call["function"].get("arguments") or "{}")
    except ValueError:
        return {}
    return args if isinstance(args, dict) else {}


def _list(value) -> list:
    return value if isinstance(value, list) else []


def _assistant(msg: dict) -> dict:
    out = {"role": "assistant", "content": msg.get("content") or ""}
    if msg.get("tool_calls"):
        out["tool_calls"] = [
            {"id": c["id"], "type": "function", "function": {"name": c["function"]["name"], "arguments": c["function"].get("arguments") or "{}"}}
            for c in msg["tool_calls"]
        ]
    return out


def start_messages(goal: str, context: str, due: str, lang: str, today: str, profile: str = "") -> list[dict]:
    user = f"Task: {goal}"
    if profile:
        user += f"\n\nWhat you know about the person:\n{profile[:7000]}"
    if due:
        user += f"\nDeadline: {due}"
    if context:
        user += f"\n\nAttached post or document:\n{context[:12000]}"
    return [{"role": "system", "content": system_prompt(lang, today)}, {"role": "user", "content": user}]


FINISH_NUDGE = "You stopped without calling finish. Call finish now with your summary and the person's next step."
SHORT_NUDGE = "Think briefly. Call the next tool from your plan now."


def close_open_calls(messages: list[dict], answers: dict[str, str]) -> None:
    """Every tool call must have a reply before the model can go on. A run that broke off mid-question has one missing."""
    replied = {m.get("tool_call_id") for m in messages if m.get("role") == "tool"}
    for n in range(len(messages) - 1, -1, -1):
        for call in messages[n].get("tool_calls") or []:
            if call["id"] not in replied:
                reply = {k: v for k, v in answers.items() if v.strip()} or {"note": "The person skipped these questions."}
                messages.insert(n + 1, {"role": "tool", "tool_call_id": call["id"], "content": json.dumps(reply, ensure_ascii=False)})


def _questions(raw: list) -> list[dict]:
    out = []
    for q in _list(raw)[:3]:
        if not isinstance(q, dict) or not str(q.get("question", "")).strip():
            continue
        options = [str(o).strip()[:80] for o in _list(q.get("options")) if str(o).strip()][:5]
        out.append({"id": str(q.get("id") or f"q{len(out) + 1}"), "question": str(q["question"]), "hint": str(q.get("hint") or ""), "options": options})
    return out


async def run(
    messages: list[dict], context: str, facts: dict[str, str], docs_checked: int, today: str = ""
) -> AsyncIterator[dict]:
    seen: set[str] = set()  # identical tool calls this request: run once, then tell the model to move on
    nudged = False
    fussed = False
    for _ in range(MAX_TURNS):
        yield {"type": "thinking"}
        msg = await sarvam.chat_tools(messages, TOOLS)
        messages.append(_assistant(msg))
        calls = msg.get("tool_calls") or []
        if (msg.get("content") or "").strip() and calls:
            yield {"type": "say", "text": msg["content"].strip()}
        if not calls:
            text = (msg.get("content") or "").strip()
            if not text and not nudged:
                # The model went quiet (often its thinking used up the turn): ask once more, briefly.
                nudged = True
                if msg.get("finish_reason") == "length":
                    messages.pop()
                    messages.append({"role": "user", "content": SHORT_NUDGE})
                else:
                    messages.append({"role": "user", "content": FINISH_NUDGE})
                continue
            if not text:
                # Never claim work that was not done.
                yield {"type": "error", "message": "Pendy lost its train of thought. Press Try again."}
                return
            yield {"type": "done", "summary": text, "next_step": ""}
            yield {"type": "state", "messages": messages, "docs_checked": docs_checked}
            return

        pending = None
        for call in calls:
            name, args = call["function"]["name"], _args(call)
            key = name + json.dumps(args, sort_keys=True, ensure_ascii=False)
            if name not in ("ask_user", "finish") and key in seen:
                result, events = "You already made this exact call and have its result. Use it and move on.", []
            elif name == "ask_user":
                if pending is None:
                    pending = (call["id"], _questions(args.get("questions") or []))
                    continue
                result, events = "Ask all questions in one ask_user call.", []
            elif name == "finish":
                summary, step = args.get("summary", "Done."), args.get("next_step", "")
                messages.append({"role": "tool", "tool_call_id": call["id"], "content": "ok"})
                yield {"type": "done", "summary": summary, "next_step": step}
                yield {"type": "state", "messages": messages, "docs_checked": docs_checked}
                return
            else:
                seen.add(key)
                blanks = _blanks(args)
                if len(blanks) > MAX_BLANKS and not fussed:
                    # A draft full of holes is the work handed back. Say so once; what is still missing then stays a visible blank.
                    fussed = True
                    messages.append({"role": "tool", "tool_call_id": call["id"], "content": (
                        f"Not saved: it leaves {len(blanks)} blanks ({', '.join(blanks)}). If you have not asked the person yet, ask for the ones "
                        f"the recipient really needs with ask_user. Otherwise drop them. Then call {name} again with at most {MAX_BLANKS}."
                    )})
                    continue
                if name in ("write_document", "prepare_message"):
                    docs_checked += 1
                yield {"type": "tool", "name": name}
                result, events = await _execute(name, args, context, facts, docs_checked, today)
            for e in events:
                yield e
            messages.append({"role": "tool", "tool_call_id": call["id"], "content": result})

        if pending and pending[1]:
            yield {"type": "ask", "id": pending[0], "questions": pending[1]}
            yield {"type": "state", "messages": messages, "docs_checked": docs_checked}
            return
        if pending:
            # ask_user with no usable question: answer the call so the history stays valid, and carry on.
            messages.append({"role": "tool", "tool_call_id": pending[0], "content": "No questions given. Continue without asking."})

    yield {"type": "done", "summary": "I've taken this as far as I can for now.", "next_step": ""}
    yield {"type": "state", "messages": messages, "docs_checked": docs_checked}


def _verdict(check: dict, tool: str) -> str:
    note = "" if check.get("ok") else f" If an issue is real, fix it by calling {tool} again; ignore false alarms."
    return f"Second check: {json.dumps(check, ensure_ascii=False)}.{note}"


async def _execute(
    name: str, args: dict, context: str, facts: dict[str, str], docs_checked: int, today: str = ""
) -> tuple[str, list[dict]]:
    if name == "make_plan":
        steps = [
            {"step": textwrap.shorten(str(x.get("step", "")), 160, placeholder="…"), "by": x.get("by") if x.get("by") in PLAN_BY else "you"}
            for x in _list(args.get("steps"))[:6]
            if isinstance(x, dict) and str(x.get("step", "")).strip()
        ]
        if not steps:
            return "No steps given. Carry on with the work.", []
        return "Plan shown to the person. Now do it.", [{"type": "plan", "steps": steps}]

    if name == "write_document":
        content = str(args.get("content", ""))[:8000]
        event = {"type": "document", "kind": args.get("kind", "document"), "title": args.get("title", "Draft"), "content": content}
        if docs_checked > MAX_CHECKED:
            return "Saved.", [event]
        event["check"] = check = await brain.check_draft(content, context, facts)
        return f"Saved. {_verdict(check, name)}", [event]

    if name == "prepare_message":
        to = str(args.get("to", "")).strip()
        known = context + "\n" + "\n".join(facts.values())
        if ("@" in to or "://" in to) and to not in known:
            # Never hand over a mistyped or made-up address: it has to appear exactly in what the person gave.
            return f"'{to}' was not given by the person or the document. Leave to empty, or copy the address exactly.", []
        body = _own_words(str(args.get("body", "")), known)
        if re.search(r"\b(attached|attaching|attachment|enclosed)\b", body, re.I) and not re.search(r"\b(resume|cv|certificate|photo|screenshot|receipt|bill|proof)\b", body, re.I):
            return "You can't attach anything. Put the full letter or text in the body itself and don't mention an attachment.", []
        event = {
            "type": "message",
            "channel": args.get("channel", "whatsapp"),
            "to": args.get("to", ""),
            "subject": args.get("subject", ""),
            "body": (_email_body(body) if args.get("channel") == "email" else body)[:4000],
        }
        # A two-line chat message is checked by the person at a glance. Anything formal gets the second reader.
        if docs_checked > MAX_CHECKED or (event["channel"] != "email" and len(body) < 400):
            return "Ready for the person to send.", [event]
        event["check"] = check = await brain.check_draft(f"Subject: {event['subject']}\n\n{event['body']}", context, facts)
        return f"Ready for the person to send. {_verdict(check, name)}", [event]

    if name == "add_subtasks":
        items = [
            {"title": str(i["title"])[:200], "due": brain.real_date(str(i.get("due") or ""))}
            for i in _list(args.get("items"))[:8]
            if isinstance(i, dict) and i.get("title")
        ]
        return f"Added {len(items)} tasks.", [{"type": "subtasks", "items": items}]

    if name == "calculate":
        expression = str(args.get("expression", ""))
        result = calculate(expression)
        return result, [{"type": "calc", "expression": expression, "result": result}]

    if name == "prep_plan":
        items = _prep_items(_list(args.get("items")), today)
        if not items:
            return "No usable items: give dates from today on, one per day.", []
        return f"Added {len(items)} prep days.", [{"type": "prep", "items": items}]

    if name == "set_reminder":
        when = str(args.get("when", ""))[:16]
        now = datetime.now(timezone(timedelta(seconds=config.IST_OFFSET))).replace(tzinfo=None)
        try:
            at = datetime.strptime(when, "%Y-%m-%dT%H:%M")
        except ValueError:
            return "error: when must be a real date and time as YYYY-MM-DDTHH:MM", []
        if at <= now:
            return f"error: that time has passed. It is {now:%Y-%m-%dT%H:%M} now. Pick a later time, or skip the reminder.", []
        return "Reminder set.", [{"type": "reminder", "when": when, "note": str(args.get("note", ""))[:200]}]

    if name == "translate":
        target = args.get("target_language", "en-IN")
        target = target if target in config.LANGUAGES else "en-IN"
        out = await sarvam.translate(str(args.get("text", ""))[:4000], target)
        return out["text"], [{"type": "translation", "target": target, "text": out["text"]}]

    return f"error: unknown tool {name}", []


def _prep_items(raw: list, today: str) -> list[dict]:
    """Keeps prep items with real dates from today on (the test can come after the application deadline), one per day, and coding topics Pendy has problems for."""
    try:
        start = date.fromisoformat(today)
    except ValueError:
        start = date.today()
    last = start + timedelta(MAX_PREP_DAYS)
    topics = {t.lower(): t for t in CODING_TOPICS}
    out: dict[str, dict] = {}
    for i in raw[:10]:
        if not isinstance(i, dict) or not str(i.get("title", "")).strip():
            continue
        try:
            day = date.fromisoformat(str(i.get("date", ""))[:10])
        except ValueError:
            continue
        if not start <= day <= last or day.isoformat() in out:
            continue
        kind = i.get("kind") if i.get("kind") in PREP_KINDS else "task"
        topic = str(i.get("topic", "")).strip()[:80]
        if kind == "coding":
            if topic.lower() not in topics:
                kind = "concept"
            else:
                topic = topics[topic.lower()]
        out[day.isoformat()] = {"date": day.isoformat(), "title": str(i["title"]).strip()[:160], "kind": kind, "topic": topic}
    return [out[d] for d in sorted(out)][:7]
