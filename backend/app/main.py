import hashlib
import json
from datetime import date

from fastapi import Depends, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import agent, brain, config, sarvam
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


@app.post("/api/scan", dependencies=[Depends(limit("scan"))])
async def scan(file: UploadFile = File(...), lang: str = Form("en-IN"), today: str = Form("")):
    lang, today = _lang(lang), today or date.today().isoformat()
    data = await _read(file, config.MAX_DOC_BYTES, "file")
    name = (file.filename or "notice").lower()
    if not name.endswith((".pdf", ".png", ".jpg", ".jpeg")):
        raise HTTPException(415, "Upload a PDF, PNG or JPG.")
    mime = file.content_type or "application/octet-stream"
    digest = hashlib.sha256(data).hexdigest()

    markdown = await cached(f"doc:{digest}", lambda: sarvam.parse_document(data, name, mime))
    if not markdown:
        raise HTTPException(422, "Couldn't find any text in that file.")
    notice = dict(await cached(Cache.key("notice", digest, lang, today), lambda: brain.read_notice(markdown, today, lang)))
    notice["urgency"] = await cached(
        Cache.key("urg", digest, today), lambda: brain.urgency(notice["title"], notice["due"], today, notice["summary"])
    )
    notice["source_text"] = markdown[:15000]
    return notice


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
        messages = agent.start_messages(body.goal, body.context, body.due, lang, body.today)
    facts = {**body.facts, **body.answers}

    async def stream():
        try:
            async for event in agent.run(messages, lang, body.context, facts, body.docs_checked):
                yield _line(event)
        except sarvam.SarvamError as exc:
            message = "Pendy's Sarvam credits ran out." if exc.status == 402 else f"Sarvam: {exc.message}"
            yield _line({"type": "error", "message": message})
        except HTTPException as exc:
            yield _line({"type": "error", "message": str(exc.detail)})
        except Exception:  # noqa: BLE001 - surface any failure to the UI instead of a broken stream
            yield _line({"type": "error", "message": "Pendy hit a problem. Please try again."})

    return StreamingResponse(stream(), media_type="application/x-ndjson")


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
