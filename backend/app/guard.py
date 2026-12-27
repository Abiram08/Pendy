"""Protects the shared credit pool: per-visitor rate limits, a daily cap and a small result cache."""

import hashlib
import json
import time
from collections import OrderedDict, defaultdict, deque
from datetime import date

from fastapi import HTTPException, Request

from . import config

# bucket -> (requests, window seconds), per visitor IP
LIMITS = {
    "ai": (60, 3600),
    "agent": (25, 3600),
    "voice": (60, 3600),
    "scan": (6, 3600),
    "dub": (2, 86400),
}

_hits: dict[tuple[str, str], deque] = defaultdict(deque)
_day = {"date": date.today(), "calls": 0}


def _ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def limit(bucket: str):
    def dependency(request: Request):
        count, window = LIMITS[bucket]
        q = _hits[(bucket, _ip(request))]
        now = time.time()
        while q and q[0] < now - window:
            q.popleft()
        if len(q) >= count:
            raise HTTPException(429, "You're going fast. Take a short break and try again in a bit.")
        q.append(now)

    return dependency


def count_call():
    today = date.today()
    if _day["date"] != today:
        _day.update(date=today, calls=0)
    if _day["calls"] >= config.DAILY_CALL_CAP:
        raise HTTPException(503, "Pendy has used today's shared AI budget. Please come back tomorrow.")
    _day["calls"] += 1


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
