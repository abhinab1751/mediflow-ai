"""Reminder emails: when they are due, what they never say, and that nobody gets one twice."""

import json
import re
import smtplib
from datetime import datetime, time, timedelta, timezone
from typing import get_args

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from backend.app.main import app
from backend.app.models import (
    Appointment, CheckupBooking, IntakeRecord, Prescription, ReminderEmail, TestOrder, User)
from backend.app.schemas.prescription import Frequency
from backend.app.services import reminder_service as service
from backend.app.services.appointment_links import clinic_day, clinic_zone
from backend.tests.test_appointments import book, mark, patient, set_hours
from backend.tests.test_checkups import book as book_checkup
from backend.tests.test_labs import body as order_body, order, send_result, step
from backend.tests.test_prescriptions import MEDICINE, body, medicine, seen, sign
from backend.tests.test_workflow import doctor
from backend.tests.tokens import auth

client = TestClient(app)
DAY = clinic_day() + timedelta(days=3)  # every test pretends that this is today


def at(clock_time, days=0):
    return datetime.combine(DAY + timedelta(days=days), time.fromisoformat(clock_time),
                            clinic_zone()).astimezone(timezone.utc)


class Accounts:
    """Stands in for Keycloak."""

    def __init__(self, missing=()):
        self.missing = missing

    def confirmed_email(self, account_id):
        name = account_id.removeprefix("subject-")
        return None if name in self.missing else f"{name}@example.test"


class Mail:
    """Stands in for the mail server."""

    def __init__(self, problem=None):
        self.problem, self.messages = problem, []

    def __enter__(self):
        return self

    def __exit__(self, *_):
        pass

    def send_message(self, message):
        if self.problem:
            raise self.problem
        self.messages.append(message)


def run(db, now, mail=None, accounts=None):
    mail = mail or Mail()
    service.send_due(db, accounts or Accounts(), now, connect=lambda: mail)
    return mail.messages


def change(db, model, **values):
    with db.begin() as session:
        row = session.scalars(select(model)).one()
        for name, value in values.items():
            setattr(row, name, value)


def booked(db, starts_at=None, created_at=None):
    set_hours()
    headers = patient()
    assert book(headers).status_code == 200
    change(db, Appointment, starts_at=starts_at or at("10:00", 1),
           created_at=created_at or at("09:00", -2))
    return headers


def signed(db, *medicines, signed_at=None):
    headers, intake_id = seen()
    assert sign(intake_id, body(*medicines)).status_code == 200
    change(db, Prescription, signed_at=signed_at or at("10:00", -1))
    return headers


def ordered(db, due=0):
    headers, intake_id = seen()
    order_id = order(intake_id, order_body()).json()["id"]
    change(db, TestOrder, due_day=DAY + timedelta(days=due), created_at=at("10:00", -5))
    return headers, order_id


def hours_with_mail(db, first="00:00", hours=48):
    """Looks every 30 minutes, as the real script does, and returns when something was sent."""
    start, mail, found = at(first), Mail(), []
    for n in range(hours * 2):
        now, before = start + timedelta(minutes=30 * n), len(mail.messages)
        run(db, now, mail)
        if len(mail.messages) > before:
            local = now.astimezone(clinic_zone())
            found.append(((local.date() - DAY).days, f"{local:%H:%M}"))
    return found


def test_an_appointment_the_evening_before_and_two_hours_before(db):
    booked(db)
    assert hours_with_mail(db) == [(0, "18:00"), (1, "08:00")]


def test_an_early_appointment_does_not_wake_anyone(db):
    booked(db, starts_at=at("08:00", 1))
    assert hours_with_mail(db) == [(0, "18:00"), (1, "07:00")]


def test_no_evening_reminder_for_what_was_booked_later_that_evening(db):
    booked(db, created_at=at("19:00"))
    assert hours_with_mail(db) == [(1, "08:00")]


