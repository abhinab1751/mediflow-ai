from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from backend.app.main import app
from backend.app.models import Appointment, AuditEvent, DoctorHours, IntakeRecord, User
from backend.app.services import appointment_service
from backend.app.services.appointment_links import clinic_day, day_start
from backend.tests.test_workflow import INTAKE, doctor, submit
from backend.tests.tokens import auth

client = TestClient(app)
HOURS = {"display_name": "Dr A Sen", "speciality": "General physician",
         "weekdays": [0, 1, 2, 3, 4, 5, 6], "start_time": "09:00", "end_time": "12:00",
         "break_start": "10:00", "break_end": "11:00", "slot_minutes": 30,
         "auto_confirm": True}
TOMORROW = 1


def set_hours(name="doc_a", **changes):
    return client.put("/review/schedule/hours", json=HOURS | changes, headers=doctor(name))


def patient(name="patient_a", consent=True):
    headers = auth(name)
    client.post("/consent", json={"granted": consent}, headers=headers)
    return headers


def free(day=TOMORROW, index=0, headers=None):
    found = client.get("/doctors", headers=headers or patient()).json()[index]
    return found["doctor_id"], found["days"][day]["times"]


def book(headers, slot=0, day=TOMORROW, reason="itchy skin", index=0):
    doctor_id, times = free(day, index, headers)
    return client.post("/appointments", headers=headers, json={
        "doctor_id": doctor_id, "starts_at": times[slot]["starts_at"], "reason": reason})


def mine(headers):
    return client.get("/appointments", headers=headers).json()


def schedule(day=None, name="doc_a"):
    params = {"day": str(day)} if day else {}
    return client.get("/review/schedule", params=params, headers=doctor(name)).json()


def mark(appointment_id, step, name="doc_a"):
    return client.post(f"/review/schedule/{appointment_id}/{step}", headers=doctor(name))


def move_to(db, starts_at):
    """Puts the only appointment at another time, so tests work at any time of day."""
    with db.begin() as session:
        row = session.scalars(select(Appointment)).one()
        row.starts_at = starts_at
        row.created_at = min(starts_at, datetime.now(timezone.utc)) - timedelta(days=2)


def last_moment_today():
    return day_start(clinic_day() + timedelta(days=1)) - timedelta(seconds=1)


def test_times_follow_the_hours_the_break_and_the_length():
    set_hours()
    _, times = free()
    assert [t["time"] for t in times] == ["09:00", "09:30", "11:00", "11:30"]
    tomorrow = clinic_day() + timedelta(days=1)
    # 09:00 in India is 03:30 UTC
    assert datetime.fromisoformat(times[0]["starts_at"]) == datetime(
        tomorrow.year, tomorrow.month, tomorrow.day, 3, 30, tzinfo=timezone.utc)


def test_a_time_that_does_not_fit_before_the_end_is_left_out():
    set_hours(break_start=None, break_end=None, start_time="09:00", end_time="09:50")
    assert [t["time"] for t in free()[1]] == ["09:00"]


def test_only_working_days_have_times():
    tomorrow = (clinic_day() + timedelta(days=1)).weekday()
    set_hours(weekdays=[tomorrow])
    days = client.get("/doctors", headers=patient()).json()[0]["days"]
    assert [n for n, day in enumerate(days) if day["times"]] in ([1, 8], [8, 1])
    assert len(days) == appointment_service.BOOKING_DAYS


def test_past_times_are_never_offered():
    set_hours(start_time="00:00", end_time="23:59", break_start=None, break_end=None)
    now = datetime.now(timezone.utc)
    assert all(datetime.fromisoformat(t["starts_at"]) > now for t in free(day=0)[1])


