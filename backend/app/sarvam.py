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
    await count_call()
    headers = {"api-subscription-key": config.SARVAM_API_KEY}
    for attempt in range(3):
        try:
            r = await client().request(method, url, headers=headers, **kwargs)
        except httpx.TimeoutException as exc:
            if not isinstance(exc, httpx.ConnectTimeout):
                raise SarvamError(503, "took too long to answer. Please try again.") from None
        except httpx.TransportError:
            pass  # A dropped line, even halfway through an answer. These calls only compute something, so asking again is safe.
        else:
            if r.status_code not in RETRYABLE or attempt == 2:
                if r.status_code >= 400:
                    raise SarvamError(r.status_code, _error_text(r))
                return r
        if attempt < 2:
            await asyncio.sleep(1.5 * (attempt + 1))
    raise SarvamError(503, "can't be reached right now. Please try again.")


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
    if schema and reasoning:
        # Any other effort with a schema gives blank, padded or wrong fields (tested 29 Dec 2026), and never reasons anyway.
        reasoning = "none"
    if reasoning:
        body["reasoning_effort"] = reasoning
    if schema:
        body["response_format"] = {
            "type": "json_schema",
            "json_schema": {"name": "result", "schema": schema, "strict": True},
        }
    # Structured answers occasionally come back cut off; one retry fixes that without bothering the person.
    for attempt in range(2 if schema else 1):
        # The retry is a little freer: at the same low temperature the model tends to repeat the same bad answer.
        body["temperature"] = temperature + 0.3 * attempt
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
            answer = _parse_json(content)
            if not any(v or v is False or v == 0 for v in answer.values()):
                raise SarvamError(502, "The model filled nothing in.")
            return answer
        except (ValueError, SarvamError):
            log.warning("chat answer unusable (finish_reason=%s, %d chars)", choice.get("finish_reason"), len(content))
            if attempt or not schema:
                raise SarvamError(502, "The model's answer came back incomplete. Please try again.") from None


async def chat_tools(messages: list[dict], tools: list[dict], *, max_tokens: int = 8000) -> dict:
    """One agent turn with tool calling. Returns the assistant message (content and/or tool_calls) and its finish_reason."""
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
    choice = r.json()["choices"][0]
    return {**choice["message"], "finish_reason": choice.get("finish_reason")}


# ---------- Decisions API (Sarvam Prism) ----------

async def decide(state, questions: dict) -> dict:
    r = await _request(
        "POST",
        "/v2/systemone",
        json={"model": config.DECISION_MODEL, "state": state, "questions": questions},
    )
    return r.json().get("answers", {})


# ---------- Speech ----------

def _plain(mime: str) -> str:
    """Browsers send "audio/webm;codecs=opus"; Sarvam accepts only the bare type."""
    return mime.split(";")[0].strip()


async def speech_to_text(audio: bytes, filename: str, mime: str, lang: str) -> dict:
    r = await _request(
        "POST",
        "/speech-to-text",
        files={"file": (filename, audio, _plain(mime))},
        data={"model": config.STT_MODEL, "mode": "transcribe", "language_code": lang or "unknown"},
    )
    body = r.json()
    return {"transcript": body.get("transcript", ""), "language_code": body.get("language_code")}


async def dictate(audio: bytes, filename: str, mime: str, lang: str) -> dict:
    r = await _request(
        "POST",
        "/v2/dictate",
        files={"file": (filename, audio, _plain(mime))},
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
