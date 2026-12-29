"""Protects the shared credit pool: per-visitor limits, a daily cap and a small result cache."""

import hashlib
import hmac
import json
import os
import time
from collections import OrderedDict
from urllib.parse import unquote

from fastapi import HTTPException, Request

from . import config
from .store import count

HOUR, DAY = 3600, 86400

# bucket -> [(requests, window seconds)], per visitor. Every window must have room.
LIMITS = {
    "ai": [(40, HOUR), (150, DAY)],
    "agent": [(12, HOUR), (30, DAY)],
    "voice": [(30, HOUR), (100, DAY)],
    "scan": [(6, HOUR), (15, DAY)],
    "remember": [(120, HOUR)],
    "email": [(3, HOUR), (5, DAY)],
}


def _visitor(request: Request) -> str:
    # Render sits behind Cloudflare, which sets this header itself. X-Forwarded-For can be forged by the caller.
    ip = request.headers.get("cf-connecting-ip") if os.getenv("RENDER") else None
    ip = ip or (request.client.host if request.client else "unknown")
    return hashlib.sha256(ip.encode()).hexdigest()[:20]


def _wait(seconds: float) -> str:
    minutes = max(1, round(seconds / 60))
    return f"{minutes} minute{'s' if minutes > 1 else ''}" if minutes < 60 else f"{round(minutes / 60)} hours"


def _invited(request: Request) -> bool:
    given = unquote(request.headers.get("x-pendy-invite", ""))
    return not config.INVITE_CODE or hmac.compare_digest(given.encode(), config.INVITE_CODE.encode())


def limit(bucket: str):
    async def dependency(request: Request):
        # The buttons on a notification work without the page, so they can't carry the code. They also spend nothing.
        if request.url.path != "/api/remember/act" and not _invited(request):
            raise HTTPException(403, "This Pendy is invite-only, to protect a small shared budget. Open it with the invite link.")
        who, now = _visitor(request), time.time()
        for allowed, window in LIMITS[bucket]:
            if await count(f"rl:{bucket}:{window}:{int(now // window)}:{who}", window) > allowed:
                left = window - now % window
                raise HTTPException(
                    429, f"Pendy shares a small AI budget, and you've hit your share for now. Try again in {_wait(left)}.",
                    headers={"Retry-After": str(int(left))},
                )

    return dependency


async def count_call():
    if await count(f"calls:{int((time.time() + config.IST_OFFSET) // DAY)}", DAY) > config.DAILY_CALL_CAP:
        raise HTTPException(503, "Pendy has used today's shared AI budget. Please come back tomorrow.")


class Cache:
    def __init__(self, size: int = 300):
        self.size = size
        self.items: OrderedDict[str, object] = OrderedDict()

    @staticmethod
    def key(*parts) -> str:
        raw = json.dumps(parts, sort_keys=True, default=str, ensure_ascii=False).encode()
        return hashlib.sha256(raw).hexdigest()

    def get(self, key: str):
        if key in self.items:
            self.items.move_to_end(key)
            return self.items[key]
        return None

    def put(self, key: str, value):
        self.items[key] = value
        self.items.move_to_end(key)
        while len(self.items) > self.size:
            self.items.popitem(last=False)


cache = Cache()


async def cached(key: str, make):
    hit = cache.get(key)
    if hit is not None:
        return hit
    value = await make()
    cache.put(key, value)
    return value
