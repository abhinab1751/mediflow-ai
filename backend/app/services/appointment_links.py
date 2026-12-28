"""The clinic's clock, and which form belongs to which appointment."""

import uuid
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.app.core.config import get_settings
from backend.app.models import Appointment, DoctorHours, IntakeRecord, VideoCall

VIDEO_OPENS = timedelta(minutes=15)  # before the appointment
VIDEO_CLOSES = timedelta(hours=2)  # after its end, because a doctor can be late
VIDEO_STATUS = ("booked", "form_sent", "with_doctor")
HERE = timedelta(seconds=30)  # an open video page reports itself every few seconds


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


def video_open(appointment: Appointment, status: str) -> bool:
    """Can the video room be entered now? The status comes from progress_of."""
    starts_at = as_utc(appointment.starts_at)
    ends_at = starts_at + timedelta(minutes=appointment.minutes)
    return (appointment.video and status in VIDEO_STATUS
            and starts_at - VIDEO_OPENS <= datetime.now(timezone.utc) < ends_at + VIDEO_CLOSES)


def patients_in_room(session: Session, appointment_ids: list[uuid.UUID]) -> set[uuid.UUID]:
    """The appointments whose patient is in the video room at this moment."""
    return set(session.scalars(select(VideoCall.appointment_id).where(
        VideoCall.appointment_id.in_(appointment_ids), VideoCall.patient_entry.is_not(None),
        VideoCall.patient_seen_at > datetime.now(timezone.utc) - HERE)))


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
            "video": appointment.video,
            "row": appointment,
        }
        for appointment, doctor in rows if appointment.id in forms
    }
