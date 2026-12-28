"""Small key-value store behind reminders, finished agent runs and rate limits.

Uses Upstash Redis over HTTPS when its keys are set, so data survives restarts of a free host.
Otherwise a local SQLite file with the same four ideas: values, counters, and lists sorted by time.
"""

import json
import logging
import sqlite3
import threading
import time

import httpx

from . import config

log = logging.getLogger("pendy.store")


class SqliteStore:
    def __init__(self, path: str):
        self.db = sqlite3.connect(path, check_same_thread=False, isolation_level=None)
        self.lock = threading.Lock()
        self.db.executescript(
            "PRAGMA journal_mode=WAL;"
            "CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT, expires REAL);"
            "CREATE TABLE IF NOT EXISTS z (key TEXT, member TEXT, score REAL, PRIMARY KEY (key, member));"
        )

    def _run(self, sql: str, *args) -> list:
        with self.lock:
            return self.db.execute(sql, args).fetchall()

    async def get(self, key: str) -> str | None:
        rows = self._run("SELECT value FROM kv WHERE key=? AND (expires IS NULL OR expires>?)", key, time.time())
        return rows[0][0] if rows else None

    async def set(self, key: str, value: str, ttl: int | None = None) -> None:
        self._run("DELETE FROM kv WHERE expires<?", time.time())
        self._run("INSERT OR REPLACE INTO kv VALUES (?,?,?)", key, value, time.time() + ttl if ttl else None)

    async def delete(self, key: str) -> None:
        self._run("DELETE FROM kv WHERE key=?", key)
        self._run("DELETE FROM z WHERE key=?", key)

    async def incr(self, key: str, ttl: int) -> int:
        now = time.time()
        rows = self._run(
            "INSERT INTO kv VALUES (?1,'1',?2) ON CONFLICT(key) DO UPDATE SET "
            "value=CASE WHEN expires<?3 THEN '1' ELSE CAST(value AS INTEGER)+1 END, "
            "expires=CASE WHEN expires<?3 THEN ?2 ELSE expires END RETURNING value",
            key, now + ttl, now,
        )
        return int(rows[0][0])

    async def zadd(self, key: str, member: str, score: float) -> None:
        self._run("INSERT OR REPLACE INTO z VALUES (?,?,?)", key, member, score)

    async def zrem(self, key: str, member: str) -> bool:
        return bool(self._run("DELETE FROM z WHERE key=? AND member=? RETURNING 1", key, member))

    async def zdue(self, key: str, upto: float, limit: int = 50) -> list[str]:
        return [r[0] for r in self._run("SELECT member FROM z WHERE key=? AND score<=? ORDER BY score LIMIT ?", key, upto, limit)]


class UpstashStore:
    def __init__(self, url: str, token: str):
        self.client = httpx.AsyncClient(base_url=url, headers={"Authorization": f"Bearer {token}"}, timeout=10)

    async def _cmd(self, *args):
        r = await self.client.post("/", json=[str(a) for a in args])
        body = r.json()
        if r.status_code >= 400 or "error" in body:
            raise RuntimeError(f"store: {body.get('error', r.status_code)}")
        return body.get("result")

    async def get(self, key: str) -> str | None:
        return await self._cmd("GET", key)

    async def set(self, key: str, value: str, ttl: int | None = None) -> None:
        await self._cmd("SET", key, value, *(("EX", ttl) if ttl else ()))

    async def delete(self, key: str) -> None:
        await self._cmd("DEL", key)

    async def incr(self, key: str, ttl: int) -> int:
        n = int(await self._cmd("INCR", key))
        if n == 1:
            await self._cmd("EXPIRE", key, ttl)
        return n

    async def zadd(self, key: str, member: str, score: float) -> None:
        await self._cmd("ZADD", key, score, member)

    async def zrem(self, key: str, member: str) -> bool:
        return bool(await self._cmd("ZREM", key, member))

    async def zdue(self, key: str, upto: float, limit: int = 50) -> list[str]:
        return await self._cmd("ZRANGE", key, "-inf", upto, "BYSCORE", "LIMIT", 0, limit)


_local = SqliteStore(config.DB_PATH)
store = UpstashStore(config.UPSTASH_URL, config.UPSTASH_TOKEN) if config.UPSTASH_URL and config.UPSTASH_TOKEN else _local


async def count(key: str, ttl: int) -> int:
    """Counts one use. If the shared store is unreachable, limits still hold on this server."""
    try:
        return await store.incr(key, ttl)
    except Exception as exc:  # noqa: BLE001
        log.warning("shared counter failed, counting locally: %s", exc)
        return await _local.incr(key, ttl)


async def get_json(key: str):
    raw = await store.get(key)
    return json.loads(raw) if raw else None


async def set_json(key: str, value, ttl: int | None = None) -> None:
    await store.set(key, json.dumps(value, ensure_ascii=False), ttl)
