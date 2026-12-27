"""Thin async wrappers over the Sarvam APIs Pendy uses. Shapes follow docs.sarvam.ai."""

import asyncio
import io
import json
import logging
import re
import zipfile

import httpx

from . import config
from .guard import count_call

log = logging.getLogger("pendy.sarvam")

RETRYABLE = {429, 502, 503}

_client: httpx.AsyncClient | None = None


class SarvamError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status
        self.message = message


def client() -> httpx.AsyncClient:
    global _client
    if _client is None:
        _client = httpx.AsyncClient(base_url=config.BASE_URL, timeout=120)
    return _client


def _error_text(r: httpx.Response) -> str:
    try:
        body = r.json()
    except ValueError:
        return r.text[:300]
    err = body.get("error", body) if isinstance(body, dict) else body
    if isinstance(err, dict):
        return str(err.get("message") or err.get("detail") or err)[:300]
    return str(err)[:300]


async def _request(method: str, url: str, **kwargs) -> httpx.Response:
    if not config.SARVAM_API_KEY:
        raise SarvamError(503, "The server has no SARVAM_API_KEY yet.")
    count_call()
    headers = {"api-subscription-key": config.SARVAM_API_KEY}
    for attempt in range(3):
        r = await client().request(method, url, headers=headers, **kwargs)
        if r.status_code in RETRYABLE and attempt < 2:
            await asyncio.sleep(1.5 * (attempt + 1))
            continue
        if r.status_code >= 400:
            raise SarvamError(r.status_code, _error_text(r))
        return r
    raise SarvamError(503, "Sarvam is busy, try again.")


def _parse_json(text: str) -> dict:
    text = text.strip()
    try:
        return json.loads(text)
    except ValueError:
        match = re.search(r"\{.*\}", text, re.S)
        if not match:
            raise SarvamError(502, "The model did not return JSON.")
        return json.loads(match.group(0))


# ---------- Token Factory: chat completions (Sarvam 105B and the checker model) ----------

async def chat(
    messages: list[dict],
    *,
    model: str | None = None,
    schema: dict | None = None,
    reasoning: str | None = "low",
    max_tokens: int = 4096,
    temperature: float = 0.4,
):
    body: dict = {
        "model": model or config.CHAT_MODEL,
        "messages": messages,
        "max_tokens": max_tokens,
        "temperature": temperature,
    }
    if reasoning:
        body["reasoning_effort"] = reasoning
    if schema:
        body["response_format"] = {
            "type": "json_schema",
            "json_schema": {"name": "result", "schema": schema, "strict": True},
        }
    # Structured answers occasionally come back cut off; one retry fixes that without bothering the person.
    for attempt in range(2 if schema else 1):
        r = await _request("POST", "/v2/chat/completions", json=body)
        choice = r.json()["choices"][0]
        content = choice["message"].get("content") or ""
        try:
            if not content:
                raise SarvamError(502, "The model returned an empty answer.")
            if not schema:
                return content.strip()
            if re.search(r':\s*"(\.\.\.|…)"', content):  # placeholder answers ("...") are not answers
                raise SarvamError(502, "The model returned placeholders.")
            return _parse_json(content)
        except (ValueError, SarvamError):
            log.warning("chat answer unusable (finish_reason=%s, %d chars)", choice.get("finish_reason"), len(content))
            if attempt or not schema:
                raise SarvamError(502, "The model's answer came back incomplete. Please try again.") from None


async def chat_tools(messages: list[dict], tools: list[dict], *, max_tokens: int = 4000) -> dict:
    """One agent turn with tool calling. Returns the assistant message (content and/or tool_calls)."""
    r = await _request(
        "POST",
        "/v2/chat/completions",
        json={
            "model": config.CHAT_MODEL,
            "messages": messages,
            "tools": tools,
            "tool_choice": "auto",
            "parallel_tool_calls": False,
            "reasoning_effort": "low",
            "max_tokens": max_tokens,
            "temperature": 0.3,
        },
    )
    return r.json()["choices"][0]["message"]


# ---------- Decisions API (Sarvam Prism) ----------

async def decide(state, questions: dict) -> dict:
    r = await _request(
        "POST",
        "/v2/systemone",
        json={"model": config.DECISION_MODEL, "state": state, "questions": questions},
    )
    return r.json().get("answers", {})


# ---------- Speech ----------

async def speech_to_text(audio: bytes, filename: str, mime: str, lang: str) -> dict:
    r = await _request(
        "POST",
        "/speech-to-text",
        files={"file": (filename, audio, mime)},
        data={"model": config.STT_MODEL, "mode": "transcribe", "language_code": lang or "unknown"},
    )
    body = r.json()
    return {"transcript": body.get("transcript", ""), "language_code": body.get("language_code")}


