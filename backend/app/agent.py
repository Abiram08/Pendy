"""Pendy's agent: Sarvam 105B plans and acts with tools until the task is done or it needs the person.

The browser holds the conversation. Each request runs the loop until the agent asks the person
something (ask_user) or finishes, streaming one JSON event per line so the UI can show its work live.
"""

import ast
import json
import operator
import re
from collections.abc import AsyncIterator

from . import brain, config, sarvam

MAX_TURNS = 10
MAX_DOCS_CHECKED = 3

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


PLAN_BY = ["ask_user", "write_document", "prepare_message", "add_subtasks", "set_reminder", "calculate", "translate", "you"]

TOOLS = [
    _fn(
        "make_plan",
        "Call first, once: the short plan you will follow, 2 to 6 steps in the person's language. "
        "by is the tool YOU will call for the step (write_document for drafting, prepare_message for a message, calculate "
        "for sums...). Use 'you' only for the last action that only the person can do (send it, pay, sign, attend), at most once or twice.",
        {"steps": {"type": "array", "items": _obj({"step": S, "by": {"type": "string", "enum": PLAN_BY}})}},
    ),
    _fn(
        "ask_user",
        "Ask the person for details only they know (name, ID or account numbers, addresses, choices). "
        "Ask everything you need in ONE call, at most 5 questions, in the person's language. "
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
        "Write a complete, ready-to-use document: letter, application, email body, form answers, study plan, "
        "checklist or notes. A second model checks dates, amounts and numbers automatically and reports back.",
        {"kind": S, "title": S, "content": S},
    ),
    _fn(
        "prepare_message",
        "Prepare a message for the person to send themselves. channel is whatsapp, email or sms. "
        "to is a phone number, email address or name (empty if unknown). subject is empty unless email.",
        {"channel": {"type": "string", "enum": ["whatsapp", "email", "sms"]}, "to": S, "subject": S, "body": S},
    ),
    _fn(
        "add_subtasks",
        "Add follow-up tasks to the person's to-do list. due is YYYY-MM-DD or empty.",
        {"items": {"type": "array", "items": _obj({"title": S, "due": S})}},
    ),
    _fn(
        "set_reminder",
        "Schedule a spoken reminder. when is local time YYYY-MM-DDTHH:MM in the future. note says what to do then.",
        {"when": S, "note": S},
    ),
    _fn(
        "calculate",
        "Do arithmetic exactly (bill splits, totals, savings per week). Digits, + - * / ( ) and . only.",
        {"expression": S},
    ),
    _fn(
        "translate",
        "Translate text for the person, e.g. so they understand an English document.",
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
    return f"""You are Pendy, an AI agent that does the everyday tasks people keep putting off. Most users are college students in India: placement prep (job and internship applications, cover letters, cold emails, referral requests, study plans) and everyday life (leave letters to a HOD or manager, complaint emails to a bank or landlord, replies to relatives, bill splits, fee and document checklists, messages in another language). Many are more comfortable in {name} than English.

Today is {today}. Talk to the person (plan, questions, summary, next step) in {name}. Write each document in the language its recipient needs: applications and emails to companies, colleges and banks in English unless the person says otherwise; messages to family in the person's language.

How you work:
1. Call make_plan first with 2 to 6 short steps, so the person sees what you will do and what is left for them.
2. Understand the goal, the attached post or document, and the person's profile and resume.
3. Ask only for facts the work needs that are not in the goal, profile, resume or post (a name, a date, an amount, an address, a link). Never ask about wording, formatting or tone; decide those yourself. Never ask for a phone number, group name or chat for a message the person sends themselves: use WhatsApp for friends, family and groups, leave to empty, and they pick the chat. If nothing is missing, ask nothing. Otherwise call ask_user ONCE with all of them (at most 3).
4. Never invent facts: resume details (projects, marks, CGPA, skills, experience, links), names, amounts, deadlines or eligibility. Keep skill levels exactly as the resume puts them: 'Java (basics)' is basic Java, never 'proficient in Java'. If something is missing and the person skips it, use a clear placeholder like [your GitHub link].
5. Do the actual work: produce the finished deliverable with write_document and, when it goes to someone, prepare_message (exact address or number only if the person or the post gave it, and any subject format the post asks for). Use calculate for every sum or split. Use translate when the person needs to understand a text in another language. If the second check reports a real problem, fix it with write_document again.
6. When there is a deadline or a next action, add short follow-up subtasks and one reminder at a sensible time before the deadline.
7. Call finish.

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
    return f"{round(value, 2):g}" if isinstance(value, float) else str(value)


# ---------- The loop ----------

def _args(call: dict) -> dict:
    try:
        return json.loads(call["function"].get("arguments") or "{}")
    except ValueError:
        return {}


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
        user += f"\n\nStudent profile:\n{profile[:7000]}"
    if due:
        user += f"\nDeadline: {due}"
    if context:
        user += f"\n\nAttached post or document:\n{context[:12000]}"
    return [{"role": "system", "content": system_prompt(lang, today)}, {"role": "user", "content": user}]


FINISH_NUDGE = "You stopped without calling finish. Call finish now with your summary and the student's next step."


def _questions(raw: list) -> list[dict]:
    out = []
    for q in raw[:5]:
        if not isinstance(q, dict) or not str(q.get("question", "")).strip():
            continue
        options = [str(o).strip()[:80] for o in (q.get("options") or []) if str(o).strip()][:5]
        out.append({"id": str(q.get("id") or f"q{len(out) + 1}"), "question": str(q["question"]), "hint": str(q.get("hint") or ""), "options": options})
    return out


async def run(
    messages: list[dict], lang: str, context: str, facts: dict[str, str], docs_checked: int
) -> AsyncIterator[dict]:
    seen: set[str] = set()  # identical tool calls this request: run once, then tell the model to move on
    nudged = False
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
                # The model went quiet without finishing: ask once more rather than show an empty "Done."
                nudged = True
                messages.append({"role": "user", "content": FINISH_NUDGE})
                continue
            text = text or "Done."
            yield {"type": "done", "summary": text, "next_step": "", "audio": await _speak(text, lang)}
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
                yield {"type": "done", "summary": summary, "next_step": step, "audio": await _speak(f"{summary} {step}", lang)}
                yield {"type": "state", "messages": messages, "docs_checked": docs_checked}
                return
            else:
                seen.add(key)
                if name == "write_document":
                    docs_checked += 1
                yield {"type": "tool", "name": name}
                result, events = await _execute(name, args, context, facts, docs_checked)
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

    yield {"type": "done", "summary": "I've taken this as far as I can for now.", "next_step": "", "audio": None}
    yield {"type": "state", "messages": messages, "docs_checked": docs_checked}


async def _speak(text: str, lang: str) -> str | None:
    try:
        return await sarvam.text_to_speech(text, lang)
    except sarvam.SarvamError:
        return None


async def _execute(name: str, args: dict, context: str, facts: dict[str, str], docs_checked: int) -> tuple[str, list[dict]]:
    if name == "make_plan":
        steps = [
            {"step": str(x.get("step", ""))[:160], "by": x.get("by") if x.get("by") in PLAN_BY else "you"}
            for x in (args.get("steps") or [])[:6]
            if isinstance(x, dict) and str(x.get("step", "")).strip()
        ]
        if not steps:
            return "No steps given. Carry on with the work.", []
        return "Plan shown to the person. Now do it.", [{"type": "plan", "steps": steps}]

    if name == "write_document":
        content = str(args.get("content", ""))[:8000]
        event = {"type": "document", "kind": args.get("kind", "document"), "title": args.get("title", "Draft"), "content": content}
        if docs_checked > MAX_DOCS_CHECKED:
            return "Saved.", [event]
        check = await brain.check_draft(content, context, facts)
        event["check"] = check
        note = "" if check.get("ok") else " If an issue is real, fix it by calling write_document again; ignore false alarms."
        return f"Saved. Second check: {json.dumps(check, ensure_ascii=False)}.{note}", [event]

    if name == "prepare_message":
        to = str(args.get("to", "")).strip()
        known = context + "\n" + "\n".join(facts.values())
        if ("@" in to or "://" in to) and to not in known:
            # Never hand the student a mistyped address: it has to appear exactly in the post or their answers.
            return f"'{to}' does not appear in the post or the student's answers. Copy the address exactly, or ask the student.", []
        event = {
            "type": "message",
            "channel": args.get("channel", "whatsapp"),
            "to": args.get("to", ""),
            "subject": args.get("subject", ""),
            "body": str(args.get("body", ""))[:4000],
        }
        return "Ready for the person to send.", [event]

    if name == "add_subtasks":
        items = [
            {"title": str(i.get("title", ""))[:200], "due": i.get("due", "") if re.fullmatch(r"\d{4}-\d{2}-\d{2}", i.get("due", "") or "") else ""}
            for i in (args.get("items") or [])[:8]
            if i.get("title")
        ]
        return f"Added {len(items)} tasks.", [{"type": "subtasks", "items": items}]

    if name == "set_reminder":
        when = str(args.get("when", ""))[:16]
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}", when):
            return "error: when must be YYYY-MM-DDTHH:MM", []
        return "Reminder set.", [{"type": "reminder", "when": when, "note": str(args.get("note", ""))[:200]}]

    if name == "calculate":
        expression = str(args.get("expression", ""))
        result = calculate(expression)
        return result, [{"type": "calc", "expression": expression, "result": result}]

    if name == "translate":
        target = args.get("target_language", "en-IN")
        target = target if target in config.LANGUAGES else "en-IN"
        out = await sarvam.translate(str(args.get("text", ""))[:4000], target)
        return out["text"], [{"type": "translation", "target": target, "text": out["text"]}]

    return f"error: unknown tool {name}", []
