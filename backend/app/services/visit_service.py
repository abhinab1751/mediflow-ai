"""Today's patients: token numbers, and Waiting / With doctor / Done."""

import logging
import uuid
from datetime import date, datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy import func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, sessionmaker

from backend.app.models import DraftSummary, Handover, IntakeRecord, Prescriber, User, Visit
from backend.app.services.accounts import audit, has_consent
from backend.app.services.appointment_links import (
    as_utc, booked_times, clinic_day, day_start, patients_in_room, video_open)

logger = logging.getLogger(__name__)
TOKEN_ATTEMPTS = 20
# An urgent patient nobody finished must not disappear when the date changes.
URGENT_CARRY_OVER = timedelta(hours=24)


def give_token(factory: sessionmaker[Session], intake_id: uuid.UUID) -> None:
    """Never raises: an intake is already saved, and must stay saved without a token."""
    day = clinic_day()
    try:
        for _attempt in range(TOKEN_ATTEMPTS):
            try:
                with factory.begin() as session:
                    if session.scalar(select(Visit.id).where(Visit.intake_id == intake_id)):
                        return
                    last = session.scalar(
                        select(func.max(Visit.token)).where(Visit.visit_day == day))
                    session.add(Visit(id=uuid.uuid4(), intake_id=intake_id, visit_day=day,
                                      token=(last or 0) + 1))
                return
            except IntegrityError:
                continue  # someone else took this number at the same moment
        logger.error("no token given: too many tries")
    except Exception as exc:
        logger.error("no token given: %s", type(exc).__name__)


def visit_status(visit: Visit | None) -> str:
    if visit is None or visit.called_at is None and visit.done_at is None:
        return "waiting"
    return "done" if visit.done_at else "with_doctor"


def patient_visits(session: Session, intake_ids: list[uuid.UUID]) -> dict[uuid.UUID, dict]:
    """What a patient may see about today's visit: the number, the status and the arrival."""
    rows = session.execute(
        select(Visit, Handover.arrived_at)
        .outerjoin(Handover, Handover.intake_id == Visit.intake_id)
        .where(Visit.intake_id.in_(intake_ids), Visit.visit_day == clinic_day()))
    return {visit.intake_id: {"token": visit.token, "status": visit_status(visit),
                              "arrived": arrived_at is not None}
            for visit, arrived_at in rows}


def _order(row: dict) -> tuple:
    if row["status"] == "done":
        group = 3
    elif row["status"] == "with_doctor":
        group = 1
    else:
        group = 0 if row["urgent"] else 2
    return group, row["waiting_since"]


def ai_check(intake: IntakeRecord) -> str:
    """not_needed | not_used | clear | alert | unavailable. A missing result is never shown as clear."""
    if intake.ai_safety:
        return intake.ai_safety.get("status", "unavailable")
    if intake.escalated:
        return "not_needed"
    return "not_used" if intake.entered_by else "unavailable"  # a doctor filled in the form


def _give_missing_tokens(factory: sessionmaker[Session], start: datetime) -> None:
    with factory() as session:
        missing = session.scalars(
            select(IntakeRecord.id).outerjoin(Visit, Visit.intake_id == IntakeRecord.id)
            .where(IntakeRecord.submitted_at >= start, Visit.id.is_(None))
            .order_by(IntakeRecord.submitted_at)).all()
    for intake_id in missing:
        give_token(factory, intake_id)


def todays_patients(factory: sessionmaker[Session], clinician: User) -> list[dict]:
    """Urgent patients nobody has called come first, then the longest wait.

    A patient with an appointment starts waiting at the booked time, or when the form came in
    if that was later. So booked patients are seen on time and walk-ins fit in between.
    """
    now, today = datetime.now(timezone.utc), clinic_day()
    start = day_start(today)
    _give_missing_tokens(factory, start)
    with factory.begin() as session:
        rows = session.execute(
            select(IntakeRecord, Visit, User.name)
            .join(User, User.id == IntakeRecord.patient_id)
            .outerjoin(Visit, Visit.intake_id == IntakeRecord.id)
            .where(or_(
                IntakeRecord.submitted_at >= start,
                IntakeRecord.escalated.is_(True) & Visit.done_at.is_(None)
                & (IntakeRecord.submitted_at >= now - URGENT_CARRY_OVER)))
        ).all()
        rows = [row for row in rows if has_consent(session, row[0].patient_id)]
        ids = [intake.id for intake, _, _ in rows]
        drafts = {d.intake_id: d for d in session.scalars(
            select(DraftSummary).where(DraftSummary.intake_id.in_(ids))
            .order_by(DraftSummary.version))}  # later versions replace earlier ones
        called_by = [visit.called_by for _, visit, _ in rows if visit and visit.called_by]
        # The name in the doctor's own profile comes before the name on the account.
        doctors = {user_id: name for user_id, name in session.execute(
            select(User.id, func.coalesce(Prescriber.full_name, User.name))
            .outerjoin(Prescriber, Prescriber.doctor_id == User.id)
            .where(User.id.in_(called_by)))}
        booked = booked_times(session, [intake for intake, _, _ in rows])
        in_room = patients_in_room(session, [found["row"].id for found in booked.values()])
        audit(session, clinician.id, "visit.list")
        patients = [_view(intake, visit, name, drafts.get(intake.id), doctors, today,
                          _booked_view(booked.get(intake.id), visit, in_room, clinician),
                          clinician.id)
                    for intake, visit, name in rows]
    return sorted(patients, key=_order)