def test_book_then_both_sides_see_it():
    set_hours()
    headers = patient()
    reply = book(headers, slot=2)
    assert reply.status_code == 200 and reply.json()["booked"]
    (row,) = mine(headers)
    assert (row["doctor"], row["time"], row["status"]) == ("Dr A Sen", "11:00", "booked")
    assert row["can_cancel"] and not row["can_send_form"]
    day = schedule(clinic_day() + timedelta(days=1))
    assert [(a["time"], a["patient"], a["reason"], a["status"]) for a in day["appointments"]] == [
        ("11:00", "patient_a", "itchy skin", "booked")]
    assert day["free"] == 3
    assert "11:00" not in [t["time"] for t in free()[1]]


def test_two_patients_cannot_take_the_same_time():
    set_hours()
    doctor_id, times = free()
    body = {"doctor_id": doctor_id, "starts_at": times[0]["starts_at"], "reason": "itchy skin"}
    assert client.post("/appointments", json=body, headers=patient("patient_a")).status_code == 200
    second = client.post("/appointments", json=body, headers=patient("patient_b"))
    assert second.status_code == 409 and "just been taken" in second.json()["detail"]


def test_the_database_itself_refuses_a_double_booking(db):
    set_hours()
    book(patient())
    with pytest.raises(IntegrityError), db.begin() as session:
        row = session.scalars(select(Appointment)).one()
        session.add(Appointment(doctor_id=row.doctor_id, patient_id=row.patient_id, minutes=30,
                                starts_at=row.starts_at, reason="again", status="booked"))


def test_a_new_length_never_overlaps_an_old_booking():
    set_hours()
    book(patient(), slot=1)  # 09:30 to 10:00
    set_hours(slot_minutes=20)
    assert [t["time"] for t in free()[1]] == ["09:00", "11:00", "11:20", "11:40"]


@pytest.mark.parametrize("reason", ["I have chest pain", "seene mein dard hai"])
def test_urgent_words_are_never_booked_for_later(db, reason):
    set_hours()
    reply = book(patient(), reason=reason).json()
    assert not reply["booked"] and reply["escalate"] and "112" in reply["message"]
    with db() as session:
        assert session.scalars(select(Appointment)).all() == []


@pytest.mark.parametrize("minutes", [7, -60 * 24 * 3, 60 * 24 * 40])
def test_made_up_times_are_refused(minutes):
    set_hours()
    headers = patient()
    doctor_id, times = free()
    at = datetime.fromisoformat(times[0]["starts_at"]) + timedelta(minutes=minutes)
    reply = client.post("/appointments", headers=headers, json={
        "doctor_id": doctor_id, "starts_at": at.isoformat(), "reason": "itchy skin"})
    assert reply.status_code in (409, 422) and mine(headers) == []


def test_booking_needs_consent():
    set_hours()
    assert book(patient(consent=False)).status_code == 403


def test_one_appointment_a_day_and_three_in_total():
    set_hours()
    headers = patient()
    assert book(headers).status_code == 200
    assert book(headers, slot=1).status_code == 409
    assert book(headers, day=2).status_code == 200 and book(headers, day=3).status_code == 200
    assert "3 upcoming" in book(headers, day=4).json()["detail"]


def test_a_cancelled_time_is_free_again():
    set_hours()
    headers = patient()
    row = book(headers).json()["appointment"]
    path = f"/appointments/{row['id']}/cancel"
    assert client.post(path, headers=patient("patient_b")).status_code == 404
    assert client.post(path, headers=headers).json()["status"] == "cancelled"
    assert client.post(path, headers=headers).status_code == 200  # a double click is fine
    assert mine(headers)[0]["cancelled_by"] == "patient"
    assert book(patient("patient_b")).status_code == 200


def test_a_past_appointment_cannot_be_cancelled(db):
    set_hours()
    headers = patient()
    row = book(headers).json()["appointment"]
    move_to(db, datetime.now(timezone.utc) - timedelta(days=1))
    assert mine(headers)[0]["status"] == "past"
    assert client.post(f"/appointments/{row['id']}/cancel", headers=headers).status_code == 409


