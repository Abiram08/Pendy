import difflib
import hashlib
import json
import re
from datetime import date

from fastapi import Depends, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import agent, brain, config, sarvam, webpage
from .guard import Cache, cached, limit

app = FastAPI(title="Pendy")
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173"], allow_methods=["*"], allow_headers=["*"])


@app.exception_handler(sarvam.SarvamError)
async def sarvam_error(_, exc: sarvam.SarvamError):
    if exc.status == 402:
        return JSONResponse({"detail": "Pendy's Sarvam credits ran out."}, status_code=402)
    status = exc.status if exc.status in (400, 413, 422, 429, 503) else 502
    return JSONResponse({"detail": f"Sarvam: {exc.message}"}, status_code=status)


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
    today: str = Field(default_factory=lambda: date.today().isoformat())


class TextIn(Base):
    text: str = Field(max_length=4000)


class DumpIn(Base):
    text: str = Field(min_length=3, max_length=3000)
    now: str = Field(default="09:00", pattern=r"^\d{2}:\d{2}$")


class TaskIn(Base):
    title: str = Field(max_length=300)
    due: str = ""
    context: str = Field(default="", max_length=15000)


class StepIn(TaskIn):
    dread: int = Field(default=3, ge=1, le=5)


class DraftIn(TaskIn):
    answers: dict[str, str] = {}


class CheckIn(DraftIn):
    draft: str = Field(max_length=8000)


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
    pending_id: str = ""
    answers: dict[str, str] = {}
    facts: dict[str, str] = {}
    docs_checked: int = 0
    profile: str = Field(default="", max_length=9000)


class TodayIn(Base):
    role: str = Field(default="", max_length=120)
    weak_topics: list[str] = Field(default_factory=list, max_length=20)
    applications: list[dict] = Field(default_factory=list, max_length=30)
    coding_title: str = Field(default="", max_length=200)
    done_concepts: list[str] = Field(default_factory=list, max_length=50)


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

@app.get("/api/health")
async def health():
    return {"ok": True, "key_set": bool(config.SARVAM_API_KEY), "dubbing": config.DUBBING_ENABLED}


# ---------- Capture ----------

@app.post("/api/task/parse", dependencies=[Depends(limit("ai"))])
async def task_parse(body: TextIn):
    lang = _lang(body.lang)
    task = await brain.parse_task(body.text, body.today, lang)
    task["urgency"] = await brain.urgency(task["title"], task["due"], body.today, body.text)
    return task


@app.post("/api/dump", dependencies=[Depends(limit("ai"))])
async def dump(body: DumpIn):
    """Brain dump: one messy list in, separate tasks out, each marked for Pendy or for the person."""
    return await brain.triage(body.text, body.today, body.now, _lang(body.lang))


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


@app.post("/api/resume", dependencies=[Depends(limit("scan"))])
async def resume(file: UploadFile = File(...)):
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
    lang, today = _lang(lang), today or date.today().isoformat()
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
    info["urgency"] = await cached(
        Cache.key("urg", post, today), lambda: brain.urgency(info["title"], info["due"], today, info["summary"])
    )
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


@app.post("/api/urgency", dependencies=[Depends(limit("ai"))])
async def urgency(body: TaskIn):
    return await cached(
        Cache.key("urg", body.title, body.due, body.today),
        lambda: brain.urgency(body.title, body.due, body.today, body.context),
    )


# ---------- Agent ----------

def _line(event: dict) -> str:
    return json.dumps(event, ensure_ascii=False) + "\n"


@app.post("/api/agent", dependencies=[Depends(limit("agent"))])
async def agent_run(body: AgentIn):
    """Runs Pendy's agent until it finishes or needs the person. Streams NDJSON events."""
    lang = _lang(body.lang)
    system = {"role": "system", "content": agent.system_prompt(lang, body.today)}
    if body.messages:
        # The system prompt is always the server's own; the rest is this person's run.
        history = [m for m in body.messages if m.get("role") in {"user", "assistant", "tool"}]
        messages = [system, *history]
        if body.pending_id:
            reply = {k: v for k, v in body.answers.items() if v.strip()} or {"note": "The person skipped these questions."}
            messages.append({"role": "tool", "tool_call_id": body.pending_id, "content": json.dumps(reply, ensure_ascii=False)})
    else:
        messages = agent.start_messages(body.goal, body.context, body.due, lang, body.today, body.profile)
    # The second check compares drafts against the post AND the resume, so invented resume facts get caught.
    check_context = f"{body.context}\n\nSTUDENT PROFILE AND RESUME:\n{body.profile}" if body.profile else body.context
    facts = {**body.facts, **body.answers}

    async def stream():
        try:
            async for event in agent.run(messages, lang, check_context, facts, body.docs_checked):
                yield _line(event)
        except sarvam.SarvamError as exc:
            message = "Pendy's Sarvam credits ran out." if exc.status == 402 else f"Sarvam: {exc.message}"
            yield _line({"type": "error", "message": message})
        except HTTPException as exc:
            yield _line({"type": "error", "message": str(exc.detail)})
        except Exception:  # noqa: BLE001 - surface any failure to the UI instead of a broken stream
            yield _line({"type": "error", "message": "Pendy hit a problem. Please try again."})

    return StreamingResponse(stream(), media_type="application/x-ndjson")


# ---------- Today's 3 ----------

@app.post("/api/today", dependencies=[Depends(limit("ai"))])
async def today_plan(body: TodayIn):
    lang = _lang(body.lang)
    apps = [{"id": str(a.get("id", "")), "title": str(a.get("title", ""))[:200], "due": str(a.get("due") or "")} for a in body.applications]
    app_id = await brain.pick_application(apps, body.today)
    app_title = next((f"{a['title']} (deadline {a['due'] or 'not given'})" for a in apps if a["id"] == app_id), "")
    plan = await brain.plan_today(body.role, body.weak_topics, app_title, body.coding_title, body.done_concepts, lang)
    return {"application_id": app_id, **plan}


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


@app.post("/api/later/check", dependencies=[Depends(limit("ai"))])
async def later_check(body: CheckIn):
    return await brain.check_draft(body.draft, body.context, body.answers)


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


# ---------- Dubbing ----------

@app.post("/api/dub", dependencies=[Depends(limit("dub"))])
async def dub(video: UploadFile = File(...), lang: str = Form("ta-IN")):
    if not config.DUBBING_ENABLED:
        raise HTTPException(503, "Dubbing is switched off on this server.")
    target = _lang(lang)
    if target == "en-IN":
        raise HTTPException(400, "Pick an Indian language to dub into.")
    data = await _read(video, config.MAX_VIDEO_BYTES, "video")
    return {"job_id": await sarvam.dub_start(data, video.content_type or "video/mp4", target)}


@app.get("/api/dub/{job_id}")
async def dub_status(job_id: str):
    if not job_id.replace("_", "").replace("-", "").isalnum():
        raise HTTPException(400, "Bad job id.")
    return await sarvam.dub_status(job_id)


# ---------- Frontend ----------

if config.FRONTEND_DIST.exists():
    app.mount("/assets", StaticFiles(directory=config.FRONTEND_DIST / "assets"), name="assets")

    @app.get("/{path:path}")
    async def spa(path: str):
        target = config.FRONTEND_DIST / path
        if path and target.is_file() and config.FRONTEND_DIST in target.resolve().parents:
            return FileResponse(target)
        return FileResponse(config.FRONTEND_DIST / "index.html")
