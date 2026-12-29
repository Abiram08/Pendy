"""Agent runs that outlive the page. A run keeps going when the tab closes; the page can come back and catch up."""

import asyncio
import logging
import uuid
from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import dataclass, field

from .store import get_json, set_json

log = logging.getLogger("pendy.runs")

KEEP_SECONDS = 2 * 86400


@dataclass
class Run:
    id: str
    events: list[dict] = field(default_factory=list)
    finished: bool = False
    watchers: int = 0
    watched: bool = False  # someone had the page open when it ended
    changed: asyncio.Condition = field(default_factory=asyncio.Condition)


_live: dict[str, Run] = {}
_jobs: set[asyncio.Task] = set()


def start(events: AsyncIterator[dict], on_end: Callable[[Run], Awaitable[None]]) -> Run:
    run = Run(id=uuid.uuid4().hex)
    _live[run.id] = run

    async def work():
        try:
            async for e in events:
                async with run.changed:
                    run.events.append(e)
                    run.changed.notify_all()
            await set_json(f"run:{run.id}", run.events, KEEP_SECONDS)
        finally:
            run.watched = run.watchers > 0
            async with run.changed:
                run.finished = True
                run.changed.notify_all()
            try:
                await on_end(run)
            except Exception:  # noqa: BLE001 - a failed notification must not lose the run
                log.exception("telling the person failed")
            await asyncio.sleep(60)
            _live.pop(run.id, None)

    job = asyncio.create_task(work())
    _jobs.add(job)
    job.add_done_callback(_jobs.discard)
    return run


async def follow(run_id: str, after: int = 0) -> AsyncIterator[dict] | None:
    """Every event from position `after`, then new ones as they happen. None when the run is unknown."""
    run = _live.get(run_id)
    if run is None:
        saved = await get_json(f"run:{run_id}")
        return None if saved is None else _replay(saved[after:])
    return _watch(run, after)


async def _replay(events: list[dict]) -> AsyncIterator[dict]:
    for e in events:
        yield e


async def _watch(run: Run, at: int) -> AsyncIterator[dict]:
    run.watchers += 1
    try:
        while True:
            async with run.changed:
                await run.changed.wait_for(lambda: run.finished or len(run.events) > at)
                fresh, over = run.events[at:], run.finished
            for e in fresh:
                yield e
            at += len(fresh)
            if over and at >= len(run.events):
                return
    finally:
        run.watchers -= 1
