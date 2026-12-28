from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from backend.app.main import app
from backend.app.models import AuditEvent, IntakeRecord, User, Visit
from backend.app.services import visit_service
from backend.app.services.visit_service import clinic_day
from backend.tests.test_ai_safety import FOUND, MISSED, NOTHING, safety_ai
from backend.tests.test_prescriptions import DETAILS
from backend.tests.test_workflow import doctor, submit

client = TestClient(app)


def today(name="doc_a"):
    return client.get("/review/today", headers=doctor(name)).json()


def press(row, step, name="doc_a"):
    return client.post(f"/review/today/{row['intake_id']}/{step}", headers=doctor(name))


def test_every_patient_gets_the_next_number():
    submit("patient_a")
    submit("patient_b", main_concern="itchy skin")
    assert [(r["token"], r["patient"], r["status"]) for r in today()] == [
        (1, "patient_a", "waiting"), (2, "patient_b", "waiting")]


def test_numbers_start_again_the_next_day(db):
    _, intake_id = submit("patient_a")
    with db.begin() as session:
        session.scalars(select(Visit)).one().visit_day = clinic_day() - timedelta(days=1)
    submit("patient_b")
    assert [r["token"] for r in today() if r["patient"] == "patient_b"] == [1]


def test_the_day_follows_the_clinic_clock():
    assert str(clinic_day(datetime(2026, 12, 25, 18, 29, tzinfo=timezone.utc))) == "2026-12-25"
    assert str(clinic_day(datetime(2026, 12, 25, 18, 31, tzinfo=timezone.utc))) == "2026-12-26"


def test_an_urgent_patient_jumps_to_the_top():
    submit("patient_a")
    submit("patient_b", main_concern="chest pain")
    first, second = today()
    assert first["patient"] == "patient_b" and first["urgent"] and first["token"] == 2
    assert first["safety_flags"] == ["chest_pain"] and first["ai_check"] == "not_needed"
    assert not second["urgent"]


def test_an_alert_from_the_ai_also_jumps_to_the_top():
    submit("patient_a")
    safety_ai(FOUND)
    submit("patient_b", main_concern=MISSED)
    assert today()[0]["patient"] == "patient_b" and today()[0]["ai_check"] == "alert"


def test_a_check_that_did_not_run_is_never_shown_as_clear():
    submit("patient_a")
    assert today()[0]["ai_check"] == "unavailable"
    safety_ai(NOTHING)
    submit("patient_b")
    assert today()[1]["ai_check"] == "clear"


def test_waiting_then_with_doctor_then_done_and_the_patient_sees_it():
    headers, intake_id = submit()
    def seen():
        return client.get(f"/intakes/{intake_id}", headers=headers).json()["visit"]
    assert seen() == {"token": 1, "status": "waiting", "arrived": False}
    assert press(today()[0], "call").json()["status"] == "with_doctor"
    assert today()[0]["called_by"] == "doc_a" and seen()["status"] == "with_doctor"
    assert press(today()[0], "done").json()["status"] == "done"
    assert seen() == {"token": 1, "status": "done", "arrived": False}
    assert client.get("/intakes", headers=headers).json()[0]["visit"] == seen()


def test_finished_patients_move_to_the_bottom():
    submit("patient_a", main_concern="chest pain")
    submit("patient_b")
    press(today()[0], "done")
    assert [r["patient"] for r in today()] == ["patient_b", "patient_a"]


def test_a_wrong_click_can_be_undone():
    submit()
    press(today()[0], "done")
    assert press(today()[0], "waiting").json()["status"] == "waiting"
    assert today()[0]["called_at"] is None and today()[0]["done_at"] is None


def test_two_doctors_cannot_call_the_same_patient():
    submit()
    (row,) = today()
    assert press(row, "call", "doc_a").status_code == 200
    assert press(row, "call", "doc_a").status_code == 200  # a double click is fine
    assert press(row, "call", "doc_b").status_code == 409
    assert today()[0]["called_by"] == "doc_a"


def test_the_list_knows_who_called_by_account_and_not_by_name(db):
    submit()
    assert today()[0]["called_by_me"] is False
    press(today()[0], "call", "doc_a")
    client.put("/review/prescriber", json=DETAILS, headers=doctor("doc_a"))
    client.put("/review/prescriber", json=DETAILS, headers=doctor("doc_b"))
    with db.begin() as session:  # an older account, whose name differs from the profile
        session.scalars(select(User).where(User.username == "doc_a")).one().full_name = "Old Name"
    mine, other = today("doc_a")[0], today("doc_b")[0]
    assert mine["called_by"] == other["called_by"] == DETAILS["full_name"]
    assert mine["called_by_me"] is True and other["called_by_me"] is False


def test_an_unfinished_urgent_patient_stays_after_midnight(db):
    submit("patient_a", main_concern="chest pain")
    submit("patient_b")
    with db.begin() as session:
        for visit in session.scalars(select(Visit)):
            visit.visit_day -= timedelta(days=1)
        # Just before today's list starts, so this works at any time of day.
        start = visit_service.day_start(clinic_day())
        for intake in session.scalars(select(IntakeRecord)):
            intake.submitted_at = start - timedelta(seconds=1)
    if datetime.now(timezone.utc) - start < timedelta(hours=23, minutes=59):
        (row,) = today()
        assert row["patient"] == "patient_a" and row["from_earlier_day"]
        press(row, "done")
    assert today() == []


def test_a_token_problem_never_loses_the_intake(monkeypatch, db):
    with monkeypatch.context() as patch:
        patch.setattr(visit_service, "TOKEN_ATTEMPTS", 0)
        _, intake_id = submit()
    with db() as session:
        assert session.scalars(select(Visit)).all() == []
        assert session.scalars(select(IntakeRecord)).one()
    assert today()[0]["token"] == 1  # opening the list gives the missing number


def test_withdrawn_consent_hides_the_patient():
    headers, _ = submit()
    (row,) = today()
    client.post("/consent", json={"granted": False}, headers=headers)
    assert today() == [] and press(row, "call").status_code == 409


def test_only_clinicians_can_use_the_list():
    headers, intake_id = submit()
    assert client.get("/review/today", headers=headers).status_code == 403
    assert client.post(f"/review/today/{intake_id}/done", headers=headers).status_code == 403
    assert client.get("/review/today").status_code == 401


@pytest.mark.parametrize("path, code", [
    ("00000000-0000-0000-0000-000000000000/call", 404), ("not-an-id/call", 422)])
def test_unknown_patients_are_refused(path, code):
    assert client.post(f"/review/today/{path}", headers=doctor()).status_code == code


def test_an_unknown_step_is_refused():
    submit()
    assert press(today()[0], "delete").status_code == 422


def test_every_step_is_logged(db):
    submit()
    for step in ("call", "done", "waiting"):
        press(today()[0], step)
    with db() as session:
        actions = {event.action for event in session.scalars(select(AuditEvent))}
    assert {"visit.list", "visit.call", "visit.done", "visit.waiting"} <= actions
