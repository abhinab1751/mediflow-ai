import uuid
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from backend.app.main import app
from backend.app.models import AuditEvent, CheckupBooking
from backend.app.services import checkup_service as service
from backend.app.services.appointment_links import clinic_day
from backend.tests.test_appointments import patient
from backend.tests.test_workflow import doctor
from backend.tests.tokens import auth

client = TestClient(app)


def days():
    reply = client.get("/public/checkups/days")  # no login
    assert reply.status_code == 200
    return reply.json()


def book(headers, package="basic", day=0, slot=0, **changes):
    price = client.get("/public/checkups/prices").json().get(package, 1)
    body = {"booking_id": str(uuid.uuid4()), "package": package, "price": price,
            "starts_at": days()[day]["times"][slot]["starts_at"]} | changes
    return client.post("/checkups", json=body, headers=headers)


def mine(headers):
    return client.get("/checkups", headers=headers).json()


def clinic():
    return client.get("/review/checkups", headers=doctor()).json()


def mark(booking_id, step, reason=""):
    return client.post(f"/review/checkups/{booking_id}/{step}", json={"reason": reason},
                       headers=doctor())


def move_to_today(db):
    with db.begin() as session:
        session.scalars(select(CheckupBooking)).one().starts_at = datetime.now(timezone.utc)


def test_the_free_days_are_open_and_follow_the_catalog():
    shown = days()
    assert shown[0]["day"] > clinic_day().isoformat()  # never today: no breakfast before it
    assert [t["time"] for t in shown[0]["times"]] == service.CATALOG["times"]
    assert all(datetime.fromisoformat(d["day"]).weekday() != 6 for d in shown)


def test_book_and_see_it_on_both_sides():
    headers = patient()
    booked = book(headers).json()
    assert (booked["status"], booked["package"]["price"]) == ("booked", 999)
    assert mine(headers) == [booked]
    (row,) = clinic()
    assert (row["id"], row["patient"], row["has_xray"]) == (booked["id"], "patient_a", False)
    assert mine(patient("patient_b")) == []


def test_a_time_is_full_after_four_patients_and_a_cancelled_place_is_free_again():
    first = book(patient("p0")).json()
    for n in range(1, 4):
        assert book(patient(f"p{n}")).status_code == 200
    assert "08:00" not in [t["time"] for t in days()[0]["times"]]
    late = patient("p9")
    assert book(late, starts_at=first["starts_at"]).status_code == 409
    assert client.post(f"/checkups/{first['id']}/cancel", headers=patient("p0")).status_code == 200
    assert book(late, starts_at=first["starts_at"]).status_code == 200


def test_the_database_refuses_the_same_place_twice(db):
    book(patient())
    with db() as session:
        row = session.scalars(select(CheckupBooking)).one()
        session.add(CheckupBooking(id=uuid.uuid4(), patient_id=row.patient_id, place=row.place,
                                   starts_at=row.starts_at, package={}, status="booked"))
        with pytest.raises(IntegrityError):
            session.flush()


def test_a_double_click_books_once_and_only_one_can_be_open():
    headers, booking_id = patient(), str(uuid.uuid4())
    starts_at = days()[0]["times"][0]["starts_at"]
    replies = [book(headers, booking_id=booking_id, starts_at=starts_at) for _ in range(2)]
    assert replies[0].json() == replies[1].json()
    assert book(headers, day=1).status_code == 409
    assert book(patient("patient_b"), booking_id=booking_id).status_code == 404


def test_an_xray_needs_the_pregnancy_answer(db):
    headers = patient()
    assert book(headers, "master").status_code == 422
    refused = book(headers, "master", maybe_pregnant=True)
    assert refused.status_code == 409 and "doctor first" in refused.json()["detail"]
    assert book(headers, "master", maybe_pregnant=False).status_code == 200
    assert clinic()[0]["has_xray"] is True


def test_the_pregnancy_answer_is_not_kept_when_it_is_not_needed(db):
    assert book(patient(), "basic", maybe_pregnant=True).status_code == 200
    with db() as session:
        assert session.scalars(select(CheckupBooking)).one().maybe_pregnant is None


def test_only_the_shown_times_and_packages_can_be_booked():
    headers = patient()
    at = datetime.fromisoformat(days()[0]["times"][0]["starts_at"])
    for wrong in (at + timedelta(minutes=7), at - timedelta(days=30), at + timedelta(days=60)):
        assert book(headers, starts_at=wrong.isoformat()).status_code == 422
    assert book(headers, "gold").status_code == 404


def test_consent_and_a_login_are_needed():
    assert book(patient(consent=False)).status_code == 403
    assert client.post("/checkups", json={}).status_code == 401
    assert client.get("/checkups").status_code == 401
    assert client.get("/review/checkups", headers=patient()).status_code == 403


def test_a_withdrawn_consent_hides_the_name_but_keeps_the_place():
    headers = patient()
    book(headers)
    patient(consent=False)
    assert clinic()[0]["patient"] is None
    assert len(mine(headers)) == 1


def test_the_patient_can_cancel_only_their_own():
    booking_id = book(patient()).json()["id"]
    path = f"/checkups/{booking_id}/cancel"
    assert client.post(path, headers=patient("patient_b")).status_code == 404
    for _ in range(2):
        assert client.post(path, headers=patient()).json()["cancelled_by"] == "patient"
    assert mark(booking_id, "done").status_code == 409


def test_the_clinic_cancels_with_a_reason():
    headers = patient()
    booking_id = book(headers).json()["id"]
    assert mark(booking_id, "cancel", "The lab is closed").status_code == 200
    (row,) = mine(headers)
    assert (row["cancelled_by"], row["clinic_reason"]) == ("clinic", "The lab is closed")
    assert book(headers).status_code == 200


def test_the_clinic_marks_on_the_day_and_can_undo(db):
    booking_id = book(patient()).json()["id"]
    assert mark(booking_id, "done").status_code == 409  # not yet
    move_to_today(db)
    assert mark(booking_id, "done").json()["status"] == "done"
    assert mark(booking_id, "cancel").status_code == 409
    assert mark(booking_id, "booked").json()["status"] == "booked"
    assert mark(booking_id, "no_show").json()["status"] == "no_show"


def test_a_booking_keeps_its_price_and_is_in_the_audit(db):
    headers = patient()
    book(headers)
    client.put("/admin/prices/basic", json={"price": 1}, headers=auth("boss", ("admin",)))
    assert mine(headers)[0]["package"]["price"] == 999
    with db() as session:
        assert "checkup.book" in session.scalars(select(AuditEvent.action)).all()


def test_the_catalog_is_complete():
    assert len(service.PACKAGES) == len(service.CATALOG["packages"])
    for package in service.PACKAGES.values():
        assert set(package) == {"key", "name", "about", "price", "tests", "prep"}
        assert isinstance(package["price"], int) and package["tests"]
    assert [key for key in service.PACKAGES if service.has_radiation(service.PACKAGES[key])] == [
        "master"]
