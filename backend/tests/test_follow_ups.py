"""The follow-up agent: what it offers, when reception calls, and when it stops."""

import uuid
from datetime import date, datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from agents.follow_up.agent import choose_times, plan
from agents.safety.rules import check_safety_text
from backend.app.main import app
from backend.app.models import Appointment, IntakeRecord, Prescription, User
from backend.app.services import reminder_service
from backend.app.services.appointment_links import clinic_day, clinic_zone
from backend.tests.test_appointments import mark, mine, patient, set_hours
from backend.tests.test_prescriptions import body, seen, sign
from backend.tests.test_reception import DESK, NOBODY, day_list
from backend.tests.test_workflow import doctor

client = TestClient(app)
DAY = date(2026, 12, 7)


def asked(db, days=7, ago=0, name="patient_a", **changes):
    """The doctor signed "Come back after N days", some days ago."""
    set_hours()
    headers, intake_id = seen(name)
    signed = sign(intake_id, body(follow_up_days=days, **changes))
    assert signed.status_code == 200, signed.text
    set_hours()  # signing details changed the shown name
    if ago:
        with db.begin() as session:
            row = session.get(Prescription, uuid.UUID(signed.json()["id"]))
            row.signed_at = datetime.now(timezone.utc) - timedelta(days=ago)
    return headers, signed.json()["id"]


def offers(headers):
    reply = client.get("/follow-ups", headers=headers)
    assert reply.status_code == 200, reply.text
    return reply.json()


def calls():
    return [row for row in day_list(0)["missed"] if row["kind"] == "follow_up"]


def choose(headers, offer, n=0):
    return client.post("/appointments", headers=headers, json={
        "doctor_id": offer["doctor_id"], "starts_at": offer["times"][n]["starts_at"],
        "reason": offer["reason"]})


def in_days(n):
    return (clinic_day() + timedelta(days=n)).isoformat()


@pytest.mark.parametrize(("days", "offer", "call"), [
    (1, 0, 1), (3, 0, 1), (7, 0, 4), (10, 3, 7), (30, 23, 27), (180, 173, 177)])
def test_when_the_patient_is_asked_and_when_reception_calls(days, offer, call):
    found = plan(DAY, days, has_account=True)
    assert ((found.offer_day - DAY).days, (found.call_day - DAY).days) == (offer, call)
    assert plan(DAY, days, has_account=False).call_day == found.offer_day


def test_times_are_never_early_and_near_the_usual_time():
    def times(*clocks):
        return [{"time": clock} for clock in clocks]

    free = [(DAY + timedelta(days=n), found) for n, found in enumerate([
        times("09:00"), times("09:00", "10:30", "16:00"), [], times("16:00"), times("11:00"),
        times("10:00"), times("10:00")])]
    chosen = choose_times(free, DAY + timedelta(days=1), "10:40", {DAY + timedelta(days=4)})
    assert [t["time"] for t in chosen] == ["10:30", "16:00", "10:00"]
    assert choose_times(free, DAY + timedelta(days=9), "10:40") == []


def test_the_patient_gets_times_and_books_one(db):
    headers, _ = asked(db)
    (offer,) = offers(headers)
    assert (offer["doctor"], offer["days"], offer["due_day"]) == ("Dr A Sen", 7, in_days(7))
    assert [t["day"] for t in offer["times"]] == [in_days(7), in_days(8), in_days(9)]
    reply = choose(headers, offer)
    assert reply.status_code == 200 and reply.json()["booked"]
    assert mine(headers)[0]["day"] == in_days(7)
    assert offers(headers) == [] and calls() == []


def test_the_reason_is_not_medical_and_never_an_alarm(db):
    headers, _ = asked(db, diagnosis="Allergic rash")
    reason = offers(headers)[0]["reason"]
    assert reason.startswith("Follow-up visit, 7 days after") and "rash" not in reason
    assert not check_safety_text(reason)["escalate"]


def test_a_far_day_is_offered_only_when_it_can_be_booked(db):
    headers, _ = asked(db, days=30)
    assert offers(headers) == []
    with db.begin() as session:
        session.scalars(select(Prescription)).one().signed_at -= timedelta(days=23)
    assert len(offers(headers)[0]["times"]) == 3


def test_a_cancelled_or_refused_visit_is_offered_again(db):
    set_hours(auto_confirm=False)
    headers, intake_id = seen()
    assert sign(intake_id, body(follow_up_days=7)).status_code == 200
    (offer,) = offers(headers)
    assert offer["needs_answer"]
    appointment_id = choose(headers, offer).json()["appointment"]["id"]
    assert offers(headers) == []
    assert mark(appointment_id, "reject").status_code == 200
    assert len(offers(headers)) == 1


