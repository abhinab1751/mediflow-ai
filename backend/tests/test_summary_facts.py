from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from agents.safety.rules import EMERGENCY_MESSAGE
from backend.app.main import app
from backend.app.models import AuditEvent, IntakeRecord, Prescription, TestOrder, Visit
from backend.app.services.appointment_links import clinic_day
from backend.tests import test_appointments as booking
from backend.tests import test_labs as labs
from backend.tests import test_prescriptions as rx
from backend.tests.test_summary_agent import GOOD
from backend.tests.test_workflow import Sequence, ai, doctor, submit
from backend.tests.tokens import auth

client = TestClient(app)
TODAY = clinic_day


def summary(headers):
    reply = client.get("/summary", headers=headers)
    assert reply.status_code == 200, reply.text
    return reply.json()


def record(intake_id):
    return client.get(f"/review/today/{intake_id}/brief", headers=doctor()).json()["record"]


def move_back(db, model, field, **time):
    """Makes everything of one kind older."""
    with db.begin() as session:
        for row in session.scalars(select(model)):
            setattr(row, field, getattr(row, field) - timedelta(**time))


def test_a_new_patient_has_an_empty_summary():
    body = summary(auth("patient_a"))
    assert body.pop("medicines") == body.pop("tests") == body.pop("cancelled_prescriptions") == []
    assert set(body.values()) == {None}


def test_medicines_are_copied_from_the_signed_page():
    headers, intake_id = rx.seen()
    rx.sign(intake_id, rx.body(diagnosis="Allergic rash"))
    (medicine,) = summary(headers)["medicines"]
    assert medicine == {"name": "Cetirizine", "strength": "10 mg", "dose": "1 tablet",
                        "frequency": "night", "food": "any", "days": 5, "note": "",
                        "from_day": TODAY().isoformat(), "doctor": "Dr A Sen"}
    assert record(intake_id)["medicines"] == [medicine]
    assert record(intake_id)["diagnosis"]["text"] == "Allergic rash"
    assert "Allergic rash" not in str(summary(headers))


def test_a_finished_medicine_is_left_out(db):
    headers, intake_id = rx.seen()
    rx.sign(intake_id, rx.body(rx.medicine("Cetirizine"), rx.medicine("Vitamin D", days=30)))
    move_back(db, Prescription, "signed_at", days=6)
    assert [m["name"] for m in summary(headers)["medicines"]] == ["Vitamin D"]


def test_a_cancelled_prescription_leaves_the_list_and_is_announced():
    headers, intake_id = rx.seen()
    page = rx.sign(intake_id, rx.body(diagnosis="Allergic rash", follow_up_days=7)).json()
    client.post(f"/review/prescriptions/{page['id']}/cancel", json={"reason": "Wrong dose"},
                headers=doctor())
    for body in (summary(headers), record(intake_id)):
        assert body["medicines"] == [] and body["follow_up"] is None
        assert body["cancelled_prescriptions"] == [
            {"number": page["number"], "day": TODAY().isoformat(), "reason": "Wrong dose"}]
    assert record(intake_id)["diagnosis"] is None


def test_a_result_shows_its_values_to_the_doctor_only():
    headers, intake_id = rx.seen()
    order_id = labs.order(intake_id, labs.body("CBC")).json()["id"]
    (test,) = summary(headers)["tests"]
    assert test["status"] == "ordered" and test["names"] == ["CBC"] and not test["late"]
    report_id = labs.send_result(headers, order_id)
    (test,) = summary(headers)["tests"]
    assert test["status"] == "result_in" and "Hemoglobin" not in str(summary(headers))
    (seen,) = record(intake_id)["tests"]
    assert any("Hemoglobin" in value for value in seen["flagged_values"])
    client.post(f"/review/reports/{report_id}/decide", json={"status": "reviewed"},
                headers=doctor())
    labs.step(order_id, "complete")
    assert summary(headers)["tests"] == []
    assert record(intake_id)["tests"][0]["status"] == "complete"


def test_a_question_from_the_doctor_about_a_result_is_shown():
    headers, intake_id = rx.seen()
    order_id = labs.order(intake_id, labs.body("CBC")).json()["id"]
    report_id = labs.send_result(headers, order_id)
    assert not summary(headers)["tests"][0]["question"]
    client.post(f"/review/reports/{report_id}/decide", headers=doctor(),
                json={"status": "needs_clarification", "comment": "Which day was this?"})
    assert summary(headers)["tests"][0]["question"]
    labs.send_result(headers, order_id)
    assert not summary(headers)["tests"][0]["question"]


def test_an_old_complete_test_and_a_cancelled_one_are_left_out(db):
    headers, intake_id = rx.seen()
    done = labs.order(intake_id, labs.body("CBC")).json()["id"]
    gone = labs.order(intake_id, labs.body("Urine routine")).json()["id"]
    labs.step(done, "complete")
    labs.step(gone, "cancel", reason="Not needed")
    assert [t["names"] for t in record(intake_id)["tests"]] == [["CBC"]]
    move_back(db, TestOrder, "created_at", days=31)
    assert record(intake_id)["tests"] == [] and summary(headers)["tests"] == []


