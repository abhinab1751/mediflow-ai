"""Health check-up packages: free places, booking, and the clinic's list. No AI takes part."""

import json
import uuid
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, sessionmaker

from agents.safety.radiation import check_tests
from backend.app.models import CheckupBooking, CheckupPrice, User
from backend.app.services import payment_service
from backend.app.services.accounts import audit, has_consent
from backend.app.services.appointment_links import (
    as_utc, clinic_day, clinic_zone, clock, day_start)

# The web app reads this same file. Its prices count only until an admin changes them.
CATALOG = json.loads((Path(__file__).parents[1] / "catalog/checkups.json")
                     .read_text(encoding="utf-8"))
PACKAGES = {package["key"]: package for package in CATALOG["packages"]}
BOOKING_DAYS = 14  # from tomorrow, because most check-ups need an empty stomach
SHOWN_DAYS_BACK = 7  # on the clinic's list
NOT_FOUND = (404, "Not found.")
TAKEN = (409, "This time is now full. Please choose another one.")
PREGNANT = (409, "This check-up has an X-ray, which can harm an unborn baby, so it cannot be "
                 "booked here. Please book a visit with a doctor first.")


def has_radiation(package: dict) -> bool:
    return bool(check_tests(package["tests"], age_years=0, pregnancy_status="pregnant"))


def newest_prices(session: Session) -> dict[str, CheckupPrice]:
    """The last change of each package. A package that was never changed is not in it."""
    newest = select(func.max(CheckupPrice.id)).group_by(CheckupPrice.package)
    return {row.package: row for row in session.scalars(
        select(CheckupPrice).where(CheckupPrice.id.in_(newest)))}


def prices_now(session: Session) -> dict[str, int]:
    changed = newest_prices(session)
    return {key: changed[key].price if key in changed else package["price"]
            for key, package in PACKAGES.items()}


def prices(factory: sessionmaker[Session]) -> dict[str, int]:
    with factory.begin() as session:
        return prices_now(session)


def _open_days() -> list[date]:
    first = clinic_day() + timedelta(days=1)
    days = [first + timedelta(days=n) for n in range(BOOKING_DAYS)]
    return [day for day in days if day.weekday() in CATALOG["weekdays"]]


def _times(day: date) -> list[datetime]:
    return [datetime.combine(day, time.fromisoformat(at), clinic_zone()).astimezone(timezone.utc)
            for at in CATALOG["times"]]


def _taken(session: Session, first: date, last: date) -> dict[datetime, set[int]]:
    taken: dict[datetime, set[int]] = {}
    for starts_at, place in session.execute(
            select(CheckupBooking.starts_at, CheckupBooking.place)
            .where(CheckupBooking.status != "cancelled",
                   CheckupBooking.starts_at >= day_start(first),
                   CheckupBooking.starts_at < day_start(last + timedelta(days=1)))):
        taken.setdefault(as_utc(starts_at), set()).add(place)
    return taken


def _free_place(taken: set[int]) -> int | None:
    return next((n for n in range(1, CATALOG["places_per_time"] + 1) if n not in taken), None)


def free_days(factory: sessionmaker[Session]) -> list[dict]:
    days = _open_days()
    with factory.begin() as session:
        taken = _taken(session, days[0], days[-1])
    return [{"day": day.isoformat(),
             "times": [{"starts_at": at, "time": clock(at)} for at in _times(day)
                       if _free_place(taken.get(at, set()))]}
            for day in days]


def _view(session: Session, row: CheckupBooking) -> dict:
    at = as_utc(row.starts_at)
    past = row.status == "booked" and clinic_day(at) < clinic_day()
    return {
        "id": str(row.id),
        "package": row.package,
        "day": clinic_day(at).isoformat(),
        "time": clock(at),
        "starts_at": at,
        "status": "past" if past else row.status,
        "cancelled_by": row.cancelled_by,
        "clinic_reason": row.clinic_reason,
        "can_cancel": row.status == "booked" and at > datetime.now(timezone.utc),
        **payment_service.fields(session, row),
    }


def mine(factory: sessionmaker[Session], patient: User) -> list[dict]:
    """A patient always sees their own, also after withdrawing consent."""
    with factory.begin() as session:
        audit(session, patient.id, "checkup.mine")
        return [_view(session, row) for row in session.scalars(
            select(CheckupBooking).where(CheckupBooking.patient_id == patient.id)
            .order_by(CheckupBooking.starts_at))]


def book(factory: sessionmaker[Session], patient: User, booking_id: uuid.UUID, key: str,
         starts_at: datetime, maybe_pregnant: bool | None, price: int) -> dict:
    problem, result = TAKEN, None
    for _attempt in range(3):  # someone else may take the same place at the same moment
        try:
            with factory.begin() as session:
                problem, row = _book(session, patient, booking_id, key, as_utc(starts_at),
                                     maybe_pregnant, price)
                audit(session, patient.id, "checkup.book", booking_id,
                      "denied" if problem else "ok")
                result = _view(session, row) if row else None
            break
        except IntegrityError:
            problem = TAKEN
    if problem:
        raise HTTPException(*problem)
    return result


