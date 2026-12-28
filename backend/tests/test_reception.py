"""The reception page: booking for people at the desk and people who phone."""

from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from backend.app.main import app
from backend.app.models import Appointment, AuditEvent, ConsentRecord, DeskPatient, User
from backend.app.services.appointment_links import clinic_day
from backend.tests.test_appointments import (
    book as book_online, free, mark, mine, move_to, patient, schedule, set_hours)
from backend.tests.tokens import auth

client = TestClient(app)
DESK = auth("desk", ("reception",))
NOBODY = "00000000-0000-4000-8000-000000000000"
ASHA = {"full_name": "Asha Das", "phone": "+91 98765 43210", "consent": True}
PROFILE = {"full_name": "Ravi Roy", "date_of_birth": "1990-01-01", "sex": "male",
           "phone": "091234 56789", "allergies": "penicillin"}
TOMORROW = 1


def add(**changes):
    return client.post("/reception/patients", json=ASHA | changes, headers=DESK)


def find(text):
    return client.get("/reception/patients", params={"q": text}, headers=DESK)


def book(patient_id, slot=0, day=TOMORROW, reason="itchy skin", via="phone"):
    doctor_id, times = free(day, headers=patient("viewer"))
    return client.post("/reception/appointments", headers=DESK, json={
        "patient_id": patient_id, "doctor_id": doctor_id, "via": via,
        "starts_at": times[slot]["starts_at"], "reason": reason})


def day_list(day=TOMORROW):
    params = {"day": str(clinic_day() + timedelta(days=day))}
    return client.get("/reception/day", params=params, headers=DESK).json()


def step(appointment_id, name):
    return client.post(f"/reception/appointments/{appointment_id}/{name}", headers=DESK)


@pytest.mark.parametrize(("method", "path"), [
    ("GET", "/reception/doctors"), ("GET", "/reception/patients?q=asha"),
    ("POST", "/reception/patients"), ("POST", f"/reception/patients/{NOBODY}/withdraw"),
    ("GET", "/reception/day"), ("POST", "/reception/appointments"),
    ("POST", f"/reception/appointments/{NOBODY}/cancel"),
    ("POST", f"/reception/appointments/{NOBODY}/told")])
def test_only_reception_can_open_any_of_it(method, path):
    assert client.request(method, path).status_code == 401
    for role in ("patient", "clinician", "admin"):
        assert client.request(method, path, headers=auth("sam", (role,))).status_code == 403


def test_reception_opens_no_medical_page():
    for path in ("/review/today", "/review/schedule", "/review/checkups", "/review/queue",
                 "/review/reports", "/intakes", "/profile", "/admin/doctors"):
        assert client.get(path, headers=DESK).status_code == 403


def test_nothing_is_saved_without_a_yes(db):
    assert add(consent=False).status_code == 422
    assert client.post("/reception/patients", headers=DESK, json={
        "full_name": "Asha Das", "phone": "9876543210"}).status_code == 422
    with db() as session:
        assert session.query(DeskPatient).count() == 0


@pytest.mark.parametrize("phone", ["", "12345", "call me", "98765x43210", "9" * 21])
def test_a_phone_number_that_cannot_be_called_is_refused(phone):
    assert add(phone=phone).status_code == 422


def test_a_new_patient_is_saved_with_who_heard_the_yes(db):
    reply = add().json()
    assert (reply["name"], reply["has_account"], reply["coming_up"]) == ("Asha Das", False, [])
    with db() as session:
        user = session.scalars(select(User).where(User.full_name == "Asha Das")).one()
        desk = session.scalars(select(User).where(User.username == "desk")).one()
        assert user.oidc_subject is None and user.role == "patient"
        consent = session.scalars(select(ConsentRecord)).one()
        assert (consent.user_id, consent.granted, consent.recorded_by) == (
            user.id, True, desk.id)


def test_the_same_person_is_added_once_but_a_family_can_share_a_phone():
    first = add().json()["id"]
    assert add(full_name="asha das", phone="09876543210").json()["id"] == first
    assert add(full_name="Mina Das").json()["id"] != first
    assert [p["name"] for p in find("98765 43210").json()] == ["Asha Das", "Mina Das"]


