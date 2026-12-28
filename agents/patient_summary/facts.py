"""Turns the patient's record into short, numbered facts for the AI. No AI is used here.

Names, phone numbers, addresses and the patient's own profile are left out on purpose. Words in
CAPITALS must stay in every sentence about that fact: checks.py makes sure of it.
"""

import re
from datetime import date

FREQUENCY = {
    "morning": ("once daily in the morning", []),
    "night": ("once daily at night", []),
    "twice": ("twice daily, in the morning and at night", []),
    "three": ("three times daily", []),
    "four": ("four times daily", []),
    "weekly": ("once a WEEK", ["week"]),
    "once": ("ONE time only", ["one"]),
    "needed": ("only when NEEDED", ["needed"]),
}
FOOD = {"any": "", "before": ", before food", "after": ", after food"}
PREGNANCY = {"pregnant": "The patient is PREGNANT.",
             "after_birth": "The patient GAVE BIRTH in the last 6 weeks."}
PREGNANCY_WORDS = {"pregnant": ["pregnant"], "after_birth": ["birth"]}
MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
NUMBER = re.compile(r"\d+(?:\.\d+)?")


def _day(text: str) -> str:
    day = date.fromisoformat(text)
    return f"{day.day} {MONTHS[day.month - 1]} {day.year}"


def _line(text: str, limit: int = 300) -> str:
    return re.sub(r"\s+", " ", text).strip()[:limit]


def _without_name(text: str, name: str) -> str:
    """Takes the patient's own name out of text that a person typed."""
    parts = [re.escape(part) for part in name.split() if len(part) > 2]
    if not parts:
        return text
    return re.sub(rf"(?<!\w)(?:{'|'.join(parts)})(?!\w)", "[name]", text, flags=re.IGNORECASE)


def _time(text: str) -> str:
    """ "10:15 AM", as on the pages."""
    hour, minute = map(int, text.split(":"))
    return f"{hour % 12 or 12}:{minute:02} {'AM' if hour < 12 else 'PM'}"


def _days(count: int) -> str:
    return f"{count} day" if count == 1 else f"{count} days"


def build_facts(record: dict, *, age_years: int, main_concern: str, duration_days: int,
                pregnancy_status: str | None, patient_name: str = "") -> list[dict]:
    """record comes from record_service.doctor_record.

    must: words that every sentence about the fact has to keep.
    important: the doctor is told when the summary leaves the fact out.
    """
    facts: list[dict] = []

    def typed(text: str) -> str:
        return _line(_without_name(text, patient_name))

    def add(kind: str, text: str, must: list[str] = (), important: bool = False) -> None:
        facts.append({"id": f"F{len(facts) + 1}", "kind": kind, "text": text,
                      "must": list(must), "important": important})

    add("form", f'Today\'s form: {age_years}-year-old, for {_days(duration_days)}: '
                f'"{typed(main_concern)}".')
    if pregnancy_status in PREGNANCY:
        add("pregnancy", PREGNANCY[pregnancy_status], PREGNANCY_WORDS[pregnancy_status], True)
    if last := record["last_visit"]:
        add("last_visit", f"Last visit on {_day(last['day'])} for: {typed(last['reason'])}")
    if diagnosis := record["diagnosis"]:
        add("diagnosis", f"Diagnosis written by the doctor on {_day(diagnosis['day'])}: "
                         f"{typed(diagnosis['text'])}", important=True)
    for m in record["medicines"]:
        when, must = FREQUENCY[m["frequency"]]
        length = "" if m["frequency"] == "once" else f", for {_days(m['days'])}"
        note = f" Note: {typed(m['note'])}" if m["note"] else ""
        add("medicine", f"Medicine prescribed on {_day(m['from_day'])}: {m['name']} "
                        f"{m['strength']}, {m['dose']} {when}{FOOD[m['food']]}{length}.{note}", must)
    for page in record["cancelled_prescriptions"]:
        add("cancelled", f"A prescription from {_day(page['day'])} was CANCELLED. "
                         f"Reason: {typed(page['reason'])}", ["cancel"], True)
    for test in record["tests"]:
        _add_test(add, test)
    if visit := record["next_visit"]:
        asked = visit["status"] == "requested"
        add("next_visit", f"{'Appointment REQUESTED for' if asked else 'Next appointment booked for'} "
                          f"{_day(visit['day'])} at {_time(visit['time'])}.",
            ["request"] if asked else [], True)
    if back := record["follow_up"]:
        add("follow_up", f"Asked to come back {_days(back['days'])} after "
                         f"{_day(back['from_day'])}.", important=True)
    if note := record["clinic_note"]:
        add("note", f"Clinic's note to the patient on {_day(note['day'])}: {typed(note['text'])}")
    return facts