def test_nothing_for_a_cancelled_or_unanswered_appointment(db):
    headers = booked(db)
    change(db, Appointment, status="requested")
    assert run(db, at("18:00")) == []
    change(db, Appointment, status="booked")
    appointment = client.get("/appointments", headers=headers).json()[0]
    assert mark(appointment["id"], "cancel").status_code == 200
    assert run(db, at("18:00")) == []


def test_a_check_up_the_evening_before_only(db):
    assert book_checkup(patient()).status_code == 200
    change(db, CheckupBooking, starts_at=at("08:00", 1), created_at=at("09:00", -2))
    assert hours_with_mail(db) == [(0, "18:00")]


def test_a_test_before_on_and_after_its_day(db):
    ordered(db, due=1)
    assert hours_with_mail(db, hours=96) == [(0, "09:00"), (1, "09:00"), (2, "09:00")]


@pytest.mark.parametrize("ending", ["result", "complete", "cancel"])
def test_no_test_reminder_once_it_is_done_or_cancelled(db, ending):
    headers, order_id = ordered(db)
    if ending == "result":
        send_result(headers, order_id)
    else:
        assert step(order_id, ending, reason="not needed").status_code == 200
    assert run(db, at("09:00")) == []


def test_a_reminder_from_the_doctor_is_emailed_once_and_a_new_one_again(db):
    _, order_id = ordered(db, due=20)
    path = f"/review/test-orders/{order_id}/remind"
    assert client.post(path, json={"text": "Please do your test."}, headers=doctor()).is_success
    for asked in ("11:00", "15:00"):
        change(db, TestOrder, reminded_at=at(asked))
        assert len(run(db, at(asked))) == 1
        assert run(db, at(asked) + timedelta(minutes=5)) == []


@pytest.mark.parametrize(("frequency", "times"), [
    ("morning", ["08:00"]), ("night", ["20:00"]), ("twice", ["08:00", "20:00"]),
    ("three", ["08:00", "14:00", "20:00"]), ("four", ["08:00", "12:00", "16:00", "20:00"]),
    ("once", []), ("needed", [])])
def test_medicines_at_their_times(db, frequency, times):
    signed(db, medicine("Cetirizine", frequency=frequency, note="At most 2 in one day"))
    assert hours_with_mail(db, hours=24) == [(0, t) for t in times]


def test_every_frequency_has_times():
    assert set(service.MEDICINE_TIMES) == set(get_args(Frequency))


def test_a_weekly_medicine_once_a_week(db):
    signed(db, medicine("Vitamin D3", frequency="weekly", days=21), signed_at=at("10:00"))
    assert hours_with_mail(db, hours=24 * 30) == [(7, "08:00"), (14, "08:00")]


def test_medicines_stop_after_the_last_day_and_when_cancelled(db):
    signed(db, medicine("Cetirizine", frequency="twice", days=2), signed_at=at("10:00"))
    assert hours_with_mail(db, hours=96) == [(0, "20:00"), (1, "08:00"), (1, "20:00"), (2, "08:00")]
    with db.begin() as session:
        for row in session.scalars(select(ReminderEmail)):
            session.delete(row)
    change(db, Prescription, cancelled_at=at("11:00"))
    assert hours_with_mail(db, hours=96) == []


def test_a_late_medicine_reminder_is_never_sent(db):
    signed(db)  # at night
    assert run(db, at("21:00")) == []
    assert len(run(db, at("20:59"))) == 1


def test_everything_due_together_is_one_email_and_never_comes_twice(db):
    headers, intake_id = seen()
    sign(intake_id, body(MEDICINE, medicine("Paracetamol", strength="500 mg", frequency="three")))
    change(db, Prescription, signed_at=at("10:00", -1))
    change(db, IntakeRecord, submitted_at=at("09:00", -1))
    set_hours()
    book(headers)
    change(db, Appointment, starts_at=at("22:00"), created_at=at("09:00", -2))
    assert len(run(db, at("20:00"))) == 1
    assert run(db, at("20:05")) == []
    with db() as session:
        assert len(session.scalars(select(ReminderEmail)).all()) == 2


