"""Departments, doctor profiles and the open pages of the website."""

import re
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend.app.main import app
from backend.app.models import AuditEvent, Prescriber
from backend.app.schemas.departments import DEPARTMENTS, known_languages
from backend.tests.test_appointments import HOURS, book, patient, schedule, set_hours
from backend.tests.test_prescriptions import DETAILS
from backend.tests.test_workflow import doctor

client = TestClient(app)


def public():
    reply = client.get("/public/doctors")  # no login
    assert reply.status_code == 200
    return reply.json()


def save_profile(**changes):
    return client.put("/review/prescriber", json=DETAILS | changes, headers=doctor())


def test_everyone_sees_the_doctors_without_a_login():
    assert public() == []
    set_hours(department="cardiology", speciality="Cardiologist")
    save_profile(languages="Hindi,english", speciality="Cardiologist")
    (shown,) = public()
    assert shown["department"] == "cardiology"
    assert shown["qualification"] == DETAILS["qualification"]
    assert shown["languages"] == "English, Hindi"
    assert (shown["weekdays"], shown["start_time"], shown["end_time"]) == (
        HOURS["weekdays"], "09:00", "12:00")
    assert (shown["break_start"], shown["break_end"]) == ("10:00", "11:00")
    assert client.get("/doctors", headers=patient()).json() == [shown]


def test_the_open_list_has_nothing_private():
    set_hours()
    save_profile()
    headers = patient()
    assert book(headers, reason="a very private reason").json()["booked"]
    (shown,) = public()
    assert set(shown) == {
        "doctor_id", "name", "speciality", "department", "qualification", "languages", "photo",
        "weekdays", "start_time", "end_time", "break_start", "break_end", "minutes", "video",
        "days"}
    text = client.get("/public/doctors").text
    for secret in ("private reason", "patient_a", DETAILS["registration_number"],
                   DETAILS["signature"]):
        assert secret not in text
    assert "09:00" not in [t["time"] for t in shown["days"][1]["times"]]  # the booked time


def test_a_doctor_who_takes_no_bookings_is_not_listed():
    set_hours(accepting=False)
    assert public() == []


def test_booking_and_all_other_pages_still_need_a_login():
    assert client.get("/doctors").status_code == 401
    assert client.post("/appointments", json={}).status_code == 401
    assert client.get("/appointments").status_code == 401


def test_the_department_is_saved_and_must_be_on_the_list():
    assert set_hours(department="ent").json()["department"] == "ent"
    assert schedule()["hours"]["department"] == "ent"
    assert set_hours(department="astrology").status_code == 422
    assert set_hours().json()["department"] == ""  # not chosen yet


@pytest.mark.parametrize(("languages", "saved"), [
    ("", ""), ("Hinglish, English", "English, Hinglish"), ("hindi", "Hindi")])
def test_only_the_three_languages_can_be_saved(languages, saved):
    assert save_profile(languages=languages).json()["languages"] == saved


@pytest.mark.parametrize("languages", ["Bengali", "Bengali, Hindi", "Hindi, Hindi", "Hindi,", ","])
def test_other_languages_are_refused(languages):
    assert save_profile(languages=languages).status_code == 422


def test_a_language_saved_before_this_rule_is_not_shown(db):
    set_hours()
    save_profile()
    with db.begin() as session:
        session.query(Prescriber).one().languages = "Bengali, Hindi, English"
    assert public()[0]["languages"] == "English, Hindi"
    assert known_languages("Bengali") == ""


def test_the_open_page_writes_no_audit_line(db):
    public()
    with db() as session:
        assert session.query(AuditEvent).count() == 0


def test_the_website_has_a_name_for_every_department():
    page = Path(__file__).parents[2] / "frontend/src/lib/departments.js"
    assert tuple(re.findall(r"key: '(\w+)'", page.read_text(encoding="utf-8"))) == DEPARTMENTS
