"""Turns one hospital stay into short, numbered facts for the discharge papers. No AI is used here.

Like agents/patient_summary/facts.py, which has the same rules: the patient's name is taken out, and
words in CAPITALS must stay in every sentence about that fact.
"""

import re

from agents.patient_summary.facts import (
    NUMBER, PREGNANCY, PREGNANCY_WORDS, _day, _days, _line, _without_name)

# The end of a sentence, but not the point in "10.8" or after a short form such as "Dr."
SENTENCE_END = re.compile(r"(?<!\bDr\.)(?<=[.!?।])\s+|\n+")


def build_stay_facts(record: dict, patient_name: str = "") -> list[dict]:
    """record comes from discharge_service. Each sentence of a note is a fact of its own, so one
    wrong sentence of the AI never costs a whole note."""
    facts: list[dict] = []

    def typed(text: str) -> str:
        return _line(_without_name(text, patient_name))

    def add(kind: str, text: str, must: list[str] = (), important: bool = False) -> None:
        facts.append({"id": f"F{len(facts) + 1}", "kind": kind, "text": text,
                      "must": list(must), "important": important})

    first, *moves = record["beds"]
    add("stay", f"Came to the hospital on {_day(first['day'])}: {first['ward']}.", important=True)
    for bed in moves:
        add("stay", f"Moved on {_day(bed['day'])}: {bed['ward']}.")
    for form in record["forms"]:
        add("form", f"Health form of {_day(form['day'])}: {form['age_years']}-year-old, for "
                    f"{_days(form['duration_days'])}: \"{typed(form['main_concern'])}\".")
    if (status := record["pregnancy_status"]) in PREGNANCY:
        add("pregnancy", PREGNANCY[status], PREGNANCY_WORDS[status], True)
    for page in record["diagnoses"]:
        add("diagnosis", f"Diagnosis written by the doctor on {_day(page['day'])}: "
                         f"{typed(page['text'])}.", important=True)
    for note in record["notes"]:
        for sentence in filter(None, map(str.strip, SENTENCE_END.split(note["text"]))):
            add("note", f"Doctor's note of {_day(note['day'])}: {typed(sentence)}", important=True)
    for test in record["tests"]:
        if test["state"] != "read":
            continue  # what is still open has its own place on the papers
        names = ", ".join(test["names"])
        add("test", f"Test ordered on {_day(test['day'])}: {names}. Result was read by a doctor.")
        for value in test["flagged"]:
            number = NUMBER.search(value)
            add("value", f"Marked in the report of {names}: {_line(value)}",
                [number.group()] if number else [], True)
    for m in record["ended"]:
        add("medicine", f"Medicine prescribed on {_day(m['from_day'])} and now finished: "
                        f"{m['name']} {m['strength']}.")
    for page in record["cancelled"]:
        add("cancelled", f"A prescription from {_day(page['day'])} was CANCELLED. "
                         f"Reason: {typed(page['reason'])}", ["cancel"], True)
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
