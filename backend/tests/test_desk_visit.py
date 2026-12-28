"""The visit of a patient without an account, from the appointment to the printed pages."""

from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from backend.app.api.drafts import get_gateway
from backend.app.main import app
from backend.app.models import Handover, IntakeRecord, Visit
from backend.tests import test_labs as labs
from backend.tests import test_prescriptions as rx
from backend.tests.test_appointments import (
    last_moment_today, mark, move_to, patient, schedule, set_hours)
from backend.tests.test_appointments import book as book_online
from backend.tests.test_reception import DESK, add, book
from backend.tests.test_workflow import doctor

client = TestClient(app)
FORM = {"age_years": 62, "main_concern": "itchy skin on both arms", "duration_days": 5,
        "warning_signs": [], "pregnancy_status": "no", "no_allergies": False,
        "allergies": "penicillin", "medicines": "Warfarin 2 mg", "conditions": "diabetes"}


@pytest.fixture
def booking(db):
    """Asha, whom reception added, has an appointment with doc_a today."""
    set_hours()
    client.put("/review/prescriber", json=rx.DETAILS, headers=doctor())
    asha = add().json()["id"]
    assert book(asha).status_code == 200
    move_to(db, last_moment_today())
    (row,) = schedule()["appointments"]
    return {"patient": asha, "id": row["id"], "can_start": row["can_start"]}


def start(appointment_id, name="doc_a", **changes):
    return client.post(f"/review/desk-visits/{appointment_id}", json=FORM | changes,
                       headers=doctor(name))


def brief(intake_id):
    return client.get(f"/review/today/{intake_id}/brief", headers=doctor()).json()


def withdraw(patient_id):
    client.post(f"/reception/patients/{patient_id}/withdraw", headers=DESK)


def test_the_whole_visit(booking):
    assert booking["can_start"]
    reply = start(booking["id"])
    assert reply.status_code == 200 and not reply.json()["escalate"]
    intake_id = reply.json()["intake_id"]

    (row,) = client.get("/review/today", headers=doctor()).json()
    assert (row["patient"], row["status"], row["called_by"], row["token"], row["ai_check"]) == (
        "Asha Das", "with_doctor", "Dr A Sen", 1, "not_used")
    (booked,) = schedule()["appointments"]
    assert (booked["status"], booked["intake_id"], booked["can_start"]) == (
        "with_doctor", intake_id, False)

    page = brief(intake_id)
    assert page["profile"] is None
    assert page["desk"] == {"phone": "+91 98765 43210", "allergies": "penicillin",
                            "medicines": "Warfarin 2 mg", "conditions": "diabetes"}
    assert not any("allergic" in q or "medicines" in q for q in page["questions"])

    signed = rx.sign(intake_id, rx.body(no_allergies=False, allergies="penicillin"))
    assert signed.status_code == 200
    assert signed.json()["patient"]["age_years"] == 62

    done = client.post(f"/review/today/{intake_id}/done", headers=doctor())
    assert done.json()["status"] == "done"
    assert schedule()["appointments"][0]["status"] == "done"


def test_the_form_counts_when_medicines_are_checked(booking):
    intake_id = start(booking["id"]).json()["intake_id"]
    found = rx.check(intake_id, rx.body(rx.medicine("Amoxicillin"), rx.medicine("Ibuprofen")))
    texts = " ".join(w["message"] for w in found.json()["warnings"])
    assert 'You ticked no known allergies, but the form of this visit says "penicillin"' in texts
    assert "AMOXICILLIN" in texts  # the allergy itself, although the doctor did not type it
    assert "WARFARIN 2 MG (from the form of this visit)" in texts
    refused = rx.sign(intake_id, rx.body(rx.medicine("Amoxicillin")))
    assert refused.status_code == 409


@pytest.mark.parametrize("changes", [
    {"no_allergies": True}, {"allergies": ""}, {"no_allergies": None}, {"age_years": None},
    {"main_concern": ""}, {"extra": 1}])
def test_an_incomplete_form_is_refused(booking, changes):
    assert start(booking["id"], **changes).status_code == 422


