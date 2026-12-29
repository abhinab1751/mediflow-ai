"""Turns one hospital stay into short, numbered facts for the discharge papers. No AI is used here.

Like agents/patient_summary/facts.py, which has the same rules: the patient's name is taken out, and
words in CAPITALS must stay in every sentence about that fact.
"""

import re

from agents.patient_summary.facts import (
    NUMBER, PREGNANCY, PREGNANCY_WORDS, _day, _days, _line, _without_name)

# The end of a sentence, but not the point in "10.8" or after a short form such as "Dr."
SENTENCE_END = re.compile(r"(?<!\bDr\.)(?<=[.!?।])\s+|\n+")


def _sentence(text: str, capital: bool = True) -> str:
    """As the start and the end of a sentence. The words stay as they were typed."""
    text = text.strip()
    return (text[:1].upper() if capital else text[:1]) + text[1:] + ("" if text.endswith((".", "!", "?", "।")) else ".")


def build_stay_facts(record: dict, patient_name: str = "") -> list[dict]:
    """record comes from discharge_service. Each sentence of a note is a fact of its own, so one
    wrong sentence of the AI never costs a whole note.

    Every fact is already a sentence that a patient can read, because the draft uses these words
    whenever the AI does not find better ones.
    part: facts with the same part stand in one paragraph.
    lead, rest: the two halves of the text. A second fact with the same lead needs only the rest.
    keep, day: what a sentence of the AI about this fact must still say.
    """
    facts: list[dict] = []

    def typed(text: str) -> str:
        return _line(_without_name(text, patient_name))

    def add(kind: str, part: str, text: str, keep: str, day: str = "", must: list[str] = (),
            lead: str = "") -> None:
        facts.append({"id": f"F{len(facts) + 1}", "kind": kind, "part": part,
                      "text": f"{lead} {text}".strip(), "lead": lead, "rest": text,
                      "keep": keep, "day": day, "must": list(must)})

    first, *moves = record["beds"]
    day = _day(first["day"])
    add("stay", "start", f"The patient came to the hospital on {day} ({first['ward']}).",
        first["ward"], day)
    for form in record["forms"]:
        day, concern, days = _day(form["day"]), typed(form["main_concern"]), _days(form["duration_days"])
        lasted = "" if days in concern.lower() else f" This was going on for {days}."
        add("form", "start", f"On the health form of {day} the patient, {form['age_years']} years "
                             f"old, wrote: \"{_sentence(concern, False)}\"{lasted}",
            f"{form['age_years']} {concern} {days}", day)
    if (status := record["pregnancy_status"]) in PREGNANCY:
        add("pregnancy", "start", PREGNANCY[status], "", must=PREGNANCY_WORDS[status])
    for page in record["diagnoses"]:
        day, diagnosis = _day(page["day"]), typed(page["text"])
        add("diagnosis", "start", _sentence(f"The doctor's diagnosis on {day} was: {diagnosis}"),
            diagnosis, day)
    for bed in moves:
        day = _day(bed["day"])
        add("stay", "moves", f"The patient moved to another bed on {day} ({bed['ward']}).",
            bed["ward"], day)
    for note in record["notes"]:
        day = _day(note["day"])
        for sentence in filter(None, map(str.strip, SENTENCE_END.split(note["text"]))):
            add("note", f"note {day}", _sentence(typed(sentence)), typed(sentence), day,
                lead=f"The doctor wrote on {day}:")
    for test in record["tests"]:
        if test["state"] != "read":
            continue  # what is still open has its own place on the papers
        names, day = ", ".join(test["names"]), _day(test["day"])
        add("test", "tests", f"A test was ordered on {day} ({names}), and a doctor has read the "
                             "result.", names, day)
        for value in test["flagged"]:
            number = NUMBER.search(value)
            add("value", "tests", _sentence(_line(value)), _line(value),
                must=[number.group()] if number else [], lead=f"Marked in the report of {names}:")
    for m in record["ended"]:
        day, name = _day(m["from_day"]), f"{m['name']} {m['strength']}"
        add("medicine", "medicines", f"The medicine {name}, prescribed on {day}, is finished.",
            name, day)
    for page in record["cancelled"]:
        day, reason = _day(page["day"]), typed(page["reason"])
        add("cancelled", "medicines", _sentence(f"A prescription from {day} was CANCELLED. "
                                                f"Reason: {reason}"), reason, day, ["cancel"])
    return facts


def to_check(record: dict) -> list[str]:
    """What a doctor could easily miss before the patient goes home. Fixed rules, no AI."""
    found = []
    names = {state: [", ".join(test["names"]) for test in record["tests"] if test["state"] == state]
             for state in ("unread", "open", "question")}
    if names["unread"]:
        found.append(f"Nobody has read this result yet: {'; '.join(names['unread'])}.")
    if names["question"]:
        found.append("A doctor asked the patient about this result, and there is no newer one: "
                     f"{'; '.join(names['question'])}.")
    if names["open"]:
        found.append(f"There is no result yet: {'; '.join(names['open'])}.")
    if not record["notes"]:
        found.append("There is no note about this stay. Write what was done, so that the papers "
                     "can say it.")
    if not record["medicines"]:
        found.append("No signed prescription is still running, so the papers list no medicine to "
                     "take at home.")
    if record["own_medicines"]:
        found.append("The patient also takes their own medicines: "
                     f"{', '.join(record['own_medicines'])}. Say in the advice if they should go on.")
    if not record["next_visit"] and not record["follow_up"]:
        found.append("No next visit is planned. Write \"Come back after\" on a prescription, or ask "
                     "reception to book one.")
    return found