def test_the_form_joins_the_appointment_to_todays_patients(db):
    set_hours()
    headers = patient()
    book(headers)
    move_to(db, last_moment_today())
    assert mine(headers)[0]["can_send_form"]
    submit("patient_a")
    submit("patient_b")  # a walk-in, who came later but has no booked time
    rows = client.get("/review/today", headers=doctor()).json()
    assert [r["patient"] for r in rows] == ["patient_b", "patient_a"]
    assert rows[0]["appointment"] is None
    assert rows[1]["appointment"]["doctor"] == "Dr A Sen"
    (row,) = mine(headers)
    assert row["status"] == "form_sent" and row["token"] == 1 and not row["can_cancel"]
    client.post(f"/review/today/{rows[1]['intake_id']}/call", headers=doctor())
    assert mine(headers)[0]["status"] == "with_doctor"
    client.post(f"/review/today/{rows[1]['intake_id']}/done", headers=doctor())
    assert mine(headers)[0]["status"] == "done"
    assert schedule()["appointments"][0]["intake_id"] == rows[1]["intake_id"]


def test_an_urgent_patient_never_waits_for_the_booked_time(db):
    set_hours()
    headers = patient()
    book(headers)
    move_to(db, last_moment_today())
    submit("patient_a", main_concern="chest pain")
    submit("patient_b", main_concern="chest pain")
    rows = client.get("/review/today", headers=doctor()).json()
    assert [r["patient"] for r in rows] == ["patient_a", "patient_b"]
    assert datetime.fromisoformat(rows[0]["waiting_since"]) <= datetime.now(timezone.utc)


def test_a_form_from_before_the_booking_or_another_day_is_not_joined(db):
    set_hours()
    headers, _ = submit("patient_a")
    book(headers)
    assert mine(headers)[0]["status"] == "booked"  # the form is from today, the booking is not
    with db.begin() as session:
        session.scalars(select(Appointment)).one().starts_at = last_moment_today()
        session.scalars(select(IntakeRecord)).one().submitted_at = (
            datetime.now(timezone.utc) - timedelta(minutes=5))
    assert mine(headers)[0]["status"] == "booked"


def test_done_no_show_and_undo(db):
    set_hours()
    headers = patient()
    row = book(headers).json()["appointment"]
    assert mark(row["id"], "no_show").status_code == 409  # it has not started
    move_to(db, day_start(clinic_day()))
    assert mark(row["id"], "no_show").json()["status"] == "no_show"
    assert mark(row["id"], "booked").json()["status"] == "booked"
    assert mark(row["id"], "done").json()["status"] == "done"
    assert mine(headers)[0]["status"] == "done"
    assert mark(row["id"], "no_show", "doc_b").status_code == 404
    assert mark(row["id"], "delete").status_code == 422


def test_a_late_patient_who_sends_the_form_is_not_a_no_show(db):
    set_hours()
    headers = patient()
    row = book(headers).json()["appointment"]
    move_to(db, day_start(clinic_day()))
    mark(row["id"], "no_show")
    client.post("/intake/check", json=INTAKE, headers=headers)
    assert mine(headers)[0]["status"] == "form_sent"
    assert mark(row["id"], "no_show").status_code == 409


def test_the_clinic_can_cancel_and_the_patient_is_told():
    set_hours()
    headers = patient()
    row = book(headers).json()["appointment"]
    assert mark(row["id"], "cancel").json()["status"] == "cancelled"
    assert mine(headers)[0]["cancelled_by"] == "clinic"
    assert mark(row["id"], "booked").status_code == 409  # someone else may have the time now


def test_a_day_off_stops_new_bookings_but_keeps_old_ones():
    set_hours()
    headers = patient()
    book(headers)
    tomorrow = clinic_day() + timedelta(days=1)
    path = f"/review/schedule/days-off/{tomorrow}"
    assert client.put(path, json={"off": True}, headers=doctor()).json()["day_off"]
    day = schedule(tomorrow)
    assert day["day_off"] and day["free"] == 0 and len(day["appointments"]) == 1
    assert free()[1] == []
    set_hours()  # saving the hours again keeps the day off
    assert schedule(tomorrow)["day_off"]
    client.put(path, json={"off": False}, headers=doctor())
    assert len(free()[1]) == 3