def test_two_runs_at_once_send_one_email(db):
    booked(db)
    with db() as session:
        first, second = service._letters(session, at("18:00")), service._letters(session, at("18:00"))
    assert service._claim(db, first[0]) and not service._claim(db, second[0])


def test_the_email_does_not_say_what_it_is_about(db):
    signed(db)
    (message,) = run(db, at("20:00"))
    text = str(message["Subject"]) + message.get_content()
    assert message["To"] == "patient_a@example.test"
    assert "http://127.0.0.1:5173/patient" in text
    for secret in ("cetirizine", "medicine", "appointment", "test", "doctor", "sen", "asha"):
        assert not re.search(rf"\b{secret}\b", text, re.I), secret


@pytest.mark.parametrize("language", ["English", "Hindi", "Hinglish"])
def test_the_email_is_in_the_language_of_the_profile(db, language):
    headers = signed(db)
    client.put("/profile", headers=headers, json={
        "full_name": "Asha Test", "date_of_birth": "1990-01-01", "sex": "female",
        "language": language})
    (message,) = run(db, at("20:00"))
    words = service.CATALOG["email"][language]
    assert message["Subject"] == words["subject"]
    assert bool(re.search(r"[\u0900-\u097f]", json.dumps(words, ensure_ascii=False))) == (
        language == "Hindi")
    assert "112" in message.get_content() and "{" not in message.get_content()


def test_a_patient_can_turn_each_kind_off_even_without_consent(db):
    headers = signed(db)
    everything = {"appointments": True, "tests": True, "medicines": True}
    assert client.get("/reminder-settings", headers=headers).json() == everything
    client.post("/consent", json={"granted": False}, headers=headers)
    off = everything | {"medicines": False}
    assert client.put("/reminder-settings", json=off, headers=headers).json() == off
    client.post("/consent", json={"granted": True}, headers=headers)
    assert run(db, at("20:00")) == []
    client.put("/reminder-settings", json=everything, headers=headers)
    assert len(run(db, at("20:00"))) == 1


def test_only_patients_have_reminder_settings():
    assert client.get("/reminder-settings").status_code == 401
    assert client.get("/reminder-settings", headers=auth("doc_a", ("clinician",))).status_code == 403


def test_no_email_after_withdrawn_consent_or_without_an_account(db):
    headers = signed(db)
    client.post("/consent", json={"granted": False}, headers=headers)
    assert run(db, at("20:00")) == []
    client.post("/consent", json={"granted": True}, headers=headers)
    with db.begin() as session:
        user = session.scalars(select(User).where(User.username == "patient_a")).one()
        user.oidc_subject = None  # as for a patient whom reception added
    assert run(db, at("20:00")) == []


def test_an_unconfirmed_address_gets_nothing_until_it_is_confirmed(db):
    signed(db)
    assert run(db, at("20:00"), accounts=Accounts(missing=["patient_a"])) == []
    assert len(run(db, at("20:05"))) == 1


def test_a_broken_mail_server_is_tried_again(db):
    signed(db)
    with pytest.raises(smtplib.SMTPException):
        run(db, at("20:00"), Mail(smtplib.SMTPSenderRefused(550, b"no", "clinic")))
    assert len(run(db, at("20:05"))) == 1


def test_a_lost_connection_may_have_sent_it_so_it_is_not_repeated(db):
    signed(db)
    with pytest.raises(smtplib.SMTPServerDisconnected):
        run(db, at("20:00"), Mail(smtplib.SMTPServerDisconnected("gone")))
    assert run(db, at("20:05")) == []


@pytest.mark.parametrize(("code", "later"), [(450, 1), (550, 0)])
def test_one_bad_address_does_not_stop_the_others(db, code, later):
    signed(db)
    refused = smtplib.SMTPRecipientsRefused({"patient_a@example.test": (code, b"no")})
    assert run(db, at("20:00"), Mail(refused)) == []
    assert len(run(db, at("20:05"))) == later