def _add_test(add, test: dict) -> None:
    names = ", ".join(test["names"])
    start = f"Test ordered on {_day(test['ordered_day'])}: {names}."
    due = _day(test["due_day"])
    if test["status"] == "ordered":
        state = ("OVERDUE", "overdue") if test["late"] else ("PENDING", "pending")
        add("test", f"{start} Result {state[0]}, due {due}.", [state[1]], test["late"])
    elif test["status"] == "result_in":
        add("test", f"{start} Result still UNREAD.", ["unread"], True)
    else:
        add("test", f"{start} Result was read by a doctor.")
    for value in test["flagged_values"]:
        number = NUMBER.search(value)
        add("value", f"Marked in the report of {names}: {_line(value)}",
            [number.group()] if number else [], True)


def build_patient_facts(record: dict, patient_name: str = "") -> list[dict]:
    """What the patient has to do or know next, as plain sentences to the patient.

    record comes from record_service.patient_record. A diagnosis, a pregnancy and the values of
    a report are left out on purpose: the doctor explains those.
    """
    facts: list[dict] = []

    def add(kind: str, text: str, must: list[str] = ()) -> None:
        facts.append({"id": f"P{len(facts) + 1}", "kind": kind, "text": text, "must": list(must)})

    for page in record["cancelled_prescriptions"]:
        add("cancelled", f"Your prescription {page['number']} from {_day(page['day'])} was "
                         "CANCELLED. Do not use it.", ["cancel"])
    for m in record["medicines"]:
        when, must = FREQUENCY[m["frequency"]]
        length = "" if m["frequency"] == "once" else f", for {_days(m['days'])}"
        note = f" Note: {_line(_without_name(m['note'], patient_name))}" if m["note"] else ""
        add("medicine", f"Your medicine {m['name']} {m['strength']}: {m['dose']} {when}"
                        f"{FOOD[m['food']]}{length} from {_day(m['from_day'])}.{note}", must)
    for test in record["tests"]:
        names, due = ", ".join(test["names"]), _day(test["due_day"])
        if test["question"]:
            add("test", f"Your doctor has a QUESTION about the result of your test {names}. "
                        "Open Reports to read it.", ["question"])
        elif test["status"] == "result_in":
            add("test", f"You sent the result of your test {names}. "
                        "Your doctor has NOT read it yet.", ["not"])
        elif test["status"] == "result_seen":
            add("test", f"Your doctor has read the result of your test {names}.")
        elif test["late"]:
            add("test", f"Your test {names} is LATE. It was due by {due}. Please do it now, "
                        "or send the result if you have it.", ["late"])
        else:
            add("test", f"Please do your test {names} by {due}. Then send the result here.")
    if visit := record["next_visit"]:
        when = f"{_day(visit['day'])} at {_time(visit['time'])}"
        if visit["status"] == "requested":
            add("next_visit", f"You asked for an appointment on {when}. "
                              "The doctor has NOT accepted it yet.", ["not"])
        else:
            add("next_visit", f"Your next appointment is on {when}.")
    if back := record["follow_up"]:
        add("follow_up", f"Please come back {_days(back['days'])} after "
                         f"{_day(back['from_day'])}. You have no appointment yet.")
    return facts
