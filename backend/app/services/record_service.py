"""The newest facts about one patient: visits, notes, medicines and tests. No AI takes part,
except in the text under "approved", which a doctor has checked.

The patient's Overview and the doctor's brief both read them here, so they cannot disagree.
"""

import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from agents.safety.rules import urgent_message
from backend.app.models import (
    Appointment, DoctorHours, DraftSummary, Handover, IntakeRecord, ReviewAction, User, Visit)
from backend.app.services.accounts import audit
from backend.app.services.appointment_links import as_utc, clinic_day
from backend.app.services.appointment_service import appointments_of
from backend.app.services.lab_service import orders_of
from backend.app.services.patient_message_service import shown_to_patient
from backend.app.services.prescription_service import pages_of
from backend.app.services.visit_service import URGENT_CARRY_OVER

UPCOMING = ("requested", "booked", "form_sent")
RECENT = timedelta(days=30)  # how long a finished test, or a missed follow-up, is still shown
MEDICINE = ("name", "strength", "dose", "frequency", "food", "days", "note")


def my_summary(factory: sessionmaker[Session], patient: User) -> dict:
    """A patient always sees their own, also after withdrawing consent."""
    with factory.begin() as session:
        audit(session, patient.id, "summary.mine")
        record, urgent = patient_record(session, patient.id), _urgent_message(session, patient.id)
        return {
            **record,
            "urgent_message": urgent,
            # Nothing may stand beside the emergency advice as if it were just as important.
            "approved": None if urgent else shown_to_patient(session, patient, record),
        }


def patient_record(session: Session, patient_id: uuid.UUID) -> dict:
    return {
        **_facts(session, patient_id),
        # A result says only whether a doctor has read it: never a value on its own.
        "tests": [_test(order) for order in orders_of(session, patient_id)
                  if order["status"] not in ("complete", "cancelled")],
    }


def doctor_record(session: Session, intake: IntakeRecord,
                  flagged: dict[str, list[str]]) -> dict:
    """The caller must check the patient's consent first.

    flagged: the values that each report itself marks as high or low, by report id.
    """
    pages = pages_of(session, intake.patient_id)
    diagnosed = next((p for p in pages if p["diagnosis"] and not p["cancelled"]), None)
    since = (clinic_day() - RECENT).isoformat()
    return {
        **_facts(session, intake.patient_id, before=intake),
        "diagnosis": {"text": diagnosed["diagnosis"], "day": diagnosed["signed_day"]}
        if diagnosed else None,
        "tests": [
            {**_test(order), "flagged_values": [
                value for result in order["results"]
                for value in flagged.get(result["report_id"], [])]}
            for order in orders_of(session, intake.patient_id)
            if order["status"] != "cancelled"
            and (order["status"] != "complete" or order["ordered_day"] >= since)],
    }


def _facts(session: Session, patient_id: uuid.UUID, before: IntakeRecord | None = None) -> dict:
    """before: the form that the doctor has open, which is not a past visit."""
    now, pages = datetime.now(timezone.utc), pages_of(session, patient_id)
    next_visit = _next_visit(session, patient_id)
    last_visit = _last_visit(session, patient_id, before)

    def current(page: dict) -> list[dict]:
        return [m for m in page["medicines"]
                if page["signed_at"] + timedelta(days=m["days"]) > now]

    return {
        "next_visit": next_visit,
        "last_visit": last_visit and {k: v for k, v in last_visit.items() if k != "at"},
        "clinic_note": _clinic_note(session, patient_id),
        "medicines": [
            {**{field: medicine[field] for field in MEDICINE},
             "from_day": page["signed_day"], "doctor": page["doctor"]["full_name"]}
            for page in pages if not page["cancelled"] for medicine in current(page)],
        # The number, not the medicine: a corrected prescription often has the same medicine.
        "cancelled_prescriptions": [
            {"number": page["number"], "day": page["signed_day"], "reason": page["cancel_reason"]}
            for page in pages if page["cancelled"] and current(page)],
        "follow_up": None if next_visit else _follow_up(pages, last_visit, now),
    }


