"""Reaches the person when the page is closed: push notifications, and email when a mail key is set."""

import asyncio
import hashlib
import json
import logging
from base64 import urlsafe_b64encode
from urllib.parse import urlparse

import httpx
import requests
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from pywebpush import WebPushException, webpush

from . import config
from .store import get_json, set_json

log = logging.getLogger("pendy.notify")

P256_ORDER = 0xFFFFFFFF00000000FFFFFFFFFFFFFFFFBCE6FAADA7179E84F3B9CAC2FC632551
# Browsers only ever hand out addresses on these hosts. Anything else would let a visitor aim our server at a URL.
PUSH_HOSTS = ("fcm.googleapis.com", ".push.services.mozilla.com", ".push.apple.com", ".notify.windows.com")
MAX_DEVICES = 5


def _b64(raw: bytes) -> str:
    return urlsafe_b64encode(raw).rstrip(b"=").decode()


# The push identity is derived from the server secret, so it stays the same across restarts without a second key to set up.
_scalar = int.from_bytes(hashlib.sha256(b"pendy-push:" + config.SECRET.encode()).digest(), "big") % (P256_ORDER - 1) + 1
_key = ec.derive_private_key(_scalar, ec.SECP256R1())
_PRIVATE = _b64(_scalar.to_bytes(32, "big"))
PUBLIC_KEY = _b64(_key.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint))


def valid_subscription(sub: dict) -> bool:
    try:
        url = urlparse(sub["endpoint"])
        host = url.hostname or ""
        return url.scheme == "https" and any(host == h or (h[0] == "." and host.endswith(h)) for h in PUSH_HOSTS) and bool(
            sub["keys"]["p256dh"] and sub["keys"]["auth"]
        )
    except (KeyError, TypeError, ValueError):
        return False


def _push(sub: dict, message: dict) -> bool:
    """False when the browser has dropped this subscription for good."""
    try:
        webpush(
            sub,
            json.dumps(message, ensure_ascii=False),
            vapid_private_key=_PRIVATE,
            vapid_claims={"sub": config.APP_URL if config.APP_URL.startswith("https") else "mailto:pendy@example.com"},
            ttl=6 * 3600,
            headers={"Urgency": "high"},
            timeout=15,
        )
        return True
    except WebPushException as exc:
        gone = exc.response is not None and exc.response.status_code in (404, 410)
        log.warning("push failed (%s)", "gone" if gone else exc)
        return not gone
    except requests.RequestException as exc:
        log.warning("push service unreachable: %s", exc)
        return True


async def send_email(to: str, subject: str, text: str) -> None:
    async with httpx.AsyncClient(timeout=20) as client:
        r = await client.post(
            config.MAIL_URL,
            headers={"api-key": config.BREVO_API_KEY},
            json={"sender": {"name": "Pendy", "email": config.MAIL_FROM}, "to": [{"email": to}], "subject": subject, "textContent": text},
        )
        r.raise_for_status()


async def user(device: str) -> dict:
    return await get_json(f"user:{device}") or {"subs": [], "email": "", "lang": "en-IN"}


async def save_user(device: str, data: dict) -> None:
    await set_json(f"user:{device}", data, 90 * 86400)


async def add_subscription(device: str, sub: dict, lang: str) -> None:
    u = await user(device)
    u["subs"] = [s for s in u["subs"] if s["endpoint"] != sub["endpoint"]][-(MAX_DEVICES - 1):] + [sub]
    u["lang"] = lang
    await save_user(device, u)


async def deliver(device: str, *, title: str, body: str, task: str = "", kind: str = "nudge", email: bool = True) -> bool:
    """Sends one message to every channel this person switched on. True when at least one took it."""
    u = await user(device)
    message = {"title": title[:120], "body": body[:300], "task": task, "kind": kind, "device": device}
    results = await asyncio.gather(*(asyncio.to_thread(_push, s, message) for s in u["subs"]))
    alive = [s for s, ok in zip(u["subs"], results, strict=True) if ok]
    if len(alive) != len(u["subs"]):
        u["subs"] = alive
        await save_user(device, u)
    sent = bool(alive)
    if email and u.get("email") and config.MAIL_READY:
        try:
            link = f"\n\nOpen it: {config.APP_URL}/?task={task}" if config.APP_URL else ""
            await send_email(u["email"], title, f"{body}{link}\n\nYou asked Pendy for this reminder. Switch it off any time in Pendy, under Reminders.")
            sent = True
        except httpx.HTTPError as exc:
            log.warning("email failed: %s", exc)
    return sent
