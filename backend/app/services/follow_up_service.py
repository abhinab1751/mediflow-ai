"""Visits that a doctor asked for with "Come back after N days" and that nobody has booked yet.

agents/follow_up decides when and which times. This file reads the records. Nothing is booked
until the patient or reception chooses a time, and that booking follows the usual rules.
"""

import uuid
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from agents.follow_up.agent import ENDS_AFTER, Plan, choose_times, plan
from backend.app.models import (
    Appointment, DoctorHours, FollowUpCall, IntakeRecord, Prescription, User, Visit)
from backend.app.services.accounts import audit, has_consent
from backend.app.services.appointment_links import as_utc, clinic_day, clock
from backend.app.services.appointment_service import BOOKING_DAYS, _free, _taken, progress_of

MOST_DAYS = 180  # the longest a doctor can ask for


@dataclass(frozen=True)
class FollowUp:
    id: uuid.UUID  # of the prescription
    patient_id: uuid.UUID
    doctor_id: uuid.UUID
    doctor: str
    signed_at: datetime
    asked_day: date
    days: int
    plan: Plan
    missed: bool  # booked, but did not come: that is on reception's list of missed visits
    called: bool


def _seen_again(session: Session, pages: list[Prescription]) -> set[uuid.UUID]:
    """The doctor called the patient in again with a later form."""
    calls = session.execute(
        select(IntakeRecord.patient_id, Visit.called_by, Visit.called_at, IntakeRecord.id)
        .join(IntakeRecord, IntakeRecord.id == Visit.intake_id)
        .where(IntakeRecord.patient_id.in_({page.patient_id for page in pages}),
               Visit.called_at.is_not(None))).all()
    return {page.id for page in pages for patient_id, doctor_id, called_at, intake_id in calls
            if (patient_id, doctor_id) == (page.patient_id, page.doctor_id)
            and intake_id != page.intake_id and as_utc(called_at) > as_utc(page.signed_at)}


def _booked_again(session: Session,
                  pages: list[Prescription]) -> tuple[set[uuid.UUID], set[uuid.UUID]]:
    """Which have a later appointment with the same doctor, and which missed that appointment."""
    rows = list(session.scalars(select(Appointment).where(
        Appointment.patient_id.in_({page.patient_id for page in pages}),
        Appointment.status != "cancelled")))
    progress, booked, missed = progress_of(session, rows), set(), set()
    for page in pages:
        for row in rows:
            if ((row.patient_id, row.doctor_id) != (page.patient_id, page.doctor_id)
                    or clinic_day(as_utc(row.starts_at)) <= clinic_day(as_utc(page.signed_at))):
                continue
            status = progress[row.id]["status"]
            if status == "no_show":
                missed.add(page.id)
            elif status != "expired":  # a request that nobody answered books nothing
                booked.add(page.id)
    return booked, missed


def not_booked(session: Session, patient_id: uuid.UUID | None = None) -> list[FollowUp]:
    """Everything still open, also what is not offered yet. The soonest day comes first."""
    today = clinic_day()
    since = datetime.now(timezone.utc) - timedelta(days=MOST_DAYS + 1) - ENDS_AFTER
    query = (select(Prescription).where(Prescription.cancelled_at.is_(None),
                                        Prescription.signed_at > since)
             .order_by(Prescription.signed_at))
    if patient_id:
        query = query.where(Prescription.patient_id == patient_id)
    # A doctor's newest wish replaces the earlier ones.
    newest = {(page.patient_id, page.doctor_id): page for page in session.scalars(query)
              if page.content.get("follow_up_days")}
    agreed = {found: has_consent(session, found) for found in {key[0] for key in newest}}
    pages = [page for page in newest.values() if agreed[page.patient_id]]
    booked, missed = _booked_again(session, pages)
    closed = booked | _seen_again(session, pages)
    ids = [page.id for page in pages]
    called = set(session.scalars(select(FollowUpCall.prescription_id).where(
        FollowUpCall.prescription_id.in_(ids))))
    accounts = set(session.scalars(select(User.id).where(
        User.id.in_([page.patient_id for page in pages]), User.oidc_subject.is_not(None))))
    found = []
    for page in pages:
        signed_at, days = as_utc(page.signed_at), page.content["follow_up_days"]
        asked = clinic_day(signed_at)
        dates = plan(asked, days, page.patient_id in accounts)
        if page.id not in closed and today <= dates.last_day:
            found.append(FollowUp(page.id, page.patient_id, page.doctor_id,
                                  page.content["doctor"]["full_name"], signed_at, asked, days,
                                  dates, page.id in missed, page.id in called))
    return sorted(found, key=lambda row: row.plan.due_day)


def free_days(session: Session) -> Callable[[uuid.UUID], list[tuple[date, list[dict]]]]:
    """What patients can book online with one doctor. Each doctor is looked up only once."""
    known: dict[uuid.UUID, list[tuple[date, list[dict]]]] = {}
    first = clinic_day()
    days = [first + timedelta(days=n) for n in range(BOOKING_DAYS)]

    def of_doctor(doctor_id: uuid.UUID) -> list[tuple[date, list[dict]]]:
        if doctor_id not in known:
            doctor, hours = session.get(User, doctor_id), session.get(DoctorHours, doctor_id)
            works = hours and doctor.is_active and doctor.role == "clinician"
            taken = _taken(session, [doctor_id], first, days[-1])[doctor_id] if works else []
            known[doctor_id] = [
                (day, [{"starts_at": at, "day": day.isoformat(), "time": clock(at)}
                       for at in _free(hours, day, taken)]) for day in days] if works else []
        return known[doctor_id]

    return of_doctor


def to_call(session: Session) -> list[FollowUp]:
    """For reception: the patient did not book in time, or has no way to book online."""
    today, free = clinic_day(), free_days(session)
    return [row for row in not_booked(session)
            if row.plan.offer_day <= today and not row.missed and not row.called
            and (row.plan.call_day <= today
                 or not choose_times(free(row.doctor_id), row.plan.due_day, clock(row.signed_at)))]


def my_follow_ups(factory: sessionmaker[Session], patient: User) -> list[dict]:
    """The offer to one patient: whom to see again, and up to three free times."""
    today = clinic_day()
    with factory.begin() as session:
        audit(session, patient.id, "follow_up.mine")
        rows = [row for row in not_booked(session, patient.id) if row.plan.offer_day <= today]
        if not rows:
            return []
        busy = {clinic_day(as_utc(at)) for at in session.scalars(select(Appointment.starts_at).where(
            Appointment.patient_id == patient.id,
            Appointment.status.in_(("requested", "booked"))))}
        free, offers = free_days(session), []
        for row in rows:
            hours = session.get(DoctorHours, row.doctor_id)
            offers.append({
                "id": str(row.id),
                "doctor_id": str(row.doctor_id),
                "doctor": row.doctor,
                "days": row.days,
                "asked_day": row.asked_day.isoformat(),
                "due_day": row.plan.due_day.isoformat(),
                # The doctor reads this with the booking. It says nothing about the illness.
                "reason": f"Follow-up visit, {row.days} days after {row.asked_day:%d %b %Y}",
                "needs_answer": not (hours and hours.auto_confirm),
                "times": choose_times(free(row.doctor_id), row.plan.due_day,
                                      clock(row.signed_at), busy),
            })
        return offers
