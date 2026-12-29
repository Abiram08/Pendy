import asyncio
import contextlib
import difflib
import hashlib
import json
import logging
import re
import secrets
from datetime import date, datetime, timedelta, timezone

import httpx
from fastapi import Depends, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import agent, brain, config, dates, notify, reminders, runs, sarvam, webpage
from .guard import Cache, cached, limit
from .store import get_json, set_json, store

log = logging.getLogger("pendy")


@contextlib.asynccontextmanager
async def lifespan(_: FastAPI):
    loop = asyncio.create_task(reminders.forever())
    yield
    loop.cancel()


app = FastAPI(title="Pendy", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173"], allow_methods=["*"], allow_headers=["*"])


@app.exception_handler(sarvam.SarvamError)
async def sarvam_error(_, exc: sarvam.SarvamError):
    if exc.status == 402:
        return JSONResponse({"detail": "Pendy's Sarvam credits ran out."}, status_code=402)
    status = exc.status if exc.status in (400, 413, 422, 429, 503) else 502
    return JSONResponse({"detail": f"Sarvam: {exc.message}"}, status_code=status)


@app.exception_handler(httpx.HTTPError)
async def network_error(_, exc: httpx.HTTPError):
    log.warning("network: %r", exc)
    return JSONResponse({"detail": "Pendy couldn't reach a service it needs. Please try again."}, status_code=502)


def india_today() -> str:
    return datetime.now(timezone(timedelta(seconds=config.IST_OFFSET))).date().isoformat()


def _lang(code: str | None) -> str:
    return code if code in config.LANGUAGES else "en-IN"


async def _read(upload: UploadFile, max_bytes: int, kind: str) -> bytes:
    data = await upload.read(max_bytes + 1)
    if len(data) > max_bytes:
        raise HTTPException(413, f"That {kind} is too large (max {max_bytes // (1024 * 1024)} MB).")
    if not data:
        raise HTTPException(400, f"The {kind} is empty.")
    return data


class Base(BaseModel):
    lang: str = "en-IN"
    today: str = Field(default_factory=india_today, pattern=r"^\d{4}-\d{2}-\d{2}$")


class TextIn(Base):
    text: str = Field(max_length=4000)


class DumpIn(Base):
    text: str = Field(default="", max_length=3000)
    notice: str = Field(default="", max_length=8000)
    now: str = Field(default="09:00", pattern=r"^\d{2}:\d{2}$")


class TaskIn(Base):
    title: str = Field(max_length=300)
    due: str = ""
    context: str = Field(default="", max_length=15000)


class StepIn(TaskIn):
    dread: int = Field(default=3, ge=1, le=5)


class PlanIn(TaskIn):
    when: str = Field(max_length=100)
    where: str = Field(default="", max_length=200)


class RemindIn(TaskIn):
    step: str = Field(default="", max_length=500)
    reward: str = Field(default="", max_length=120)


class AgentIn(Base):
    goal: str = Field(max_length=1000)
    context: str = Field(default="", max_length=15000)
    due: str = ""
    messages: list[dict] = Field(default_factory=list, max_length=80)
    answers: dict[str, str] = {}
    facts: dict[str, str] = {}
    docs_checked: int = 0
    profile: str = Field(default="", max_length=9000)
    # Who to message when the page is closed, and what about.
    device: str = Field(default="", pattern=r"^([0-9a-f-]{36})?$")
    task: str = Field(default="", max_length=60)
    title: str = Field(default="", max_length=300)


class DeviceIn(BaseModel):
    device: str = Field(pattern=r"^[0-9a-f-]{36}$")
    lang: str = "en-IN"


class PushIn(DeviceIn):
    subscription: dict


class EmailIn(DeviceIn):
    email: str = Field(max_length=200, pattern=r"^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+$")


class CodeIn(DeviceIn):
    code: str = Field(pattern=r"^\d{6}$")


class RememberItem(BaseModel):
    id: str = Field(max_length=60, pattern=r"^[^|]+$")
    title: str = Field(max_length=300)
    step: str = Field(default="", max_length=400)
    state: str = Field(default="you", pattern="^(you|pendy|ready)$")
    at: float | None = None  # epoch seconds; empty cancels
    lang: str = ""


class RememberIn(DeviceIn):
    items: list[RememberItem] = Field(max_length=60)


class ActIn(DeviceIn):
    task: str = Field(max_length=60)
    action: str = Field(pattern="^(done|hour)$")


class ConceptIn(Base):
    title: str = Field(max_length=200)
    topic: str = Field(default="", max_length=120)
    role: str = Field(default="", max_length=120)


class MockIn(Base):
    role: str = Field(default="", max_length=120)
    weak_topics: list[str] = Field(default_factory=list, max_length=20)
    asked: list[str] = Field(default_factory=list, max_length=30)


class BriefingIn(Base):
    kind: str = Field(pattern="^(morning|evening)$")
    due_today: list[str] = Field(default_factory=list, max_length=20)
    done_today: list[str] = Field(default_factory=list, max_length=30)
    soon: list[str] = Field(default_factory=list, max_length=10)
    moved: int = Field(default=0, ge=0, le=50)


class TranslateIn(BaseModel):
    text: str = Field(max_length=6000)
    target: str
    source: str | None = None


# ---------- Health ----------

@app.api_route("/api/health", methods=["GET", "HEAD"])
async def health():
    return {"ok": True, "key_set": bool(config.SARVAM_API_KEY), "push_key": notify.PUBLIC_KEY, "email": config.MAIL_READY,
            "invite_only": bool(config.INVITE_CODE)}


# ---------- Capture ----------

@app.post("/api/dump", dependencies=[Depends(limit("ai"))])
async def dump(body: DumpIn):
    """Everything they're avoiding, said in one breath, comes back as separate tasks: Pendy's or theirs."""
    if len(body.text.strip()) < 3 and not body.notice.strip():
        raise HTTPException(400, "Tell Pendy what you're putting off.")
    return await brain.triage(body.text, body.today, body.now, _lang(body.lang), body.notice)


async def _document_text(file: UploadFile) -> str:
    """Document AI turns an uploaded PDF or image into text (cached by content)."""
    data = await _read(file, config.MAX_DOC_BYTES, "file")
    name = (file.filename or "upload").lower()
    if not name.endswith((".pdf", ".png", ".jpg", ".jpeg")):
        raise HTTPException(415, "Upload a PDF, PNG or JPG.")
    mime = file.content_type or "application/octet-stream"
    digest = hashlib.sha256(data).hexdigest()
    text = await cached(f"doc:{digest}", lambda: sarvam.parse_document(data, name, mime))
    if not text:
        raise HTTPException(422, "Couldn't find any text in that file.")
    return text


@app.post("/api/read", dependencies=[Depends(limit("scan"))])
async def read_file(file: UploadFile = File(...)):
    return {"text": (await _document_text(file))[:8000]}


@app.post("/api/job", dependencies=[Depends(limit("scan"))])
async def job(
    file: UploadFile | None = File(None),
    text: str = Form(""),
    url: str = Form("", max_length=2000),
    resume: str = Form(""),
    role: str = Form(""),
    lang: str = Form("en-IN"),
    today: str = Form(""),
):
    """Reads a pasted, uploaded or linked job post against the student's resume."""
    lang, today = _lang(lang), today or india_today()
    if file and file.filename:
        post = await _document_text(file)
    elif url.strip():
        # One page the student picked, fetched because they asked. Pendy never searches or crawls job boards.
        post = await cached(Cache.key("page", url.strip(), today), lambda: webpage.read_job_page(url))
    else:
        post = text.strip()
    if len(post) < 40:
        raise HTTPException(400, "Paste the job post text or upload a screenshot or PDF of it.")
    post, resume, role = post[:12000], resume[:8000], role[:120]
    info = dict(
        await cached(Cache.key("job", post, resume, role, lang, today), lambda: brain.read_job(post, resume, role, today, lang))
    )
    # Addresses and links must be copied exactly, so only keep one that is really in the post.
    if info.get("apply_to") and info["apply_to"] not in post:
        info["apply_to"] = url.strip() if url.strip() else ""
    seen: set[str] = set()
    rows = []
    for e in info.get("eligibility", []):
        # Rules must read as the post wrote them: snap a garbled copy ("202027") back to the post's own words.
        e = {**e, "rule": _snap_to_source(e["rule"], post)}
        if e["rule"].lower() not in seen:
            seen.add(e["rule"].lower())
            rows.append(e)
    info["eligibility"] = rows
    # A skill the resume already names is not missing, whatever the model said.
    info["missing_skills"] = [k for k in info.get("missing_skills", []) if not _resume_covers(k, resume)]
    # Dates are checked against the post itself: a misread month would make a wrong countdown.
    day = date.fromisoformat(today)
    info["due"] = dates.fix_due(str(info.get("due", "")), post, day)
    info["key_dates"] = dates.fix_key_dates([d for d in info.get("key_dates", []) if isinstance(d, dict)], post, day)
    info["rounds"] = [_snap_to_source(str(r), post)[:160] for r in info.get("rounds", []) if str(r).strip()][:6]
    info["source_text"] = post
    return info


def _snap_to_source(rule: str, source: str) -> str:
    """Returns the stretch of source text that best matches rule, when the match is close enough."""
    rule = rule.strip()
    if not rule or rule.lower() in source.lower():
        return rule
    n, best, best_at = len(rule), 0.0, -1
    low, target = source.lower(), rule.lower()
    for start in range(0, max(1, len(source) - n + 1)):
        window = low[start : start + n]
        if window[:1] != target[:1]:
            continue
        ratio = difflib.SequenceMatcher(None, target, window).ratio()
        if ratio > best:
            best, best_at = ratio, start
    if best < 0.85:
        return rule
    # The copy may be a few characters longer or shorter than the original: pick the best end point.
    start = best_at
    end = max(
        range(max(start + 1, start + n - 8), min(len(source), start + n + 8) + 1),
        key=lambda e: difflib.SequenceMatcher(None, target, low[start:e]).ratio(),
    )
    # Widen to whole words so the snapped text doesn't start or end mid-word.
    while start > 0 and source[start - 1].isalnum():
        start -= 1
    while end < len(source) and source[end].isalnum():
        end += 1
    return source[start:end].strip()


_FILLER = {"strong", "good", "basic", "basics", "knowledge", "of", "in", "and", "with", "experience", "understanding", "skills", "skill", "familiarity", "proficiency", "working", "the", "a"}


def _resume_covers(skill: str, resume: str) -> bool:
    """True when every meaningful word of at least one alternative ("Java or Python") appears in the resume."""
    words = {w.strip(".") for w in re.findall(r"[a-z0-9+#.]+", resume.lower())}
    words |= {w.rstrip("s") for w in words}
    for option in re.split(r"\s+or\s+|/|,", skill.lower()):
        terms = [t.strip(".").rstrip("s") for t in re.findall(r"[a-z0-9+#.]+", option) if t.strip(".") not in _FILLER]
        if terms and all(t in words for t in terms):
            return True
    return False


# ---------- Agent ----------

def _line(event: dict) -> str:
    return json.dumps(event, ensure_ascii=False) + "\n"


MAX_RUN_CHARS = 200_000


@app.post("/api/agent", dependencies=[Depends(limit("agent"))])
async def agent_run(body: AgentIn):
    """Starts a turn of Pendy's agent on the server and streams it. It keeps going if the page closes."""
    lang = _lang(body.lang)
    if body.messages:
        if len(json.dumps(body.messages)) > MAX_RUN_CHARS:
            raise HTTPException(413, "This task's history is too long to continue. Use Redo to start fresh.")
        # The system prompt is always the server's own; the rest is this person's run.
        history = [m for m in body.messages if m.get("role") in {"user", "assistant", "tool"}]
        agent.close_open_calls(history, body.answers)
        messages = [{"role": "system", "content": agent.system_prompt(lang, body.today)}, *history]
    else:
        messages = agent.start_messages(body.goal, body.context, body.due, lang, body.today, body.profile)
    # The second check and the address check compare against everything the person gave, so inventions get caught.
    given = "\n\n".join(x for x in (f"TASK: {body.goal}", body.context, f"ABOUT THE PERSON:\n{body.profile}" if body.profile else "") if x)
    facts = {**body.facts, **{k: v for k, v in body.answers.items() if v.strip()}}

    async def events():
        try:
            async for event in agent.run(messages, given, facts, body.docs_checked, body.today):
                yield event
        except sarvam.SarvamError as exc:
            yield {"type": "error", "message": "Pendy's Sarvam credits ran out." if exc.status == 402 else f"Sarvam: {exc.message}"}
        except HTTPException as exc:
            yield {"type": "error", "message": str(exc.detail)}
        except Exception:  # noqa: BLE001 - any failure reaches the page instead of a silent stop
            log.exception("agent run failed")
            yield {"type": "error", "message": "Pendy hit a problem. Please try again."}

    async def tell(run: runs.Run):
        """The page may be closed by now, so say how it went."""
        last = next((e for e in reversed(run.events) if e["type"] in ("done", "ask", "error")), None)
        if not body.device or not last:
            return
        text = {
            "done": last.get("next_step") or last.get("summary", ""),
            "ask": next((q["question"] for q in last.get("questions", [])), ""),
            "error": last.get("message", ""),
        }[last["type"]]
        head = {"done": "Ready", "ask": "Pendy has a question", "error": "Pendy got stuck"}[last["type"]]
        await notify.deliver(body.device, title=f"{head}: {body.title or body.goal}", body=text, task=body.task, kind="agent", email=not run.watched)

    run = runs.start(events(), tell)
    return await _stream(run.id, 0)


@app.get("/api/agent/{run_id}")
async def agent_resume(run_id: str, after: int = 0):
    """A page that was closed or lost its connection picks the run up from where it stopped listening."""
    return await _stream(run_id, max(0, after))


async def _stream(run_id: str, after: int) -> StreamingResponse:
    events = await runs.follow(run_id, after)
    if events is None:
        raise HTTPException(404, "That run is gone. Start it again.")

    async def lines():
        if not after:
            yield _line({"type": "run", "id": run_id})
        async for e in events:
            yield _line(e)

    return StreamingResponse(lines(), media_type="application/x-ndjson", headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"})


# ---------- Remembering ----------

@app.post("/api/remember", dependencies=[Depends(limit("remember"))])
async def remember(body: RememberIn):
    """Sets, moves or cancels reminders. Returns what the person did from a notification since last time."""
    now = datetime.now(timezone.utc).timestamp()
    for item in body.items:
        if item.at and item.at > now + 366 * 86400:
            continue
        await reminders.remember(body.device, item.model_dump(), _lang(item.lang or body.lang))
    # A host without a lasting disk forgets everything on restart. "new" tells the page to send its whole list again.
    new = await store.get(f"seen:{body.device}") is None
    await store.set(f"seen:{body.device}", "1", reminders.KEEP)
    return {"changes": await reminders.inbox(body.device), "new": new, "email": (await notify.user(body.device)).get("email", "")}


@app.post("/api/remember/push", dependencies=[Depends(limit("remember"))])
async def remember_push(body: PushIn):
    if not notify.valid_subscription(body.subscription):
        raise HTTPException(400, "This browser gave Pendy a notification address it can't use.")
    await notify.add_subscription(body.device, body.subscription, _lang(body.lang))
    return {"ok": True}


@app.post("/api/remember/test", dependencies=[Depends(limit("remember"))])
async def remember_test(body: DeviceIn):
    return {"sent": await notify.deliver(body.device, title="This is how Pendy will nudge you", body="Close the tab. I'll remember for you.", kind="test")}


@app.post("/api/remember/act", dependencies=[Depends(limit("remember"))])
async def remember_act(body: ActIn):
    await reminders.act(body.device, body.task, body.action)
    return {"ok": True}


@app.post("/api/remember/email", dependencies=[Depends(limit("email"))])
async def remember_email(body: EmailIn):
    """Emails a code first, so nobody can sign someone else up for reminders."""
    if not config.MAIL_READY:
        raise HTTPException(503, "Email isn't switched on for this Pendy.")
    code = f"{secrets.randbelow(10**6):06d}"
    await set_json(f"code:{body.device}", {"email": body.email, "code": code, "tries": 0}, 900)
    try:
        await notify.send_email(body.email, f"{code} is your Pendy code", f"Type {code} in Pendy to get your reminders here.\n\nIf this wasn't you, ignore this email.")
    except httpx.HTTPError:
        raise HTTPException(502, "The email didn't go through. Check the address and try again.") from None
    return {"ok": True}


@app.post("/api/remember/email/confirm", dependencies=[Depends(limit("remember"))])
async def remember_confirm(body: CodeIn):
    saved = await get_json(f"code:{body.device}")
    if not saved or saved["tries"] >= 5:
        raise HTTPException(400, "That code has expired. Ask for a new one.")
    if not secrets.compare_digest(saved["code"], body.code):
        await set_json(f"code:{body.device}", {**saved, "tries": saved["tries"] + 1}, 900)
        raise HTTPException(400, "That's not the code. Check the email again.")
    await store.delete(f"code:{body.device}")
    u = await notify.user(body.device)
    await notify.save_user(body.device, {**u, "email": saved["email"], "lang": _lang(body.lang)})
    return {"email": saved["email"]}


@app.post("/api/remember/off", dependencies=[Depends(limit("remember"))])
async def remember_off(body: DeviceIn):
    """Forgets every address for this person. Reminders with nowhere to go are dropped when they come due."""
    await store.delete(f"user:{body.device}")
    return {"ok": True}


@app.post("/api/concept", dependencies=[Depends(limit("ai"))])
async def concept(body: ConceptIn):
    lang = _lang(body.lang)
    return await cached(
        Cache.key("concept", body.title, body.topic, body.role, lang),
        lambda: brain.explain_concept(body.title, body.topic, body.role, lang),
    )


# ---------- Voice mock ----------

@app.post("/api/mock/question", dependencies=[Depends(limit("voice"))])
async def mock_question(body: MockIn):
    lang = _lang(body.lang)
    q = await brain.mock_question(body.role, body.weak_topics, body.asked, lang)
    return {**q, "audio": await sarvam.text_to_speech(q["question"], lang)}


@app.post("/api/mock/answer", dependencies=[Depends(limit("voice"))])
async def mock_answer(
    audio: UploadFile = File(...),
    question: str = Form(..., max_length=600),
    rubric: str = Form("", max_length=1000),
    lang: str = Form("en-IN"),
):
    lang = _lang(lang)
    data = await _read(audio, config.MAX_AUDIO_BYTES, "recording")
    heard = await sarvam.speech_to_text(data, audio.filename or "clip.webm", audio.content_type or "audio/webm", lang)
    said = heard["transcript"].strip()
    if not said:
        raise HTTPException(422, "Pendy couldn't hear an answer. Try again a little closer to the mic.")
    result = await brain.grade_answer(question, rubric, said, lang)
    spoken = f"{result['went_well']} {result['improve']}"
    return {"heard": said, **result, "audio": await sarvam.text_to_speech(spoken, lang)}


# ---------- Routines ----------

@app.post("/api/briefing", dependencies=[Depends(limit("voice"))])
async def briefing(body: BriefingIn):
    lang = _lang(body.lang)
    clip = lambda items: [str(i)[:160] for i in items]  # noqa: E731
    text = await brain.briefing(body.kind, lang, clip(body.due_today), clip(body.done_today), clip(body.soon), body.moved)
    return {"text": text, "audio": await sarvam.text_to_speech(text, lang)}


# ---------- Later ----------

@app.post("/api/later/reason", dependencies=[Depends(limit("ai"))])
async def later_reason(body: TextIn):
    return await brain.classify_reason(body.text)


@app.post("/api/later/step", dependencies=[Depends(limit("ai"))])
async def later_step(body: StepIn):
    return await brain.tiny_step(body.title, body.context, _lang(body.lang), body.dread)


@app.post("/api/steps", dependencies=[Depends(limit("ai"))])
async def steps(body: TaskIn):
    return {"steps": await brain.break_down(body.title, body.context, _lang(body.lang))}


@app.post("/api/later/pep", dependencies=[Depends(limit("ai"))])
async def later_pep(body: TaskIn):
    lang = _lang(body.lang)
    text = await brain.pep_line(body.title, lang)
    return {"text": text, "audio": await sarvam.text_to_speech(text, lang)}


@app.post("/api/later/checkin", dependencies=[Depends(limit("voice"))])
async def later_checkin(
    audio: UploadFile = File(...), title: str = Form(...), lang: str = Form("en-IN")
):
    lang = _lang(lang)
    data = await _read(audio, config.MAX_AUDIO_BYTES, "recording")
    heard = await sarvam.speech_to_text(data, audio.filename or "clip.webm", audio.content_type or "audio/webm", lang)
    said = heard["transcript"] or "(silence)"
    score = await brain.made_progress(title, said)
    reply = await brain.checkin_reply(title, said, score >= 0.5, lang)
    return {
        "heard": said,
        "progress": score,
        "reply": reply,
        "audio": await sarvam.text_to_speech(reply, lang),
    }


@app.post("/api/later/plan", dependencies=[Depends(limit("ai"))])
async def later_plan(body: PlanIn):
    return await brain.if_then_plan(body.title, body.when, body.where, _lang(body.lang))


@app.post("/api/remind", dependencies=[Depends(limit("voice"))])
async def remind(body: RemindIn):
    lang = _lang(body.lang)
    text = await brain.reminder_line(body.title, body.step, body.reward, lang)
    return {"text": text, "audio": await sarvam.text_to_speech(text, lang)}


# ---------- Voice and language ----------

@app.post("/api/stt", dependencies=[Depends(limit("voice"))])
async def stt(audio: UploadFile = File(...), lang: str = Form("unknown")):
    data = await _read(audio, config.MAX_AUDIO_BYTES, "recording")
    code = lang if lang in config.LANGUAGES else "unknown"
    return await sarvam.speech_to_text(data, audio.filename or "clip.webm", audio.content_type or "audio/webm", code)


@app.post("/api/dictate", dependencies=[Depends(limit("voice"))])
async def dictate(audio: UploadFile = File(...), lang: str = Form("")):
    data = await _read(audio, config.MAX_AUDIO_BYTES, "recording")
    code = lang if lang in config.LANGUAGES else ""
    return await sarvam.dictate(data, audio.filename or "clip.webm", audio.content_type or "audio/webm", code)


@app.post("/api/tts", dependencies=[Depends(limit("voice"))])
async def tts(body: TextIn):
    lang = _lang(body.lang)
    audio = await cached(Cache.key("tts", body.text, lang), lambda: sarvam.text_to_speech(body.text, lang))
    return {"audio": audio}


@app.post("/api/translate", dependencies=[Depends(limit("ai"))])
async def translate(body: TranslateIn):
    target = _lang(body.target)
    return await cached(
        Cache.key("tr", body.text, target, body.source), lambda: sarvam.translate(body.text, target, body.source)
    )


# ---------- Frontend ----------

if config.FRONTEND_DIST.exists():
    # Link previews need a full address for the picture, and only the running server knows its own.
    INDEX = (config.FRONTEND_DIST / "index.html").read_text(encoding="utf-8").replace("%APP_URL%", config.APP_URL)

    app.mount("/assets", StaticFiles(directory=config.FRONTEND_DIST / "assets"), name="assets")

    @app.api_route("/{path:path}", methods=["GET", "HEAD"])
    async def spa(path: str):
        target = config.FRONTEND_DIST / path
        if path and target.is_file() and config.FRONTEND_DIST in target.resolve().parents:
            return FileResponse(target)
        if path.startswith("api/"):
            raise HTTPException(404, "Pendy has no such page.")
        return HTMLResponse(INDEX, headers={"Cache-Control": "no-cache"})
