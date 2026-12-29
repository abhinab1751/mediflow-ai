"""The page with everything that waits too long, and who should act."""

import uuid
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from backend.app.main import app
from backend.app.models import (
    Appointment, DraftSummary, IntakeRecord, PatientConcern, PatientReport, Prescription,
    TestOrder)
from backend.app.services.appointment_links import clinic_day
from backend.tests.test_appointments import book, mark, move_to, patient, set_hours
from backend.tests.test_follow_ups import asked
from backend.tests.test_labs import body as order_body, order, send_result
from backend.tests.test_prescriptions import seen
from backend.tests.test_reception import DESK, add, book as book_at_desk
from backend.tests.test_workflow import doctor, submit
from backend.tests.tokens import auth

client = TestClient(app)


def board(headers=DESK):
    reply = client.get("/stuck", headers=headers)
    assert reply.status_code == 200, reply.text
    return reply.json()


def kinds(headers=DESK):
    return [(row["kind"], row["owner"], row["mine"]) for row in board(headers)]


def change(db, model, **values):
    with db.begin() as session:
        for row in session.scalars(select(model)):
            for name, value in values.items():
                setattr(row, name, value)


def ago(**time):
    return datetime.now(timezone.utc) - timedelta(**time)


def test_only_doctors_and_reception():
    assert client.get("/stuck").status_code == 401
    for role in ("patient", "admin"):
        assert client.get("/stuck", headers=auth("sam", (role,))).status_code == 403
    assert board() == board(doctor()) == []


def test_a_booking_that_no_doctor_answers(db):
    set_hours(auto_confirm=False)
    book(patient(), day=5)
    assert board() == []  # just asked
    change(db, Appointment, created_at=ago(hours=30))
    assert kinds() == [("request", "doctor", False)]
    assert kinds(doctor()) == [("request", "doctor", True)]
    assert kinds(doctor("doc_b")) == [("request", "doctor", False)]
    (row,) = board()
    assert (row["doctor"], row["patient"]) == ("Dr A Sen", "patient_a")
    assert row["day"] == (clinic_day() + timedelta(days=5)).isoformat()


def test_a_visit_that_nobody_marked_as_done(db):
    set_hours()
    appointment_id = book(patient()).json()["appointment"]["id"]
    move_to(db, ago(days=2))
    assert kinds(doctor()) == [("open_visit", "doctor", True)]
    assert mark(appointment_id, "done").status_code == 200
    assert board(doctor()) == []


def test_a_result_that_no_doctor_read_and_a_question_that_no_patient_answered(db):
    headers, intake_id = seen()
    order_id = order(intake_id, order_body()).json()["id"]
    report_id = send_result(headers, order_id, "Platelets: 250")
    assert board() == []
    change(db, PatientReport, confirmed_at=ago(days=2))
    assert kinds(doctor()) == [("result", "doctor", True)]
    assert kinds(doctor("doc_b")) == [("result", "doctor", False)]
    client.post(f"/review/reports/{report_id}/decide", headers=doctor(),
                json={"status": "needs_clarification", "comment": "Which day was this?"})
    assert kinds(doctor()) == [("question", "patient", False)]
    change(db, PatientReport, reviewed_at=ago(hours=1))
    send_result(headers, order_id, "Platelets: 250, on Monday")
    assert board() == []  # answered, and the new result is not late yet


def test_a_late_test_goes_from_reception_to_the_doctor(db):
    _, intake_id = seen()
    order_id = order(intake_id, order_body()).json()["id"]
    today = clinic_day()
    change(db, TestOrder, due_day=today - timedelta(days=2))
    assert kinds() == [("test", "reception", True)]
    change(db, TestOrder, remind_day=today + timedelta(days=1))
    assert kinds() == [("test_later", "patient", False)]
    change(db, TestOrder, remind_day=None)
    assert client.post(f"/reception/missed/test/{order_id}/called", headers=DESK).is_success
    assert kinds(doctor()) == [("test_no_result", "doctor", True)]
    change(db, TestOrder, called_at=None, due_day=today - timedelta(days=20))
    assert kinds(doctor()) == [("test_no_result", "doctor", True)]


def test_a_follow_up_is_first_with_the_patient_and_then_with_reception(db):
    asked(db)
    (row,) = board()
    assert (row["kind"], row["owner"]) == ("offered", "patient")
    assert row["call_day"] == (clinic_day() + timedelta(days=4)).isoformat()
    change(db, Prescription, signed_at=ago(days=5))
    assert kinds() == [("follow_up", "reception", True)]


def test_an_urgent_form_and_an_urgent_message_come_first(db):
    set_hours(auto_confirm=False)
    book(patient("patient_b"), day=5)
    change(db, Appointment, created_at=ago(days=6))
    submit(main_concern="crushing chest pain")
    client.post("/assistant/messages", json={"text": "I have a rash"}, headers=patient("patient_c"))
    assert [row["kind"] for row in board()] == ["request"]
    change(db, IntakeRecord, submitted_at=ago(minutes=20))
    change(db, PatientConcern, created_at=ago(days=3))
    rows = board(doctor())
    assert [(row["kind"], row["urgent"]) for row in rows] == [
        ("urgent_form", True), ("request", False), ("message", False)]


def test_an_ai_summary_that_waits_for_a_day(db):
    _, intake_id = submit()
    with db.begin() as session:
        session.add(DraftSummary(intake_id=uuid.UUID(intake_id), version=1, content={},
                                 model_id="m", prompt_version="1", review_status="pending_review",
                                 created_at=ago(days=2)))
    assert kinds(doctor("doc_b")) == [("draft", "doctor", True)]


def test_a_cancelled_visit_that_nobody_told_the_patient_about():
    set_hours()
    appointment_id = book_at_desk(add().json()["id"]).json()["appointment"]["id"]
    assert mark(appointment_id, "cancel").status_code == 200
    (row,) = board()
    assert (row["kind"], row["mine"], row["phone"]) == ("cancelled", True, "+91 98765 43210")
    assert "phone" not in board(doctor())[0]


@pytest.mark.parametrize("headers", [DESK, doctor()])
def test_it_never_says_anything_medical(db, headers):
    owner, intake_id = seen(main_concern="itchy skin")
    order_id = order(intake_id, order_body("HIV test")).json()["id"]
    change(db, TestOrder, due_day=clinic_day() - timedelta(days=2))
    client.post("/assistant/messages", json={"text": "my rash is worse"}, headers=owner)
    change(db, PatientConcern, created_at=ago(days=3))
    text = str(board(headers))
    assert "'message'" in text and order_id in text
    for secret in ("itchy", "HIV", "rash"):
        assert secret not in text


def test_a_patient_who_withdrew_consent_is_not_listed(db):
    set_hours(auto_confirm=False)
    book(patient(), day=5)
    change(db, Appointment, created_at=ago(days=2))
    assert len(board()) == 1
    patient(consent=False)
    assert board() == []