def test_urgent_signs_use_the_same_rules(booking, db):
    reply = start(booking["id"], main_concern="chest pain since this morning").json()
    assert reply["escalate"] and reply["flags"] == ["chest_pain"] and "112" in reply["message"]
    page = brief(reply["intake_id"])
    assert page["urgent"] and page["status"] == "with_doctor"
    with db() as session:  # the hospital sees at once that the patient is here
        note = session.scalars(select(Handover)).one()
        assert note.seen_at and note.arrived_at and note.arrived_by


def test_a_double_click_starts_one_visit(booking, db):
    first = start(booking["id"]).json()["intake_id"]
    assert start(booking["id"]).json()["intake_id"] == first
    with db() as session:
        assert session.query(IntakeRecord).count() == session.query(Visit).count() == 1


def test_only_the_doctor_of_the_appointment(booking):
    path = f"/review/desk-visits/{booking['id']}"
    assert start(booking["id"], name="doc_b").status_code == 404
    assert client.get(path, headers=doctor("doc_b")).status_code == 404
    assert client.post(path, json=FORM).status_code == 401
    for headers in (DESK, patient("viewer")):
        assert client.post(path, json=FORM, headers=headers).status_code == 403


def test_not_on_another_day(booking, db):
    for day in (-1, 1):
        move_to(db, last_moment_today() + timedelta(days=day))
        assert start(booking["id"]).status_code == 409


def test_a_late_patient_can_still_be_seen_but_a_closed_one_cannot(booking, db):
    mark(booking["id"], "done")
    assert start(booking["id"]).status_code == 409
    mark(booking["id"], "booked")
    move_to(db, last_moment_today() - timedelta(hours=23, minutes=59))
    assert mark(booking["id"], "no_show").status_code == 200
    assert schedule()["appointments"][0]["can_start"]
    assert start(booking["id"]).status_code == 200


def test_not_after_the_consent_ended(booking, db):
    move_to(db, last_moment_today() - timedelta(hours=23, minutes=59))  # stays booked
    withdraw(booking["patient"])
    assert not schedule()["appointments"][0]["can_start"]
    assert start(booking["id"]).status_code == 409
    with db() as session:
        assert session.query(IntakeRecord).count() == 0


def test_a_patient_with_an_account_sends_the_form_themselves(db):
    set_hours()
    book_online(patient())
    move_to(db, last_moment_today())
    (row,) = schedule()["appointments"]
    assert not row["can_start"]
    assert "account" in start(row["id"]).json()["detail"]


def test_the_last_answers_are_shown_next_time(booking, db):
    path = f"/review/desk-visits/{booking['id']}"
    assert client.get(path, headers=doctor()).json() == {"last": None}
    intake_id = start(booking["id"]).json()["intake_id"]
    last = client.get(path, headers=doctor()).json()["last"]
    assert (last["allergies"], last["conditions"], last["age_years"]) == (
        "penicillin", "diabetes", 62)
    client.post(f"/review/today/{intake_id}/done", headers=doctor())
    withdraw(booking["patient"])
    assert client.get(path, headers=doctor()).status_code == 409


def test_tests_can_be_ordered_but_no_reminder_reaches_the_patient(booking):
    intake_id = start(booking["id"]).json()["intake_id"]
    sent = labs.order(intake_id, labs.body("CBC")).json()
    assert sent["desk_phone"] == "+91 98765 43210"
    (row,) = labs.doctors_list()
    assert (row["username"], row["desk_phone"]) == ("Asha Das", "+91 98765 43210")
    reply = client.post(f"/review/test-orders/{sent['id']}/remind", headers=doctor(),
                        json={"text": "Please do your test."})
    assert reply.status_code == 409 and "call" in reply.json()["detail"]
    assert labs.step(sent["id"], "complete").json()["status"] == "complete"


def test_no_ai_reads_anything_about_this_patient(booking):
    class Never:
        model = "never"

        def complete(self, prompt):
            raise AssertionError("The AI was asked")

    app.dependency_overrides[get_gateway] = Never
    try:
        intake_id = start(booking["id"]).json()["intake_id"]
        for path, data in (("summary", None), ("notes/draft", {"notes": "cetirizine at night"})):
            reply = client.post(f"/review/intakes/{intake_id}/{path}", json=data,
                                headers=doctor())
            assert reply.status_code == 409 and "AI" in reply.json()["detail"]
    finally:
        app.dependency_overrides.pop(get_gateway)
    page = brief(intake_id)
    assert page["draft_id"] is None and page["ai_summary"] is None
