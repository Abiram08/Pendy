"""Finds the dates a notice really states, so a model's misread date never reaches the student."""

import re
from datetime import date

_MONTHS = {m: i + 1 for i, m in enumerate(["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"])}
_MON = r"(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?"
_PATTERNS = [
    # 5 January 2027, 5th Jan, 05 Jan 27
    (re.compile(rf"\b(\d{{1,2}})(?:st|nd|rd|th)?\s+{_MON},?\s*(\d{{4}}|\d{{2}}\b)?", re.I), "dmy"),
    # January 5, 2027
    (re.compile(rf"\b{_MON}\s+(\d{{1,2}})(?:st|nd|rd|th)?,?\s*(\d{{4}})?", re.I), "mdy"),
    # 2027-01-05
    (re.compile(r"\b(\d{4})-(\d{2})-(\d{2})\b"), "iso"),
    # 05/01/2027 or 05-01-2027: Indian notices put the day first
    (re.compile(r"\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b"), "num"),
]


def _year(y: str | None, month: int, day: int, today: date) -> int:
    if y:
        return int(y) + (2000 if len(y) == 2 else 0)
    # No year written: the next time that day comes round.
    return today.year + (1 if (month, day) < (today.month, today.day) else 0)


def dates_in(line: str, today: date) -> list[str]:
    found: list[tuple[int, str]] = []
    for pattern, kind in _PATTERNS:
        for m in pattern.finditer(line):
            try:
                if kind == "dmy":
                    d, mo = int(m.group(1)), _MONTHS[m.group(2).lower()[:3]]
                    found.append((m.start(), date(_year(m.group(3), mo, d, today), mo, d).isoformat()))
                elif kind == "mdy":
                    mo, d = _MONTHS[m.group(1).lower()[:3]], int(m.group(2))
                    found.append((m.start(), date(_year(m.group(3), mo, d, today), mo, d).isoformat()))
                elif kind == "iso":
                    found.append((m.start(), date(int(m.group(1)), int(m.group(2)), int(m.group(3))).isoformat()))
                else:
                    found.append((m.start(), date(int(m.group(3)), int(m.group(2)), int(m.group(1))).isoformat()))
            except ValueError:
                continue
    return [iso for _, iso in sorted(found)]


def _words(label: str) -> set[str]:
    return {w for w in re.findall(r"[a-z]+", label.lower()) if len(w) > 3}


def fix_key_dates(key_dates: list[dict], post: str, today: date) -> list[dict]:
    """Keeps each dated event only with a date the post states, taken from the line that names the event."""
    lines = [(_words(line), dates_in(line, today)) for line in post.splitlines()]
    stated = {d for _, ds in lines for d in ds}
    out = []
    for k in key_dates:
        label, given = str(k.get("label", "")).strip()[:80], str(k.get("date", ""))
        words = _words(label)
        # The line that names this event and has a date wins, even over a date that is stated elsewhere.
        best = max(((len(words & w), ds[0]) for w, ds in lines if ds and words & w), default=None)
        fixed = best[1] if best else (given if given in stated else "")
        if label and fixed and fixed >= today.isoformat():
            out.append({"label": label, "date": fixed})
    return out[:8]


_DEADLINE = re.compile(r"last date|deadline|apply by|apply before|closes|register by|registration", re.I)


def fix_due(due: str, post: str, today: date) -> str:
    """The application deadline, only as the post states it: its deadline line wins over the model's reading."""
    for line in post.splitlines():
        if _DEADLINE.search(line) and (found := dates_in(line, today)):
            return found[0]
    stated = {d for line in post.splitlines() for d in dates_in(line, today)}
    return due if due in stated else ""
