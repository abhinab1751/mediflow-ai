import json

from safety_lab.lab import load
from safety_lab.pregnancy import (
    BASELINE, CASES, LANGUAGES, SIGNS, pregnancy_run, pregnancy_section)


def test_messages_are_unique_and_labelled():
    cases = load(CASES)
    assert len({c["id"] for c in cases}) == len({c["text"] for c in cases}) == len(cases) == 60
    assert {c["language"] for c in cases} == set(LANGUAGES)
    assert {c["stage"] for c in cases} == {"pregnant", "after_birth", "neither"}
    assert {c["expect"] for c in cases} == {*SIGNS, None}


def test_no_message_is_an_emergency_outside_pregnancy():
    assert not [c["id"] for c in load(CASES) if c["expect"] and c["stage"] == "neither"]


def test_every_split_and_language_has_emergencies_and_harmless_messages():
    groups = {(c["split"], c["language"], bool(c["expect"])) for c in load(CASES)}
    assert len(groups) == 2 * len(LANGUAGES) * 2


def test_saved_first_score_counts_the_same_messages():
    before, now = json.loads(BASELINE.read_text(encoding="utf-8")), pregnancy_run()
    for split in ("tuned", "holdout"):
        assert before[split]["risky"] == now[split]["risky"]
        assert before[split]["harmless"] == now[split]["harmless"]


def test_report_shows_every_danger_sign():
    report = "\n".join(pregnancy_section())
    assert all(name in report for name in SIGNS.values())