def _next_visit(session: Session, patient_id: uuid.UUID) -> dict | None:
    today = clinic_day().isoformat()
    for row in appointments_of(session, patient_id):  # the earliest one first
        if row["status"] in UPCOMING and row["day"] >= today:
            return {k: row[k] for k in ("doctor", "speciality", "day", "time", "status")}
    return None


def _last_visit(session: Session, patient_id: uuid.UUID,
                before: IntakeRecord | None) -> dict | None:
    """The last time a doctor saw the patient, with a form or only with an appointment."""
    visits = (select(Visit.called_at, User.name, IntakeRecord.main_concern)
              .join(IntakeRecord, IntakeRecord.id == Visit.intake_id)
              .join(User, User.id == Visit.called_by)
              .where(IntakeRecord.patient_id == patient_id)
              .order_by(Visit.called_at.desc()).limit(1))
    if before:
        visits = visits.where(IntakeRecord.id != before.id,
                              IntakeRecord.submitted_at <= before.submitted_at)
    booked = (select(Appointment.starts_at, DoctorHours.display_name, Appointment.reason)
              .join(DoctorHours, DoctorHours.doctor_id == Appointment.doctor_id)
              .where(Appointment.patient_id == patient_id, Appointment.status == "done")
              .order_by(Appointment.starts_at.desc()).limit(1))
    found = [(as_utc(at), doctor, reason) for query in (visits, booked)
             for at, doctor, reason in session.execute(query)]
    if not found:
        return None
    at, doctor, reason = max(found)
    return {"at": at, "day": clinic_day(at).isoformat(), "doctor": doctor, "reason": reason}


def _clinic_note(session: Session, patient_id: uuid.UUID) -> dict | None:
    """The newest note written for the patient. The internal comment is never read here."""
    row = session.execute(
        select(ReviewAction.patient_note, ReviewAction.created_at)
        .join(DraftSummary, DraftSummary.id == ReviewAction.draft_id)
        .join(IntakeRecord, IntakeRecord.id == DraftSummary.intake_id)
        .where(IntakeRecord.patient_id == patient_id, ReviewAction.patient_note.is_not(None))
        .order_by(ReviewAction.id.desc()).limit(1)).first()
    return {"text": row[0], "day": clinic_day(as_utc(row[1])).isoformat()} if row else None


def _follow_up(pages: list[dict], last_visit: dict | None, now: datetime) -> dict | None:
    """"Come back after 7 days", until the patient was seen again."""
    page = next((p for p in pages if not p["cancelled"]), None)
    if page is None or not page["follow_up_days"]:
        return None
    due = page["signed_at"] + timedelta(days=page["follow_up_days"])
    if due + RECENT < now or last_visit and last_visit["at"] > page["signed_at"]:
        return None
    return {"days": page["follow_up_days"], "from_day": page["signed_day"],
            "doctor": page["doctor"]["full_name"]}


def _test(order: dict) -> dict:
    return {
        "order_id": order["id"],
        "names": [test["name"] for test in order["tests"]],
        "status": order["status"],
        "late": order["late"],
        # Only the newest result counts: a later one answers an earlier question.
        "question": [r["status"] for r in order["results"]][-1:] == ["needs_clarification"],
        "due_day": order["due_day"],
        "ordered_day": order["ordered_day"],
        "lab": order["lab"]["name"] if order["lab"] else None,
        "doctor": order["doctor"]["full_name"],
    }


def _urgent_message(session: Session, patient_id: uuid.UUID) -> str | None:
    """The emergency advice, while an urgent form still waits for a doctor or the hospital."""
    flags = session.scalar(
        select(IntakeRecord.flags)
        .outerjoin(Visit, Visit.intake_id == IntakeRecord.id)
        .outerjoin(Handover, Handover.intake_id == IntakeRecord.id)
        .where(IntakeRecord.patient_id == patient_id, IntakeRecord.escalated.is_(True),
               IntakeRecord.submitted_at >= datetime.now(timezone.utc) - URGENT_CARRY_OVER,
               Visit.called_at.is_(None), Visit.done_at.is_(None), Handover.arrived_at.is_(None))
        .order_by(IntakeRecord.submitted_at.desc()).limit(1))
    return urgent_message(flags) if flags is not None else None
