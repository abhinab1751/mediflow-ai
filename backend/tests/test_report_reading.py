"""How the fixed rules read a report. All reports here are made up."""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from agents.report_summary.agent import extract_deterministic_summary
from backend.app.main import app
from backend.app.models import PatientReport
from backend.tests.test_brief import brief, send_report
from backend.tests.test_workflow import doctor, submit

client = TestClient(app)
RESULTS = [
    "Hemoglobin 10.8 g/dL 12.0–16.0 g/dL LOW",
    "Mean corpuscular volume (MCV) 78 fL 80–100 fL LOW",
    "25-OH Vitamin D 18 ng/mL 30–100 ng/mL LOW",
]
SENTENCE = ("The simulated results show a hemoglobin value below the displayed reference interval, "
            "a slightly low MCV, and a 25-OH Vitamin D value below the displayed reference interval.")
REPORT = "\n".join([
    "MEDIFLOW   SYNTHETIC TEST DOCUMENT Page 1",
    "MEDIFLOW DIAGNOSTIC LABORATORY",
    *RESULTS,
    "The simulated results show a hemoglobin value below the displayed reference interval, "
    "a slightly low MCV, and a",
    "25-OH Vitamin D value below the displayed reference interval. The white blood cell count, "
    "platelet count, and",
    "fasting glucose are within the displayed intervals.",
    "4. Sample Follow-up Note",
])


def read(text):
    return extract_deterministic_summary("lab_report", "Test", text)


def test_only_real_results_are_marked():
    summary = read(REPORT)
    assert summary.flagged_values == RESULTS
    assert summary.flagged_text == [SENTENCE]  # whole again, and kept apart
    assert summary.medications == []


@pytest.mark.parametrize("line", [
    "Hemoglobin: 10.2 g/dL (Low)", "HIV: Reactive", "Blood culture positive", "Abnormal ECG",
    "Potassium 6.9 mmol/L CRITICAL", "ALT 88 IU/L 7-56 HIGH*",
    "The potassium in this sample is 6.9 and is critical",
])
def test_abnormal_lines_stay_marked(line):
    assert read(line).flagged_values == [line]


def test_an_abnormal_sentence_is_never_dropped():
    text = "There is an abnormal shadow in the upper part of the left lung."
    summary = read(text)
    assert [*summary.flagged_values, *summary.flagged_text] == [text]


def test_a_result_after_an_unfinished_sentence_stays_marked():
    summary = read("The results of this test are shown in the table\nhemoglobin 9.1 g/dL low")
    assert summary.flagged_values == ["hemoglobin 9.1 g/dL low"]


def test_many_abnormal_results_are_all_kept():
    lines = [f"Test number {n} result {n}.5 LOW" for n in range(20)]
    assert read("\n".join(lines)).flagged_values == lines


@pytest.mark.parametrize("line, is_medicine", [
    ("Paracetamol 500 mg twice daily", True),
    ("Amoxicillin 125 mg/5 ml syrup", True),
    ("Gentamicin 40 mg/ml injection", True),
    ("Insulin 10 units at night", True),
    ("Hemoglobin 10.8 g/dL 12.0–16.0 g/dL", False),
    ("Fasting glucose 95 mg/dL 70-99", False),
    ("ALT level 40 IU/L", False),
    ("Ferritin index 12 mcg/mL 15-150", False),
])
def test_medicines_and_test_results_are_told_apart(line, is_medicine):
    assert bool(read(line).medications) is is_medicine


def test_a_report_saved_by_the_old_rules_is_shown_correctly(db):
    headers, intake_id = submit()
    send_report(headers, raw_text=REPORT)
    old = {"overview": "old", "flagged_values": ["MEDIFLOW DIAGNOSTIC LABORATORY"],
           "medications": [RESULTS[0]]}
    with db.begin() as session:
        session.scalars(select(PatientReport)).one().summary = old
    body = brief(intake_id).json()
    assert body["reports"][0]["flagged_values"] == RESULTS
    assert body["reports"][0]["medications"] == []
    assert "Which medicines are you taking?" in body["questions"]
    (listed,) = client.get("/review/reports", headers=doctor()).json()
    assert listed["summary"]["flagged_values"] == RESULTS
    with db() as session:
        assert session.scalars(select(PatientReport)).one().summary == old  # nothing rewritten


def test_a_saved_ai_summary_is_shown_as_saved(db):
    headers, intake_id = submit()
    send_report(headers, raw_text=REPORT)
    with db.begin() as session:
        report = session.scalars(select(PatientReport)).one()
        report.summary_source, report.summary = "llm", {"flagged_values": ["From the AI"]}
    assert brief(intake_id).json()["reports"][0]["flagged_values"] == ["From the AI"]