def test_a_doctor_who_stops_bookings_or_leaves_is_not_listed(db):
    assert client.put("/review/schedule/days-off/2026-12-31", json={"off": True},
                      headers=doctor()).status_code == 409  # no hours yet
    set_hours(accepting=False)
    assert client.get("/doctors", headers=patient()).json() == []
    set_hours()
    doctor_id, times = free()
    with db.begin() as session:
        session.scalars(select(User).where(User.username == "doc_a")).one().is_active = False
    assert client.get("/doctors", headers=patient()).json() == []
    assert client.post("/appointments", headers=patient(), json={
        "doctor_id": doctor_id, "starts_at": times[0]["starts_at"],
        "reason": "itchy skin"}).status_code == 404


@pytest.mark.parametrize("changes", [
    {"end_time": "08:00"}, {"break_end": None}, {"break_end": "13:00"}, {"weekdays": []},
    {"weekdays": [7]}, {"slot_minutes": 2}, {"display_name": " "}])
def test_wrong_hours_are_refused(changes, db):
    assert set_hours(**changes).status_code == 422
    with db() as session:
        assert session.scalars(select(DoctorHours)).all() == []


def test_withdrawn_consent_hides_the_patient_but_keeps_the_time():
    set_hours()
    headers = patient()
    book(headers)
    patient(consent=False)
    (row,) = schedule(clinic_day() + timedelta(days=1))["appointments"]
    assert row["patient"] is None and row["reason"] is None and row["time"] == "09:00"


def test_each_doctor_sees_only_their_own_day():
    set_hours()
    set_hours("doc_b", display_name="Dr B Roy")
    book(patient(), index=1)
    tomorrow = clinic_day() + timedelta(days=1)
    assert schedule(tomorrow)["appointments"] == []
    assert len(schedule(tomorrow, "doc_b")["appointments"]) == 1


def test_bookings_on_other_days_are_shown_without_opening_the_day():
    set_hours()
    for n in range(4):
        assert book(patient(f"patient_{n}")).status_code == 200
    other = patient("patient_x")
    row = book(other, day=2).json()["appointment"]
    tomorrow, later = (str(clinic_day() + timedelta(days=n)) for n in (1, 2))
    today = schedule()
    assert today["appointments"] == []
    assert [(d["day"], d["count"]) for d in today["coming_up"]] == [(tomorrow, 4), (later, 1)]
    assert [p["time"] for p in today["coming_up"][0]["first"]] == ["09:00", "09:30", "11:00"]
    assert [d["day"] for d in schedule(tomorrow)["coming_up"]] == [later]  # not the shown day
    patient("patient_x", consent=False)
    assert schedule()["coming_up"][1]["first"] == [{"time": "09:00", "patient": None}]
    client.post(f"/appointments/{row['id']}/cancel", headers=other)
    assert [d["day"] for d in schedule()["coming_up"]] == [tomorrow]
    set_hours("doc_b")
    assert schedule(name="doc_b")["coming_up"] == []


def ask(name="patient_a", **changes):
    """A booking that waits for the doctor."""
    set_hours(auto_confirm=False)
    headers = patient(name)
    return headers, book(headers, **changes).json()["appointment"]


def test_a_new_booking_waits_and_holds_the_time():
    headers, row = ask()
    assert row["status"] == "requested" and row["can_cancel"] and not row["can_send_form"]
    assert "09:00" not in [t["time"] for t in free()[1]]
    (request,) = schedule()["requests"]  # shown on today's page, although it is for tomorrow
    assert (request["patient"], request["reason"], request["time"]) == (
        "patient_a", "itchy skin", "09:00")
    assert schedule()["coming_up"] == []
    assert schedule(name="doc_b")["requests"] == []


