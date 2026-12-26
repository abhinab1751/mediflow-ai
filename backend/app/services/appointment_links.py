"""The clinic's clock, and which form belongs to which appointment."""

import uuid
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.app.core.config import get_settings
from backend.app.models import Appointment, DoctorHours, IntakeRecord


def clinic_zone() -> ZoneInfo:
    return ZoneInfo(get_settings().clinic_timezone)


def clinic_day(at: datetime | None = None) -> date:
    return (at or datetime.now(timezone.utc)).astimezone(clinic_zone()).date()


def day_start(day: date) -> datetime:
    return datetime.combine(day, time.min, clinic_zone()).astimezone(timezone.utc)


def as_utc(at: datetime) -> datetime:
    """The test database gives times back without a time zone. They are always UTC."""
    return at.replace(tzinfo=timezone.utc) if at.tzinfo is None else at.astimezone(timezone.utc)


def clock(at: datetime) -> str:
    return as_utc(at).astimezone(clinic_zone()).strftime("%H:%M")


def first_forms(session: Session, appointments: list[Appointment]) -> dict[uuid.UUID, uuid.UUID]:
    """The first form a patient sent on the day of the appointment, after booking it."""
    rows = session.execute(
        select(Appointment.id, Appointment.starts_at, IntakeRecord.id, IntakeRecord.submitted_at)
        .join(IntakeRecord, IntakeRecord.patient_id == Appointment.patient_id)
        .where(Appointment.id.in_([row.id for row in appointments]),
               IntakeRecord.submitted_at >= Appointment.created_at)
        .order_by(IntakeRecord.submitted_at))
    forms: dict[uuid.UUID, uuid.UUID] = {}
    for appointment_id, starts_at, intake_id, submitted_at in rows:
        if clinic_day(as_utc(submitted_at)) == clinic_day(as_utc(starts_at)):
            forms.setdefault(appointment_id, intake_id)
    return forms


def booked_times(session: Session, intakes: list[IntakeRecord]) -> dict[uuid.UUID, dict]:
    """The appointment that each form belongs to. Walk-in patients are left out."""
    if not intakes:
        return {}
    days = [clinic_day(as_utc(intake.submitted_at)) for intake in intakes]
    rows = session.execute(
        select(Appointment, DoctorHours.display_name)
        .join(DoctorHours, DoctorHours.doctor_id == Appointment.doctor_id)
        .where(Appointment.patient_id.in_([intake.patient_id for intake in intakes]),
               Appointment.status.in_(("booked", "no_show")),
               Appointment.starts_at >= day_start(min(days)),
               Appointment.starts_at < day_start(max(days) + timedelta(days=1)))).all()
    forms = first_forms(session, [appointment for appointment, _ in rows])
    return {
        forms[appointment.id]: {
            "starts_at": as_utc(appointment.starts_at),
            "time": clock(appointment.starts_at),
            "doctor": doctor,
        }
        for appointment, doctor in rows if appointment.id in forms
    }
