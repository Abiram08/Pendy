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


TOOLS = [
    _fn(
        "ask_user",
        "Ask the person for details only they know (name, ID or account numbers, addresses, choices). "
        "Ask everything you need in ONE call, at most 5 questions, in the person's language.",
        {"questions": {"type": "array", "items": _obj({"id": S, "question": S, "hint": S})}},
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
    return f"""You are Pendy, an AI agent that gets everyday tasks done for people in India: applications, letters, \
emails, replies, forms, bills, plans and errands. Many users are more comfortable in {name} than English.

Today is {today}. Talk to the person (questions, summary, next step) in {name}. Write each document in the \
language its recipient needs: official letters and applications usually in English unless the person asks otherwise.

How you work:
1. Understand the goal and any attached document. Work out the deadline and exactly what must be produced.
2. If personal details are missing, call ask_user ONCE with every question you need. Never invent names, \
numbers, IDs, addresses, amounts or dates. If the person skips one, use a clear placeholder like [your address].
3. Do the actual work: produce the finished deliverable with write_document and/or prepare_message. \
Use calculate for any arithmetic. If the second check reports a real problem, fix it with write_document again.
4. When there is a deadline or a next action, add short follow-up subtasks and one reminder at a sensible time.
5. Call finish.

You cannot send, submit, pay, browse or call anyone. You get everything ready; the person does the final click. \
Be efficient: one round of questions, few tool calls, no chatter."""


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


def start_messages(goal: str, context: str, due: str, lang: str, today: str) -> list[dict]:
    user = f"Task: {goal}"
    if due:
        user += f"\nDeadline: {due}"
    if context:
        user += f"\n\nAttached document (from OCR):\n{context[:12000]}"
    return [{"role": "system", "content": system_prompt(lang, today)}, {"role": "user", "content": user}]


async def run(
    messages: list[dict], lang: str, context: str, facts: dict[str, str], docs_checked: int
) -> AsyncIterator[dict]:
    for _ in range(MAX_TURNS):
        yield {"type": "thinking"}
        msg = await sarvam.chat_tools(messages, TOOLS)
        messages.append(_assistant(msg))
        calls = msg.get("tool_calls") or []
        if msg.get("content") and calls:
            yield {"type": "say", "text": msg["content"].strip()}
        if not calls:
            text = (msg.get("content") or "").strip() or "Done."
            yield {"type": "done", "summary": text, "next_step": "", "audio": await _speak(text, lang)}
            yield {"type": "state", "messages": messages, "docs_checked": docs_checked}
            return

        pending = None
        for call in calls:
            name, args = call["function"]["name"], _args(call)
            if name == "ask_user":
                if pending is None:
                    pending = (call["id"], args.get("questions") or [])
                    continue
                result, events = "Ask all questions in one ask_user call.", []
            elif name == "finish":
                summary, step = args.get("summary", "Done."), args.get("next_step", "")
                messages.append({"role": "tool", "tool_call_id": call["id"], "content": "ok"})
                yield {"type": "done", "summary": summary, "next_step": step, "audio": await _speak(f"{summary} {step}", lang)}
                yield {"type": "state", "messages": messages, "docs_checked": docs_checked}
                return
            else:
                if name == "write_document":
                    docs_checked += 1
                result, events = await _execute(name, args, context, facts, docs_checked)
            for e in events:
                yield e
            messages.append({"role": "tool", "tool_call_id": call["id"], "content": result})

        if pending:
            yield {"type": "ask", "id": pending[0], "questions": pending[1][:5]}
            yield {"type": "state", "messages": messages, "docs_checked": docs_checked}
            return

    yield {"type": "done", "summary": "I've taken this as far as I can for now.", "next_step": "", "audio": None}
    yield {"type": "state", "messages": messages, "docs_checked": docs_checked}


async def _speak(text: str, lang: str) -> str | None:
    try:
        return await sarvam.text_to_speech(text, lang)
    except sarvam.SarvamError:
        return None


async def _execute(name: str, args: dict, context: str, facts: dict[str, str], docs_checked: int) -> tuple[str, list[dict]]:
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
