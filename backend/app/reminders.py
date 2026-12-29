"""Remembers tasks for people who switched reminders on, and nudges them at the right time."""

import asyncio
import json
import logging
import time

from . import brain, config, notify
from .store import get_json, set_json, store

log = logging.getLogger("pendy.reminders")

DUE = "due"
MAX_NUDGES = 2  # the reminder itself, then one more if nothing happened
KEEP = 60 * 86400


def _key(device: str, task: str) -> str:
    return f"rem:{device}:{task}"


def _waking(at: float) -> float:
    """Moves a time between 9 pm and 9 am (India) to 9 am. Nobody wants a 2 am nudge they didn't pick."""
    local = at + config.IST_OFFSET
    hour = local % 86400 / 3600
    if hour < 9:
        return at + (9 - hour) * 3600
    if hour >= 21:
        return at + (33 - hour) * 3600
    return at


async def remember(device: str, item: dict, lang: str) -> None:
    """Sets, moves or (with no time) cancels one reminder. Safe to repeat."""
    member, key = f"{device}|{item['id']}", _key(device, item["id"])
    if not item.get("at"):
        await store.zrem(DUE, member)
        await store.delete(key)
        return
    saved = {"title": item["title"], "step": item.get("step", ""), "state": item.get("state", "you"), "lang": lang, "nudges": 0}
    await set_json(key, saved, KEEP)
    await store.zadd(DUE, member, item["at"])


async def act(device: str, task: str, action: str) -> None:
    """A button on the notification. The page picks the change up from the inbox next time it opens."""
    member = f"{device}|{task}"
    saved = await get_json(_key(device, task))
    if saved is None:
        return
    if action == "hour":
        at = time.time() + 3600
        saved["nudges"] = 0
        await set_json(_key(device, task), saved, KEEP)
        await store.zadd(DUE, member, at)
        change = {"id": task, "at": at}
    else:
        await store.zrem(DUE, member)
        await store.delete(_key(device, task))
        change = {"id": task, "done": True}
    await store.zadd(f"inbox:{device}", json.dumps(change), time.time())


async def inbox(device: str) -> list[dict]:
    key = f"inbox:{device}"
    out = []
    for raw in await store.zdue(key, time.time()):
        if await store.zrem(key, raw):
            out.append(json.loads(raw))
    return out


async def _words(saved: dict) -> str:
    step = {
        "ready": "Pendy already prepared everything. They only have to open Pendy and press send.",
        "pendy": "They only have to open Pendy and tick it, and Pendy does the work.",
    }.get(saved["state"], saved["step"])
    try:
        return await brain.reminder_line(saved["title"], step, "", saved["lang"])
    except Exception as exc:  # noqa: BLE001 - a plain nudge beats no nudge
        log.warning("plain nudge: %s", exc)
        return {"ready": "It's ready. Open Pendy and press send.", "pendy": "Tick it and Pendy does it for you."}.get(
            saved["state"], saved["step"] or "Just start with one small step."
        )


async def tick() -> int:
    """Sends every reminder that is due. Removing the entry first means two servers never send it twice."""
    now, sent = time.time(), 0
    for member in await store.zdue(DUE, now):
        if not await store.zrem(DUE, member):
            continue
        device, task = member.split("|", 1)
        saved = await get_json(_key(device, task))
        if saved is None:
            continue
        try:
            if await notify.deliver(device, title=saved["title"], body=await _words(saved), task=task):
                sent += 1
        except Exception:  # noqa: BLE001
            log.exception("reminder failed")
        # Writing and sending took a few seconds. If they ticked it off or moved it meanwhile, leave it alone.
        if await get_json(_key(device, task)) != saved:
            continue
        saved["nudges"] += 1
        if saved["nudges"] < MAX_NUDGES:
            await set_json(_key(device, task), saved, KEEP)
            await store.zadd(DUE, member, _waking(now + 3 * 3600))
    return sent


async def forever():
    while True:
        try:
            await tick()
        except Exception:  # noqa: BLE001
            log.exception("reminder loop")
        await asyncio.sleep(20)
