"""The visit of a patient without an account. The doctor fills in the form with the patient.

The same fixed rules look for urgent signs. No AI is asked: the patient's yes at reception does
not cover it.
"""

import uuid

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

from agents.safety.rules import check_safety
from backend.app.models import Appointment, DeskPatient, Handover, IntakeRecord, User
from backend.app.schemas.desk_visit import DeskVisitIn
from backend.app.services.accounts import audit, has_consent
from backend.app.services.appointment_links import as_utc, clinic_day
from backend.app.services.appointment_service import NOT_FOUND, _locked, progress_of
from backend.app.services.handover_service import open_handover
from backend.app.services.visit_service import give_token, move


def _problem(session: Session, doctor: User, row: Appointment | None) -> tuple[int, str] | None:
    if row is None or row.doctor_id != doctor.id:
        return NOT_FOUND
    if session.get(DeskPatient, row.patient_id) is None:
        return 409, "This patient has an account. Please ask them to send the health form."
    if not has_consent(session, row.patient_id):
        return 409, "The patient has withdrawn consent, so this visit cannot be started."
    if row.status not in ("booked", "no_show"):
        return 409, "This appointment is closed. Press Undo first, or ask reception to book again."
    if clinic_day(as_utc(row.starts_at)) != clinic_day():
        return 409, "You can start this visit only on the day of the appointment."
    return None


def last_answers(factory: sessionmaker[Session], doctor: User,
                 appointment_id: uuid.UUID) -> dict:
    """What a doctor wrote at the patient's last visit, to compare with today's answers."""
    last = None
    with factory.begin() as session:
        row = session.get(Appointment, appointment_id)
        problem = _problem(session, doctor, row)
        if not problem:
            last = session.scalars(
                select(IntakeRecord).where(IntakeRecord.patient_id == row.patient_id,
                                           IntakeRecord.entered_by.is_not(None))
                .order_by(IntakeRecord.submitted_at.desc()).limit(1)).first()
        audit(session, doctor.id, "desk_visit.open", appointment_id,
              "denied" if problem else "ok")
        result = {"last": {**last.asked, "age_years": last.age_years,
                           "day": clinic_day(as_utc(last.submitted_at)).isoformat()}
                  if last else None}
    if problem:
        raise HTTPException(*problem)
    return result


def start(factory: sessionmaker[Session], doctor: User, appointment_id: uuid.UUID,
          data: DeskVisitIn) -> dict:
    """Saves the form and calls the patient in. A double click opens the same visit again."""
    safety, new_id = check_safety(data), uuid.uuid4()
    intake_id = new_id
    with factory.begin() as session:
        row = _locked(session, appointment_id)
        if problem := _problem(session, doctor, row):
            pass
        elif started := progress_of(session, [row])[row.id]["intake_id"]:
            intake_id = uuid.UUID(started)
        else:
            # Waits for reception, who may be ending the consent at this moment.
            session.scalar(select(User).where(User.id == row.patient_id)
                           .with_for_update(key_share=True))
            if has_consent(session, row.patient_id):
                _save(session, doctor, row.patient_id, new_id, data, safety)
            else:
                problem = (409, "The patient has withdrawn consent.")
        audit(session, doctor.id, "desk_visit.start", intake_id, "denied" if problem else "ok")
    if problem:
        raise HTTPException(*problem)
    if intake_id == new_id:
        give_token(factory, new_id)
        try:
            move(factory, doctor, new_id, "call")
        except HTTPException:
            pass  # the form is saved, and the brief then shows Call in
    return {"intake_id": str(intake_id), **safety}


def _save(session: Session, doctor: User, patient_id: uuid.UUID, intake_id: uuid.UUID,
          data: DeskVisitIn, safety: dict) -> None:
    session.add(IntakeRecord(
        id=intake_id, patient_id=patient_id, age_years=data.age_years,
        main_concern=data.main_concern, duration_days=data.duration_days,
        warning_signs=[sign.value for sign in data.warning_signs],
        pregnancy_status=data.pregnancy_status, flags=safety["flags"],
        escalated=safety["escalate"], rules_version=safety["rules_version"],
        entered_by=doctor.id,
        asked={"allergies": data.allergies, "medicines": data.medicines,
               "conditions": data.conditions}))
    session.flush()
    if safety["escalate"]:
        open_handover(session, intake_id)
        session.flush()
        # The patient is already in the room, so nobody has to wait for them.
        note = session.scalar(select(Handover).where(Handover.intake_id == intake_id))
        note.seen_at = note.arrived_at = func.now()
        note.seen_by = note.arrived_by = doctor.id
