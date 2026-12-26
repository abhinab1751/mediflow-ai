"""Handover notes: created with an urgent intake, then marked seen and arrived by staff."""

import uuid

from fastapi import HTTPException
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session, sessionmaker

from agents.care_coordination.handover import build_note
from backend.app.models import Handover, IntakeRecord, User
from backend.app.services.accounts import audit, has_consent


def open_handover(session: Session, intake_id: uuid.UUID) -> None:
    """Called in the same transaction that saves an urgent intake."""
    if session.scalar(select(Handover.id).where(Handover.intake_id == intake_id)) is None:
        session.add(Handover(id=uuid.uuid4(), intake_id=intake_id))
        audit(session, None, "handover.create", intake_id)


def view(row: Handover, intake: IntakeRecord) -> dict:
    status = "arrived" if row.arrived_at else "seen" if row.seen_at else "waiting"
    ai_signs = [item["sign"] for item in (intake.ai_safety or {}).get("signs", [])]
    return {
        "handover_id": str(row.id),
        "intake_id": str(intake.id),
        "status": status,
        "sent_at": row.created_at,
        "seen_at": row.seen_at,
        "arrived_at": row.arrived_at,
        "facts_added_at": row.facts_added_at,
        "facts_added_after_seen": bool(
            row.seen_at and row.facts_added_at and row.facts_added_at > row.seen_at),
        "note": build_note(
            age_years=intake.age_years, duration_days=intake.duration_days,
            main_concern=intake.main_concern, flags=intake.flags, ticked=intake.warning_signs,
            ai_signs=ai_signs, pregnancy_status=intake.pregnancy_status,
            weeks_pregnant=row.weeks_pregnant, days_since_birth=row.days_since_birth,
            started=row.started),
    }


def _own(session: Session, patient: User, intake_id: uuid.UUID):
    row = session.execute(
        select(Handover, IntakeRecord).join(IntakeRecord, IntakeRecord.id == Handover.intake_id)
        .where(Handover.intake_id == intake_id, IntakeRecord.patient_id == patient.id)).first()
    return row or (None, None)


def patient_handover(factory: sessionmaker[Session], patient: User, intake_id: uuid.UUID) -> dict:
    with factory.begin() as session:
        row, intake = _own(session, patient, intake_id)
        audit(session, patient.id, "handover.read", intake_id, "ok" if row else "denied")
        data = view(row, intake) if row else None
    if data is None:
        raise HTTPException(404, "No handover note was sent for this intake.")
    return data


def add_facts(factory: sessionmaker[Session], patient: User, intake_id: uuid.UUID,
              facts: dict) -> dict:
    problem, data = None, None
    with factory.begin() as session:
        row, intake = _own(session, patient, intake_id)
        if row is None:
            problem = (404, "No handover note was sent for this intake.")
        elif not has_consent(session, patient.id):
            problem = (403, "Consent is required.")
        else:
            for name, value in facts.items():
                setattr(row, name, value)
            row.facts_added_at = func.now()
            session.flush()
            session.refresh(row)
            data = view(row, intake)
        audit(session, patient.id, "handover.add_facts", intake_id, "denied" if problem else "ok")
    if problem:
        raise HTTPException(*problem)
    return data


def incoming(factory: sessionmaker[Session], clinician: User) -> list[dict]:
    """Notes nobody has opened come first, then the oldest ones."""
    with factory.begin() as session:
        rows = session.execute(
            select(Handover, IntakeRecord, User.username)
            .join(IntakeRecord, IntakeRecord.id == Handover.intake_id)
            .join(User, User.id == IntakeRecord.patient_id)
            .order_by(Handover.created_at)).all()
        audit(session, clinician.id, "handover.list")
        notes = [{**view(row, intake), "patient": name} for row, intake, name in rows
                 if has_consent(session, intake.patient_id)]
    order = {"waiting": 0, "seen": 1, "arrived": 2}
    return sorted(notes, key=lambda note: order[note["status"]])


def mark(factory: sessionmaker[Session], clinician: User, handover_id: uuid.UUID,
         step: str) -> dict:
    """step is seen or arrived. Doing it twice keeps the first time and name."""
    problem, data = None, None
    with factory.begin() as session:
        row = session.get(Handover, handover_id)
        intake = session.get(IntakeRecord, row.intake_id) if row else None
        if row is None:
            problem = (404, "Not found.")
        elif not has_consent(session, intake.patient_id):
            problem = (409, "The patient has withdrawn consent, so this note cannot be used.")
        else:
            # A patient who arrived was also seen, so "arrived" fills in both.
            for name in ("seen", "arrived") if step == "arrived" else ("seen",):
                session.execute(
                    update(Handover)
                    .where(Handover.id == handover_id, getattr(Handover, f"{name}_at").is_(None))
                    .values({f"{name}_at": func.now(), f"{name}_by": clinician.id}))
            session.refresh(row)
            data = view(row, intake)
        audit(session, clinician.id, f"handover.{step}", handover_id, "denied" if problem else "ok")
    if problem:
        raise HTTPException(*problem)
    return data