def test_accept():
    headers, row = ask()
    assert mark(row["id"], "accept", "doc_b").status_code == 404
    assert mark(row["id"], "accept").json()["status"] == "booked"
    assert mark(row["id"], "accept").status_code == 200  # a double click is fine
    assert mark(row["id"], "reject").status_code == 409  # cancel it instead
    assert mine(headers)[0]["status"] == "booked"
    assert schedule()["requests"] == [] and schedule()["coming_up"][0]["count"] == 1


def test_reject_with_a_reason_frees_the_time():
    headers, row = ask()
    path = f"/review/schedule/{row['id']}/reject"
    assert client.post(path, json={"reason": "x" * 201}, headers=doctor()).status_code == 422
    assert client.post(path, json={"reason": " Please see a skin doctor "},
                       headers=doctor()).status_code == 200
    (seen,) = mine(headers)
    assert (seen["status"], seen["cancelled_by"], seen["clinic_reason"]) == (
        "cancelled", "rejected", "Please see a skin doctor")
    assert mark(row["id"], "accept").status_code == 409
    assert "09:00" in [t["time"] for t in free()[1]]
    assert book(headers).status_code == 200


def test_a_reason_is_optional():
    headers, row = ask()
    assert mark(row["id"], "reject").status_code == 200
    assert mine(headers)[0]["clinic_reason"] is None


@pytest.mark.parametrize("step", ["done", "no_show", "booked", "cancel"])
def test_other_steps_never_skip_the_answer(step):
    headers, row = ask()
    assert mark(row["id"], step).status_code == 409
    assert mine(headers)[0]["status"] == "requested"


def test_a_request_nobody_answered_expires_and_stops_blocking_the_patient(db):
    headers, row = ask()
    move_to(db, datetime.now(timezone.utc) - timedelta(seconds=1))
    assert mine(headers)[0]["status"] == "expired" and not mine(headers)[0]["can_cancel"]
    assert mark(row["id"], "accept").status_code == 409 and schedule()["requests"] == []
    for day in (1, 2, 3):
        assert book(headers, day=day).status_code == 200


def test_requests_count_towards_the_limits():
    headers, _ = ask()
    assert book(headers, slot=1).status_code == 409
    book(headers, day=2), book(headers, day=3)
    assert book(headers, day=4).status_code == 409


def test_the_patient_can_take_a_request_back():
    headers, row = ask()
    client.post(f"/appointments/{row['id']}/cancel", headers=headers)
    assert schedule()["requests"] == [] and mark(row["id"], "accept").status_code == 409


def test_a_form_sent_early_joins_when_the_doctor_accepts(db):
    headers, row = ask()
    move_to(db, last_moment_today())
    client.post("/intake/check", json=INTAKE, headers=headers)
    assert client.get("/review/today", headers=doctor()).json()[0]["appointment"] is None
    assert mine(headers)[0]["status"] == "requested"
    mark(row["id"], "accept")
    assert mine(headers)[0]["status"] == "form_sent"
    assert client.get("/review/today", headers=doctor()).json()[0]["appointment"]


def test_withdrawn_consent_hides_a_request():
    headers, row = ask()
    patient(consent=False)
    (request,) = schedule()["requests"]
    assert request["patient"] is None and request["reason"] is None
    assert mark(row["id"], "accept").status_code == 409
    assert mark(row["id"], "reject").status_code == 200


def test_patients_and_doctors_cannot_use_each_others_pages():
    headers = patient()
    assert client.get("/review/schedule", headers=headers).status_code == 403
    assert client.put("/review/schedule/hours", json=HOURS, headers=headers).status_code == 403
    assert client.get("/doctors", headers=doctor()).status_code == 403
    assert client.get("/appointments").status_code == 401


def test_every_step_is_logged(db):
    set_hours()
    row = book(patient()).json()["appointment"]
    schedule()
    mark(row["id"], "cancel")
    with db() as session:
        actions = {event.action for event in session.scalars(select(AuditEvent))}
    assert {"hours.save", "doctor.list", "appointment.book", "appointment.day",
            "appointment.cancel"} <= actions