def test_a_late_test_is_marked(db):
    headers, intake_id = rx.seen()
    labs.order(intake_id, labs.body("CBC"))
    move_back(db, TestOrder, "due_day", days=5)
    assert summary(headers)["tests"][0]["late"] and record(intake_id)["tests"][0]["late"]


@pytest.mark.parametrize("auto, status", [(True, "booked"), (False, "requested")])
def test_the_next_visit(auto, status):
    booking.set_hours(auto_confirm=auto)
    headers = booking.patient()
    appointment = booking.book(headers).json()["appointment"]
    assert summary(headers)["next_visit"] == {
        "doctor": "Dr A Sen", "speciality": "General physician", "status": status,
        "day": (TODAY() + timedelta(days=1)).isoformat(), "time": "09:00"}
    client.post(f"/appointments/{appointment['id']}/cancel", headers=headers)
    assert summary(headers)["next_visit"] is None


def test_the_last_visit_is_never_the_form_that_is_open(db):
    headers, first = rx.seen()
    assert summary(headers)["last_visit"]["reason"] == "mild sore throat"
    assert record(first)["last_visit"] is None
    move_back(db, IntakeRecord, "submitted_at", days=2)
    move_back(db, Visit, "called_at", days=2)
    _, second = rx.seen(main_concern="itchy skin")
    assert summary(headers)["last_visit"]["reason"] == "itchy skin"
    assert record(second)["last_visit"] == {
        "day": (TODAY() - timedelta(days=2)).isoformat(), "doctor": "Dr A Sen",
        "reason": "mild sore throat"}


def test_come_back_is_shown_until_a_visit_is_booked_or_done(db):
    headers, intake_id = rx.seen()
    rx.sign(intake_id, rx.body(follow_up_days=7))
    move_back(db, Prescription, "signed_at", hours=1)
    move_back(db, Visit, "called_at", hours=2)
    assert summary(headers)["follow_up"] == {
        "days": 7, "from_day": rx.mine(headers)[0]["signed_day"], "doctor": "Dr A Sen"}
    booking.set_hours()
    appointment = booking.book(headers).json()["appointment"]
    assert summary(headers)["follow_up"] is None
    client.post(f"/appointments/{appointment['id']}/cancel", headers=headers)
    assert summary(headers)["follow_up"]
    move_back(db, IntakeRecord, "submitted_at", hours=2)
    rx.seen(main_concern="itchy skin")
    assert summary(headers)["follow_up"] is None


def test_an_old_come_back_is_not_shown(db):
    headers, intake_id = rx.seen()
    rx.sign(intake_id, rx.body(follow_up_days=7))
    move_back(db, Visit, "called_at", days=39)
    move_back(db, Prescription, "signed_at", days=38)
    assert summary(headers)["follow_up"] is None


def test_the_note_for_the_patient_without_the_internal_comment():
    ai(Sequence(GOOD))
    headers, intake_id = submit()
    draft = client.get("/review/queue", headers=doctor()).json()[0]["draft_id"]
    client.post(f"/review/drafts/{draft}/approve", headers=doctor(), json={
        "comment": "INTERNAL", "patient_note": "Drink warm water."})
    assert summary(headers)["clinic_note"] == {
        "text": "Drink warm water.", "day": TODAY().isoformat()}
    assert "INTERNAL" not in str(summary(headers))
    assert record(intake_id)["clinic_note"]["text"] == "Drink warm water."


@pytest.mark.parametrize("arrives", [True, False])
def test_urgent_advice_stays_until_a_doctor_or_the_hospital_has_the_patient(arrives):
    headers, intake_id = submit(main_concern="I have chest pain")
    assert summary(headers)["urgent_message"] == EMERGENCY_MESSAGE
    if arrives:
        note = client.get("/review/handovers", headers=doctor()).json()[0]["handover_id"]
        client.post(f"/review/handovers/{note}/arrived", headers=doctor())
    else:
        client.get("/review/today", headers=doctor())
        client.post(f"/review/today/{intake_id}/call", headers=doctor())
    assert summary(headers)["urgent_message"] is None


def test_an_old_urgent_form_stops_the_advice(db):
    headers, _ = submit(main_concern="I have chest pain")
    move_back(db, IntakeRecord, "submitted_at", hours=25)
    assert summary(headers)["urgent_message"] is None


def test_patients_see_only_their_own_and_doctors_use_the_brief():
    _, intake_id = rx.seen()
    rx.sign(intake_id, rx.body())
    assert summary(auth("patient_b"))["medicines"] == []
    assert client.get("/summary", headers=doctor()).status_code == 403
    assert client.get("/summary").status_code == 401


def test_after_consent_is_withdrawn_only_the_patient_can_read(db):
    headers, intake_id = rx.seen()
    rx.sign(intake_id, rx.body())
    client.post("/consent", json={"granted": False}, headers=headers)
    assert len(summary(headers)["medicines"]) == 1
    assert client.get(f"/review/today/{intake_id}/brief", headers=doctor()).status_code == 409
    with db() as session:
        assert "summary.mine" in [e.action for e in session.scalars(select(AuditEvent))]


def test_the_facts_use_no_ai():
    gateway = ai(Sequence(GOOD))
    headers, intake_id = rx.seen()
    rx.sign(intake_id, rx.body())
    before = gateway.calls
    summary(headers), record(intake_id)
    assert gateway.calls == before
