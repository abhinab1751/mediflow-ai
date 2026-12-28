"""What a patient's message is about, found with fixed words. No AI and no database here.

The words are in words.json. frontend/src/lib/replyWords.js does the same for demo mode.
"""

import json
import re
import unicodedata
from dataclasses import dataclass, field
from datetime import date, time, timedelta
from pathlib import Path

WORDS = json.loads(Path(__file__).with_name("words.json").read_text(encoding="utf-8"))
TOPICS = ("visit", "test")
DAYS_AHEAD = 14


@dataclass(frozen=True)
class Wish:
    """When the patient wants to come. Everything is optional."""

    day: date | None = None
    avoid: frozenset[date] = frozenset()
    after: time | None = None
    before: time | None = None


@dataclass(frozen=True)
class Reading:
    topics: frozenset[str] = frozenset()
    health: bool = False
    wish: Wish = field(default_factory=Wish)


def _compile(pattern: str) -> re.Pattern:
    return re.compile(unicodedata.normalize("NFC", pattern))


ABOUT = {name: [_compile(p) for p in WORDS[name]] for name in (*TOPICS, "health")}
CLAUSES, WHOLE, UNTIL = (_compile(p) for p in (
    WORDS["clauses"], WORDS["not_free"]["whole"], WORDS["not_free"]["until"]))
# "day after tomorrow" must be found before "tomorrow".
DAYS = [(_compile(p), n) for p, n in reversed(WORDS["days"])]
WEEKDAYS = [_compile(p) for p in WORDS["weekdays"]]
DATE, CLOCK = _compile(WORDS["date"]), _compile(WORDS["clock"])
AFTER, BEFORE = ([_compile(p) for p in WORDS[name]] for name in ("after", "before"))
PARTS = [(_compile(p), *(at and time.fromisoformat(at) for at in limits))
         for p, *limits in WORDS["parts"]]


def normalize(text: str) -> str:
    text = unicodedata.normalize("NFC", text.lower().replace("\u2019", "'"))
    return re.sub(r"[^\S\n]+", " ", text)


def _days_in(text: str, today: date) -> list[date]:
    found = []
    for pattern, days in DAYS:
        if pattern.search(text):
            found.append(today + timedelta(days=days))
            text = pattern.sub(" ", text)
    for weekday, pattern in enumerate(WEEKDAYS):
        if pattern.search(text):
            found.append(today + timedelta(days=(weekday - today.weekday() - 1) % 7 + 1))
    coming = [today + timedelta(days=n) for n in range(DAYS_AHEAD)]
    for match in DATE.finditer(text):
        found += [day for day in coming if day.day == int(match[1])]
    return found


def _hours(text: str) -> tuple[time | None, time | None]:
    part = next(((start, end) for pattern, start, end in PARTS if pattern.search(text)),
                (None, None))
    after = before = None
    for match in CLOCK.finditer(text):
        hour, minute, sign = int(match[1]), int(match[2] or 0), (match[3] or "")[:1]
        if sign == "p" or sign != "a" and (
                hour < 7 or hour < 12 and part == (time(16), None)):
            hour = hour + 12 if hour < 12 else hour  # "5 baje" is never five in the morning
        elif sign == "a" and hour == 12:
            hour = 0
        if hour > 23:
            continue
        at = time(hour, minute)
        if BEFORE[0].search(text[:match.start()]) or BEFORE[1].search(text[match.end():]):
            before = at
        else:  # "after 4" and "at 4" both mean the first free times from 4
            after = at
    return (after, before) if after or before else part


def _wish(text: str, today: date) -> Wish:
    wanted, avoid = [], []
    for clause in CLAUSES.split(text):
        if WHOLE.search(clause):  # "I can't come tomorrow"
            avoid += _days_in(clause, today)
        elif match := UNTIL.search(clause):  # "kal nahi parso"
            avoid += _days_in(clause[:match.end()], today)
            wanted += _days_in(clause[match.end():], today)
        else:
            wanted += _days_in(clause, today)
    after, before = _hours(text)
    return Wish(wanted[0] if wanted else None, frozenset(avoid) - frozenset(wanted), after, before)


def read(text: str, today: date) -> Reading:
    text = normalize(text)
    found = {name for name, patterns in ABOUT.items() if any(p.search(text) for p in patterns)}
    return Reading(frozenset(found) & frozenset(TOPICS), "health" in found, _wish(text, today))