def test_find_by_name_or_phone():
    add()
    for text in ("asha", "DAS", "3210", "+91 98765-43210", "098765 43210"):
        assert [p["name"] for p in find(text).json()] == ["Asha Das"], text
    for text in ("ravi", "0000", "%%", "_s"):
        assert find(text).json() == [], text
    for text in ("a", "123", " "):
        assert find(text).status_code == 422, text


def test_reception_can_book_a_doctor_who_is_not_online():
    set_hours()
    doctor_id, times = free()
    set_hours(accepting=False)
    assert client.get("/public/doctors").json() == []
    (shown,) = client.get("/reception/doctors", headers=DESK).json()
    assert shown["days"][TOMORROW]["times"] == times
    data = {"doctor_id": doctor_id, "starts_at": times[0]["starts_at"], "reason": "itchy skin"}
    assert client.post("/appointments", json=data, headers=patient()).status_code == 409
    booked = client.post("/reception/appointments", headers=DESK, json=data | {
        "patient_id": add().json()["id"], "via": "walk_in"})
    assert booked.json()["booked"]


def test_the_booking_is_confirmed_at_once_and_the_doctor_sees_it():
    set_hours(auto_confirm=False)
    reply = book(add().json()["id"], via="walk_in").json()
    assert reply["booked"] and reply["appointment"]["status"] == "booked"
    (row,) = schedule(clinic_day() + timedelta(days=1))["appointments"]
    assert (row["patient"], row["reason"], row["booked_via"], row["has_account"]) == (
        "Asha Das", "itchy skin", "walk_in", False)
    assert schedule()["requests"] == []


def test_a_patient_with_an_account_sees_the_booking_and_no_health_details_leak():
    set_hours()
    headers = patient()
    client.put("/profile", json=PROFILE, headers=headers)
    (found,) = find("9123456789").json()
    assert found == {"id": found["id"], "name": "Ravi Roy", "phone": "091234 56789",
                     "has_account": True, "coming_up": []}
    booked = book(found["id"])
    assert booked.status_code == 200
    assert mine(headers)[0]["status"] == "booked"
    for reply in (booked, find("ravi"), client.get("/reception/day", headers=DESK,
                  params={"day": str(clinic_day() + timedelta(days=1))})):
        assert "itchy" not in reply.text and "penicillin" not in reply.text
        assert "1990" not in reply.text


def test_someone_with_an_account_does_not_get_a_second_record():
    client.put("/profile", json=PROFILE, headers=patient())
    reply = add(full_name="Ravi Roy", phone="9123456789")
    assert reply.status_code == 409 and "has a MediFlow account" in reply.json()["detail"]


def test_without_consent_a_patient_is_not_shown_and_not_booked(db):
    set_hours()
    headers = patient()
    client.put("/profile", json=PROFILE, headers=headers)
    patient_id = find("ravi").json()[0]["id"]
    book_online(headers)
    client.post("/consent", json={"granted": False}, headers=headers)
    assert find("ravi").json() == []
    assert book(patient_id, slot=1, day=2).status_code == 409
    (row,) = day_list()["appointments"]
    assert (row["patient"], row["phone"], row["time"]) == (None, None, "09:00")


def test_urgent_words_are_not_booked():
    set_hours()
    reply = book(add().json()["id"], reason="crushing chest pain").json()
    assert reply["booked"] is False and reply["escalate"] and "112" in reply["message"]
    assert day_list()["appointments"] == []


def test_the_usual_limits_stay():
    set_hours()
    first = add().json()["id"]
    assert book(first).status_code == 200
    again = book(first, slot=1)
    assert again.status_code == 409 and again.json()["detail"].startswith("This patient already")
    doctor_id, _ = free()
    taken = day_list()["appointments"][0]
    assert taken["phone"] == ASHA["phone"]
    start = datetime.combine(clinic_day() + timedelta(days=1), datetime.min.time(),
                             timezone.utc) + timedelta(hours=3, minutes=30)
    second = client.post("/reception/appointments", headers=DESK, json={
        "patient_id": add(full_name="Mina Das").json()["id"], "doctor_id": doctor_id,
        "starts_at": start.isoformat(), "reason": "cough", "via": "phone"})
    assert second.status_code == 409 and "taken" in second.json()["detail"]
    assert book(first, day=2).status_code == book(first, day=3).status_code == 200
    assert "3 upcoming" in book(first, day=4).json()["detail"]