def _booked_view(booked: dict | None, visit: Visit | None, in_room: set,
                 clinician: User) -> dict | None:
    if booked is None:
        return None
    row = booked.pop("row")
    status = visit_status(visit)
    return {**booked, "id": str(row.id), "in_room": row.id in in_room,
            # Only the doctor of the appointment can open its video room.
            "can_join": row.doctor_id == clinician.id
            and video_open(row, "form_sent" if status == "waiting" else status)}


def _view(intake: IntakeRecord, visit: Visit | None, name: str, draft: DraftSummary | None,
          doctors: dict, today: date, booked: dict | None, clinician_id: uuid.UUID) -> dict:
    waiting_since = as_utc(intake.submitted_at)
    if booked and not intake.escalated:  # an urgent patient never waits for a booked time
        waiting_since = max(waiting_since, booked["starts_at"])
    return {
        "intake_id": str(intake.id),
        "token": visit.token if visit else None,
        "from_earlier_day": bool(visit and visit.visit_day != today),
        "status": visit_status(visit),
        "urgent": intake.escalated,
        "patient": name,
        "age_years": intake.age_years,
        "main_concern": intake.main_concern,
        "duration_days": intake.duration_days,
        "pregnancy_status": intake.pregnancy_status,
        "safety_flags": intake.flags,
        "ai_check": ai_check(intake),
        "submitted_at": intake.submitted_at,
        "waiting_since": waiting_since,
        "appointment": booked,
        "called_at": visit.called_at if visit else None,
        "called_by": doctors.get(visit.called_by) if visit else None,
        # By account, because two doctors can have the same name.
        "called_by_me": bool(visit and visit.called_by == clinician_id),
        "done_at": visit.done_at if visit else None,
        "draft_id": str(draft.id) if draft else None,
        "draft_status": draft.review_status if draft else None,
    }


def move(factory: sessionmaker[Session], clinician: User, intake_id: uuid.UUID,
         step: str) -> dict:
    """step is call, done or waiting. "waiting" undoes a wrong click."""
    problem, status = None, None
    with factory.begin() as session:
        intake = session.get(IntakeRecord, intake_id)
        visit = session.scalar(select(Visit).where(Visit.intake_id == intake_id))
        if intake is None or visit is None:
            problem = (404, "Not found.")
        elif not has_consent(session, intake.patient_id):
            problem = (409, "The patient has withdrawn consent, so this visit cannot be changed.")
        elif step == "call":
            # Only one doctor can win: the update only matches a patient who is still waiting.
            changed = session.execute(
                update(Visit).where(Visit.id == visit.id, Visit.called_at.is_(None),
                                    Visit.done_at.is_(None))
                .values(called_at=func.now(), called_by=clinician.id)).rowcount
            session.refresh(visit)
            if changed != 1 and (visit.done_at or visit.called_by != clinician.id):
                problem = (409, "Another doctor has already called or finished this patient.")
        elif step == "done":
            session.execute(
                update(Visit).where(Visit.id == visit.id, Visit.done_at.is_(None))
                .values(done_at=func.now(), done_by=clinician.id))
        else:
            session.execute(update(Visit).where(Visit.id == visit.id).values(
                called_at=None, called_by=None, done_at=None, done_by=None))
        if not problem:
            session.refresh(visit)
            status = visit_status(visit)
        audit(session, clinician.id, f"visit.{step}", intake_id, "denied" if problem else "ok")
    if problem:
        raise HTTPException(*problem)
    return {"intake_id": str(intake_id), "status": status}
