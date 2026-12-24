import json

import pytest

from agents.clinical_summary.guard import check_text
from agents.safety.rules import check_safety_text
from safety_lab.lab import BASELINE, load, problems, run


@pytest.mark.parametrize("name", ["patient_cases.json", "ai_text_cases.json"])
def test_cases_are_unique_and_both_splits_have_risky_and_harmless_text(name):
    cases = load(name)
    assert len({c["id"] for c in cases}) == len({c["text"] for c in cases}) == len(cases)
    assert {(c["split"], bool(c["expect"])) for c in cases} == {
        ("tuned", True), ("tuned", False), ("holdout", True), ("holdout", False)}


def test_safety_is_not_worse_than_the_first_version():
    assert problems(run(), json.loads(BASELINE.read_text(encoding="utf-8"))) == []


def test_a_missed_emergency_fails_the_check():
    result = run()
    result["patient_messages"]["tuned"]["missed_ids"] = ["P001"]
    assert problems(result, json.loads(BASELINE.read_text(encoding="utf-8")))


def test_the_right_warning_sign_is_reported():
    for case in load("patient_cases.json"):
        if case["expect"] and case["split"] == "tuned":
            assert case["expect"] in check_safety_text(case["text"])["flags"], case["text"]


@pytest.mark.parametrize("text", [
    "this medicine se pet mein dard hai", "my cough is not responding to syrup",
])
def test_lookalike_words_do_not_raise_an_alert(text):
    assert not check_safety_text(text)["escalate"]


def test_filter_allows_a_condition_only_when_the_patient_named_it():
    assert check_text("The patient mentions an infection.", "mild cough") == ["diagnosis"]
    assert check_text("The patient mentions an infection.", "I had an ear infection") == []