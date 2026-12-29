"""The follow-up agent: when to offer a visit again, when a person should call, and which times.

It uses fixed rules and no AI model, so it can never change what the doctor asked for.
"""

from dataclasses import dataclass
from datetime import date, timedelta

# Times can be booked 14 days ahead, so a whole week from the due day on is known by then.
OFFER_BEFORE = timedelta(days=7)
CALL_BEFORE = timedelta(days=3)  # early enough to still find a time near the day
ENDS_AFTER = timedelta(days=30)  # later than this, the doctor's old wish says little
MOST_TIMES = 3


@dataclass(frozen=True)
class Plan:
    due_day: date  # the day the doctor asked for
    offer_day: date  # from here the patient sees times to choose from
    call_day: date  # from here reception should call
    last_day: date


def plan(asked_day: date, days: int, has_account: bool) -> Plan:
    """Someone with an account gets at least one day to answer. Nobody else sees the offer, so
    reception calls as soon as times can be booked."""
    due = asked_day + timedelta(days=days)
    offer = max(asked_day, due - OFFER_BEFORE)
    call = max(offer + timedelta(days=1), due - CALL_BEFORE) if has_account else offer
    return Plan(due, offer, call, due + ENDS_AFTER)


def _minutes(clock: str) -> int:
    hour, minute = clock.split(":")
    return int(hour) * 60 + int(minute)


def choose_times(free_days: list[tuple[date, list[dict]]], due_day: date, usual_time: str,
                 busy_days: frozenset[date] | set[date] = frozenset()) -> list[dict]:
    """One time on each of the first days from the due day on, near the time of the last visit.

    Never earlier than the doctor asked, and never on a day with another appointment.
    """
    usual = _minutes(usual_time)
    return [min(times, key=lambda t: abs(_minutes(t["time"]) - usual))
            for day, times in free_days
            if day >= due_day and times and day not in busy_days][:MOST_TIMES]