def test_an_appointment_with_another_doctor_does_not_count(db):
    headers, _ = asked(db)
    set_hours("doc_b", display_name="Dr B Roy")
    other = next(d for d in client.get("/doctors", headers=headers).json()
                 if d["name"] == "Dr B Roy")
    booked = client.post("/appointments", headers=headers, json={
        "doctor_id": other["doctor_id"], "reason": "cough",
        "starts_at": other["days"][7]["times"][0]["starts_at"]})
    assert booked.status_code == 200
    (offer,) = offers(headers)  # but never on the same day, because that is refused
    assert [t["day"] for t in offer["times"]] == [in_days(8), in_days(9), in_days(10)]


def test_it_stops_when_the_prescription_is_cancelled_or_the_patient_came_again(db):
    headers, prescription_id = asked(db, ago=5)
    assert len(offers(headers)) == 1
    with db.begin() as session:
        session.scalars(select(IntakeRecord)).one().submitted_at -= timedelta(days=5)
    seen()  # the same doctor called the same patient in again
    assert offers(headers) == []
    other, prescription_id = asked(db, name="patient_b")
    assert len(offers(other)) == 1
    client.post(f"/review/prescriptions/{prescription_id}/cancel", json={"reason": "a mistake"},
                headers=doctor())
    assert offers(other) == []


def test_nothing_without_consent_and_nothing_a_month_too_late(db):
    headers, _ = asked(db, ago=5)
    assert len(offers(headers)) == len(calls()) == 1
    patient(consent=False)
    assert offers(headers) == [] and calls() == []
    patient()
    with db.begin() as session:
        session.scalars(select(Prescription)).one().signed_at -= timedelta(days=33)
    assert offers(headers) == [] and calls() == []


def test_reception_is_told_only_when_the_patient_did_not_book_in_time(db):
    headers, prescription_id = asked(db, ago=3)
    assert calls() == []
    with db.begin() as session:
        session.scalars(select(Prescription)).one().signed_at -= timedelta(days=1)
    (call,) = calls()
    assert (call["id"], call["day"], call["doctor"]) == (prescription_id, in_days(3), "Dr A Sen")
    assert "Cetirizine" not in str(call)
    path = f"/reception/missed/follow_up/{prescription_id}/called"
    assert client.post(path, headers=DESK).status_code == 200
    assert client.post(path, headers=DESK).status_code == 200
    assert calls() == [] and len(offers(headers)) == 1  # the patient can still choose
    assert client.post(path.replace(prescription_id, NOBODY), headers=DESK).status_code == 404


def test_reception_is_told_at_once_when_nothing_can_be_booked_online(db):
    headers, _ = asked(db)
    assert calls() == []
    set_hours(accepting=False)
    assert offers(headers)[0]["times"] == [] and len(calls()) == 1


def test_a_patient_without_an_account_is_called_as_soon_as_times_are_known(db):
    asked(db)
    with db.begin() as session:
        session.scalars(select(User).where(User.username == "patient_a")).one().oidc_subject = None
    assert len(calls()) == 1


def test_a_missed_follow_up_is_on_the_call_list_once(db):
    headers, _ = asked(db, ago=10)
    appointment_id = choose(headers, offers(headers)[0]).json()["appointment"]["id"]
    with db.begin() as session:
        row = session.scalars(select(Appointment)).one()
        row.starts_at = datetime.now(timezone.utc) - timedelta(days=1)
        row.created_at = row.starts_at - timedelta(days=2)
    assert calls() == [] and offers(headers) == []  # first the doctor says what happened
    assert mark(appointment_id, "no_show").status_code == 200
    assert [row["kind"] for row in day_list(0)["missed"]] == ["visit"]
    assert len(offers(headers)) == 1


def test_two_emails_and_none_after_booking(db):
    headers, _ = asked(db)

    def planned():
        now = datetime.now(timezone.utc)
        with db() as session:
            return [(r.due.astimezone(clinic_zone()).date().isoformat(), r.kind)
                    for r in reminder_service.planned(session, now, now + timedelta(days=9))
                    if r.key.startswith("follow_up")]

    assert planned() == [(in_days(1), "appointments"), (in_days(7), "appointments")]
    choose(headers, offers(headers)[0])
    assert planned() == []


def test_only_patients_get_offers():
    assert client.get("/follow-ups").status_code == 401
    assert client.get("/follow-ups", headers=DESK).status_code == 403
    assert client.get("/follow-ups", headers=doctor()).status_code == 403
