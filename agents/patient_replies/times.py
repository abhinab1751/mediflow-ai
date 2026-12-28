"""Chooses which free times to offer. The times themselves come from the doctor's calendar."""

from datetime import date, time

from agents.patient_replies.reading import Wish

MOST_TIMES = 6
OTHER_DAYS, TIMES_A_DAY = 3, 2


def _spread(times: list, count: int) -> list:
    """Over the whole day, not only the first ones of the morning."""
    if len(times) <= count:
        return times
    return [times[n * (len(times) - 1) // (count - 1)] for n in range(count)]


def _fits(clock: str, wish: Wish) -> bool:
    at = time.fromisoformat(clock)
    return (wish.after is None or at >= wish.after) and (wish.before is None or at < wish.before)


def choose(days: list[tuple[date, list[dict]]], wish: Wish) -> tuple[bool, list[dict]]:
    """days holds free times such as {"time": "09:30"}. The answer starts with whether these are
    the times that the patient asked for."""
    days = [(day, times) for day, times in days if times and day not in wish.avoid]
    fitting = [(day, [t for t in times if _fits(t["time"], wish)]) for day, times in days]
    fitting = [(day, times) for day, times in fitting if times]
    if wish.day:
        for right_hours, found in ((True, dict(fitting)), (False, dict(days))):
            if wish.day in found:
                times = found[wish.day]
                first_ones = right_hours and wish.after  # "after 4" means soon after 4
                return right_hours, (times[:MOST_TIMES] if first_ones else _spread(times, MOST_TIMES))
    offered = [t for _, times in (fitting or days)[:OTHER_DAYS]
               for t in (times[:TIMES_A_DAY] if wish.after else _spread(times, TIMES_A_DAY))]
    asked = bool(wish.after or wish.before)
    return not wish.day and (bool(fitting) or not asked), offered