def _book(session: Session, patient: User, booking_id: uuid.UUID, key: str, starts_at: datetime,
          maybe_pregnant: bool | None, price: int) -> tuple[tuple[int, str] | None, CheckupBooking | None]:
    if not has_consent(session, patient.id):
        return (403, "Consent is required. You can give it under Privacy & consent."), None
    # Bookings by the same patient wait for each other here.
    session.scalar(select(User).where(User.id == patient.id).with_for_update(key_share=True))
    row = session.get(CheckupBooking, booking_id)
    if row:  # a double click
        return (None, row) if row.patient_id == patient.id else (NOT_FOUND, None)
    package = PACKAGES.get(key)
    if package is None:
        return (404, "This check-up is no longer offered."), None
    package = {**package, "price": prices_now(session)[key]}
    if price != package["price"]:
        return (409, f"The price is now ₹{package['price']}. Please check it and book again."), None
    if has_radiation(package):
        if maybe_pregnant is None:
            return (422, "Please answer the question about pregnancy."), None
        if maybe_pregnant:
            return PREGNANT, None
    else:
        maybe_pregnant = None  # not needed, so it is not kept
    day = clinic_day(starts_at)
    if day not in _open_days() or starts_at not in _times(day):
        return (422, "Please choose one of the times shown."), None
    if session.scalars(select(CheckupBooking.id).where(
            CheckupBooking.patient_id == patient.id, CheckupBooking.status == "booked",
            CheckupBooking.starts_at > datetime.now(timezone.utc)).limit(1)).first():
        return (409, "You already have a check-up booked. Cancel it first to change it."), None
    place = _free_place(_taken(session, day, day).get(starts_at, set()))
    if place is None:
        return TAKEN, None
    row = CheckupBooking(id=booking_id, patient_id=patient.id, starts_at=starts_at, place=place,
                         package=package, maybe_pregnant=maybe_pregnant, status="booked")
    session.add(row)
    session.flush()
    return None, row


def _locked(session: Session, booking_id: uuid.UUID) -> CheckupBooking | None:
    return session.scalar(
        select(CheckupBooking).where(CheckupBooking.id == booking_id).with_for_update())


def cancel_mine(factory: sessionmaker[Session], patient: User, booking_id: uuid.UUID) -> dict:
    problem, result = None, None
    with factory.begin() as session:
        row = _locked(session, booking_id)
        if row is None or row.patient_id != patient.id:
            problem = NOT_FOUND
        elif row.status != "cancelled":  # a double click is fine
            if not _view(session, row)["can_cancel"]:
                problem = (409, "This check-up can no longer be cancelled here. "
                                "Please call the clinic.")
            else:
                row.status, row.cancelled_by = "cancelled", "patient"
                payment_service.after_cancel(session, booking_id)
        if not problem:
            result = _view(session, row)
        audit(session, patient.id, "checkup.cancel", booking_id, "denied" if problem else "ok")
    if problem:
        raise HTTPException(*problem)
    return result


def _clinic_view(session: Session, row: CheckupBooking, name: str) -> dict:
    """The place stays taken, but a withdrawn consent hides who the patient is."""
    shown = has_consent(session, row.patient_id)
    return {**_view(session, row), "patient": name if shown else None,
            "has_xray": has_radiation(row.package),
            "today": clinic_day(as_utc(row.starts_at)) == clinic_day()}


def clinic_list(factory: sessionmaker[Session], clinician: User) -> list[dict]:
    """Every check-up from last week on, for all doctors of the clinic."""
    first = clinic_day() - timedelta(days=SHOWN_DAYS_BACK)
    with factory.begin() as session:
        audit(session, clinician.id, "checkup.list")
        rows = session.execute(
            select(CheckupBooking, User.name).join(User, User.id == CheckupBooking.patient_id)
            .where(CheckupBooking.starts_at >= day_start(first))
            .order_by(CheckupBooking.starts_at, CheckupBooking.place)).all()
        return [_clinic_view(session, row, name) for row, name in rows]


def mark(factory: sessionmaker[Session], clinician: User, booking_id: uuid.UUID, step: str,
         reason: str) -> dict:
    """step is done, no_show or cancel. "booked" undoes a wrong click on the first two."""
    problem, result = None, None
    with factory.begin() as session:
        row = _locked(session, booking_id)
        if row is None:
            problem = NOT_FOUND
        elif row.status == "cancelled":
            problem = None if step == "cancel" else (409, "This check-up was cancelled.")
        elif step == "cancel":
            if row.status != "booked":
                problem = (409, "This check-up is already marked. Undo that first.")
            else:
                row.status, row.cancelled_by = "cancelled", "clinic"
                row.clinic_reason = reason or None
                payment_service.after_cancel(session, booking_id)
        elif clinic_day(as_utc(row.starts_at)) > clinic_day():
            problem = (409, "The day of this check-up has not come yet.")
        else:
            row.status = step
        if not problem:
            session.flush()
            result = _clinic_view(session, row, session.get(User, row.patient_id).name)
        audit(session, clinician.id, f"checkup.{step}", booking_id, "denied" if problem else "ok")
    if problem:
        raise HTTPException(*problem)
    return result
