from datetime import timedelta

from fastapi.testclient import TestClient
from sqlalchemy import select

from backend.app.main import app
from backend.app.models import AuditEvent, IntakeRecord
from backend.tests.test_ai_safety import FOUND, MISSED, safety_ai
from backend.tests.test_summary_agent import GOOD
from backend.tests.test_workflow import Sequence, ai, doctor, submit

client = TestClient(app)
WORDS = "severe headache since morning"
REPORT = {"document_type": "lab_report", "title": "Blood panel",
          "raw_text": "Hemoglobin: 10.2 g/dL (Low)\nParacetamol 500 mg twice daily"}


def brief(intake_id):
    return client.get(f"/review/today/{intake_id}/brief", headers=doctor())


def age_intakes(db):
    """Test times are whole seconds, so make everything sent so far one hour older."""
    with db.begin() as session:
        for intake in session.scalars(select(IntakeRecord)):
            intake.submitted_at -= timedelta(hours=1)


def send_report(headers, confirm=True, **changes):
    report = client.post("/reports/analyze", json=REPORT | changes, headers=headers).json()
    if confirm:
        client.post(f"/reports/{report['report_id']}/confirm",
                    json={"patient_note": "From last week"}, headers=headers)


def test_the_brief_has_the_exact_words_and_no_ai_text():
    ai(Sequence(GOOD))
    _, intake_id = submit()
    body = brief(intake_id).json()
    assert body["note"]["patient_words"] == "mild sore throat" and body["token"] == 1
    assert body["patient"] == "patient_a" and body["status"] == "waiting"
    assert body["draft_id"] and body["draft_status"] == "pending_review"
    assert GOOD["summary"] not in str(body)


def test_warning_signs_say_who_found_them():
    _, intake_id = submit(main_concern=WORDS, pregnancy_status="pregnant")
    body = brief(intake_id).json()
    assert body["urgent"] and body["note"]["signs"] == [
        {"sign": "severe_headache_or_vision", "found_by": "rules"}]
    safety_ai(FOUND)
    _, intake_id = submit("patient_b", main_concern=MISSED)
    assert brief(intake_id).json()["note"]["signs"] == [
        {"sign": "breathing_difficulty", "found_by": "ai"}]


def test_a_check_that_did_not_run_is_shown():
    _, intake_id = submit()
    assert brief(intake_id).json()["ai_check"] == "unavailable"


def test_answered_questions_are_not_asked_again():
    headers, intake_id = submit(main_concern=WORDS, pregnancy_status="pregnant")
    before = brief(intake_id).json()["questions"]
    assert "How many weeks pregnant are you?" in before
    assert "When exactly did it start?" in before
    client.patch(f"/intakes/{intake_id}/handover", json={"weeks_pregnant": 34, "started": "9 AM"},
                 headers=headers)
    body = brief(intake_id).json()
    assert body["note"]["weeks_pregnant"] == 34 and body["note"]["started"] == "9 AM"
    assert "How many weeks pregnant are you?" not in body["questions"]
    assert "When exactly did it start?" not in body["questions"]


def test_only_reports_the_patient_sent_are_included():
    headers, intake_id = submit()
    send_report(headers, confirm=False, title="Not sent yet")
    assert brief(intake_id).json()["reports"] == []
    send_report(headers)
    (report,) = brief(intake_id).json()["reports"]
    assert report["title"] == "Blood panel" and report["patient_note"] == "From last week"
    assert report["flagged_values"] == ["Hemoglobin: 10.2 g/dL (Low)"]
    assert report["medications"] == ["Paracetamol 500 mg twice daily"]


def test_past_visits_show_the_clinic_note_but_not_the_internal_comment(db):
    ai(Sequence(GOOD))
    _, first = submit(main_concern="itchy skin")
    draft_id = brief(first).json()["draft_id"]
    client.post(f"/review/drafts/{draft_id}/approve", headers=doctor(),
                json={"comment": "internal words", "patient_note": "Come back in a week"})
    age_intakes(db)
    _, second = submit()
    body = brief(second).json()
    (past,) = body["past_visits"]
    assert past["main_concern"] == "itchy skin"
    assert past["clinician_note"] == "Come back in a week"
    assert "internal words" not in str(body)
    assert brief(first).json()["past_visits"] == []  # later visits are not "past"


def test_long_histories_are_shortened_but_counted(db):
    for number in range(7):
        age_intakes(db)
        headers, intake_id = submit(main_concern=f"concern {number}")
        send_report(headers, title=f"Report {number}")
    body = brief(intake_id).json()
    assert len(body["past_visits"]) == 5 and body["past_visits_total"] == 6
    assert len(body["reports"]) == 5 and body["reports_total"] == 7


def test_another_patients_facts_never_appear():
    other, _ = submit("patient_b", main_concern="someone else")
    send_report(other)
    _, intake_id = submit("patient_a")
    body = brief(intake_id).json()
    assert body["reports"] == [] and body["past_visits"] == []


def test_who_can_open_a_brief():
    headers, intake_id = submit()
    url = f"/review/today/{intake_id}/brief"
    assert client.get(url, headers=headers).status_code == 403
    assert client.get(url).status_code == 401
    assert brief("00000000-0000-0000-0000-000000000000").status_code == 404
    client.post("/consent", json={"granted": False}, headers=headers)
    assert brief(intake_id).status_code == 409


def test_opening_a_brief_is_logged(db):
    _, intake_id = submit()
    brief(intake_id)
    with db() as session:
        events = session.scalars(select(AuditEvent).where(AuditEvent.action == "visit.brief"))
        assert [event.resource_id for event in events] == [intake_id]


def test_the_patient_page_knows_about_the_arrival():
    headers, intake_id = submit(main_concern="chest pain")
    (note,) = client.get("/review/handovers", headers=doctor()).json()
    client.post(f"/review/handovers/{note['handover_id']}/arrived", headers=doctor())
    assert client.get(f"/intakes/{intake_id}", headers=headers).json()["visit"]["arrived"]