async def dictate(audio: bytes, filename: str, mime: str, lang: str) -> dict:
    r = await _request(
        "POST",
        "/v2/dictate",
        files={"file": (filename, audio, mime)},
        data={
            "language_code": config.odia_alt(lang) if lang else "auto",
            "mode": "transcribe",
            "style": json.dumps({"preset": "clean"}),
        },
    )
    body = r.json()
    return {"text": body.get("text") or body.get("transcript", ""), "transcript": body.get("transcript", "")}


async def text_to_speech(text: str, lang: str) -> str:
    """Returns base64 MP3."""
    r = await _request(
        "POST",
        "/text-to-speech",
        json={
            "text": text[:2500],
            "language_code": lang,
            "model": config.TTS_MODEL,
            "speech_sample_rate": 24000,
            "output_audio_codec": "mp3",
        },
    )
    return r.json()["audios"][0]


# ---------- Text ----------

async def detect_language(text: str) -> str | None:
    r = await _request("POST", "/text-lid", json={"input": text[:1000]})
    return r.json().get("language_code")


def _chunks(text: str, limit: int = 1800) -> list[str]:
    parts, current = [], ""
    for para in text.split("\n"):
        if len(current) + len(para) + 1 > limit and current:
            parts.append(current)
            current = ""
        while len(para) > limit:
            parts.append(para[:limit])
            para = para[limit:]
        current = f"{current}\n{para}" if current else para
    if current:
        parts.append(current)
    return parts


async def translate(text: str, target: str, source: str | None = None) -> dict:
    if not source:
        source = await detect_language(text) or "en-IN"
    if source == target:
        return {"text": text, "source": source}
    out = []
    for chunk in _chunks(text):
        if not chunk.strip():
            out.append(chunk)
            continue
        r = await _request(
            "POST",
            "/translate",
            json={
                "input": chunk,
                "source_language_code": source,
                "target_language_code": target,
                "model": config.TRANSLATE_MODEL,
            },
        )
        out.append(r.json().get("translated_text", ""))
    return {"text": "\n".join(out), "source": source}


# ---------- Document AI ----------

async def parse_document(data: bytes, filename: str, mime: str) -> str:
    """Parse a notice into Markdown: submit job, poll, download the result ZIP."""
    r = await _request(
        "POST",
        "/doc-ai/v1/job/parse",
        files={"file": (filename, data, mime)},
        data={"output_format": "md"},
    )
    job_id = r.json()["job_id"]
    status = "pending"
    for _ in range(60):
        await asyncio.sleep(2)
        s = await _request("GET", f"/doc-ai/v1/job/{job_id}/status")
        status = s.json().get("status", "")
        if status in {"completed", "partially_completed", "failed", "rejected"}:
            break
    if status not in {"completed", "partially_completed"}:
        raise SarvamError(502, f"Document AI could not read the file (status: {status or 'timeout'}).")
    d = await _request("GET", f"/doc-ai/v1/job/{job_id}/download-url")
    # Presigned URL: fetch without the API key.
    async with httpx.AsyncClient(timeout=60) as plain:
        z = await plain.get(d.json()["url"])
        z.raise_for_status()
    try:
        with zipfile.ZipFile(io.BytesIO(z.content)) as archive:
            pages = [archive.read(n).decode("utf-8", "ignore") for n in sorted(archive.namelist()) if n.endswith(".md")]
        return "\n\n".join(pages).strip()
    except zipfile.BadZipFile:
        return z.text.strip()


# ---------- Content Studio: dubbing ----------

async def dub_start(video: bytes, mime: str, target: str) -> str:
    r = await _request(
        "POST",
        "/dubbing/jobs",
        json={
            "src_lang": "auto",
            "target_langs": [config.odia_alt(target)],
            "export_options": ["video"],
            "voice_cloning": True,
            "num_speakers": 1,
            "register": "modern-colloquial",
            "job_name": "pendy-tutorial",
        },
    )
    data = r.json()["data"]
    async with httpx.AsyncClient(timeout=300) as plain:
        up = await plain.put(
            data["upload_url"],
            content=video,
            headers={"Content-Type": mime, "x-ms-blob-type": "BlockBlob"},
        )
        if up.status_code >= 400:
            raise SarvamError(up.status_code, "Upload to the dubbing service failed.")
    await _request("POST", f"/dubbing/jobs/{data['job_id']}/start")
    return data["job_id"]


async def dub_status(job_id: str) -> dict:
    live = (await _request("GET", f"/dubbing/jobs/{job_id}/live-status")).json()
    live = live.get("data", live)
    result = {
        "status": live.get("status"),
        "step": live.get("current_step_label") or live.get("current_step"),
        "progress": live.get("progress"),
        "error": live.get("error_message"),
        "download_url": None,
    }
    if result["status"] in {"completed", "partial_failure"}:
        ex = (await _request("GET", f"/dubbing/jobs/{job_id}/export-status")).json()
        ex = ex.get("data", ex)
        for item in ex.get("exports", []):
            if item.get("download_url"):
                result["download_url"] = item["download_url"]
                break
    return result