def test_only_a_patient_can_be_booked(db):
    set_hours()
    with db() as session:
        doctor = session.scalars(select(User).where(User.username == "doc_a")).one()
    assert book(str(doctor.id)).status_code == 404
    assert book(NOBODY).status_code == 404


def test_cancel_when_the_patient_phones(db):
    set_hours()
    headers = patient()
    book_online(headers)
    appointment_id = day_list()["appointments"][0]["id"]
    assert step(appointment_id, "cancel").json()["status"] == "cancelled"
    assert step(appointment_id, "cancel").status_code == 200
    assert mine(headers)[0]["cancelled_by"] == "patient"
    assert len(free()[1]) == 4 and day_list()["to_call"] == []
    assert step(NOBODY, "cancel").status_code == 404


def test_a_visit_that_started_cannot_be_cancelled(db):
    set_hours()
    appointment_id = book(add().json()["id"]).json()["appointment"]["id"]
    move_to(db, datetime.now(timezone.utc) - timedelta(minutes=5))
    reply = step(appointment_id, "cancel")
    assert reply.status_code == 409 and "call the clinic" not in reply.json()["detail"]


def test_reception_calls_a_patient_without_an_account_when_the_doctor_cancels():
    set_hours()
    appointment_id = book(add().json()["id"]).json()["appointment"]["id"]
    book_online(patient(), slot=1)
    for row in schedule(clinic_day() + timedelta(days=1))["appointments"]:
        client.post(f"/review/schedule/{row['id']}/cancel", json={"reason": "I am ill"},
                    headers=auth("doc_a", ("clinician",)))
    (call,) = day_list(0)["to_call"]  # the other patient reads it in the account
    assert (call["id"], call["patient"], call["phone"], call["clinic_reason"]) == (
        appointment_id, "Asha Das", ASHA["phone"], "I am ill")
    assert step(appointment_id, "told").status_code == 200
    assert step(appointment_id, "told").status_code == 200
    assert day_list(0)["to_call"] == []


def test_a_patient_without_an_account_can_take_the_yes_back():
    set_hours()
    patient_id = add().json()["id"]
    book(patient_id)
    path = f"/reception/patients/{patient_id}/withdraw"
    assert client.post(path, headers=DESK).json() == {"cancelled": 1}
    assert find("asha").json() == [] and len(free()[1]) == 4
    assert add().json()["id"] == patient_id  # a new yes, for the same person
    assert len(find("asha").json()) == 1


def test_reception_cannot_withdraw_for_someone_with_an_account(db):
    headers = patient()
    client.put("/profile", json=PROFILE, headers=headers)
    patient_id = find("ravi").json()[0]["id"]
    assert client.post(f"/reception/patients/{patient_id}/withdraw",
                       headers=DESK).status_code == 404
    assert client.get("/consent", headers=headers).json()["granted"]


def test_the_doctor_can_finish_a_visit_without_a_form(db):
    set_hours()
    appointment_id = book(add().json()["id"]).json()["appointment"]["id"]
    move_to(db, datetime.now(timezone.utc) - timedelta(minutes=5))
    assert mark(appointment_id, "done").json()["status"] == "done"


def test_who_booked_is_written_down(db):
    set_hours()
    book(add().json()["id"])
    with db() as session:
        desk = session.scalars(select(User).where(User.username == "desk")).one()
        assert session.scalars(select(Appointment)).one().booked_by == desk.id
        actions = session.scalars(
            select(AuditEvent.action).where(AuditEvent.actor_id == desk.id)).all()
    assert {"reception.patient_add", "reception.consent", "appointment.book"} <= set(actions)
