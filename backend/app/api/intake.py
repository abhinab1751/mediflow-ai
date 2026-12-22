import uuid

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from agents.safety.rules import check_safety
from backend.app.api.deps import current_patient
from backend.app.core.security import bearer
from backend.app.db.session import get_session_factory
from backend.app.models import IntakeRecord, User
from backend.app.schemas.intake import IntakeSubmission
from backend.app.services.accounts import audit
from backend.app.services.intake_store import save_intake

router = APIRouter(tags=["intake"])

PROBLEMS = {
    "login": (401, "Please log in."),
    "consent": (403, "Consent is required."),
    "error": (503, "Could not save."),
}


@router.post("/intake/check")
def check_intake(
    intake: IntakeSubmission,
    tasks: BackgroundTasks,
    token: str | None = Depends(bearer),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    result = check_safety(intake)
    if result["escalate"]:
        # No database or login check before replying to an urgent case.
        tasks.add_task(save_intake, factory, token, intake, result)
        return result
    outcome = save_intake(factory, token, intake, result)
    if outcome != "saved":
        status, message = PROBLEMS[outcome]
        raise HTTPException(status, f"{message} If you feel very unwell, call 112.")
    return result


def view(record: IntakeRecord) -> dict:
    return {
        "id": str(record.id),
        "main_concern": record.main_concern,
        "escalated": record.escalated,
        "submitted_at": record.submitted_at,
    }


@router.get("/intakes")
def my_intakes(
    user: User = Depends(current_patient),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> list[dict]:
    with factory.begin() as session:
        records = session.scalars(
            select(IntakeRecord).where(IntakeRecord.patient_id == user.id)
        ).all()
        audit(session, user.id, "intake.list")
        return [view(record) for record in records]


@router.get("/intakes/{intake_id}")
def one_intake(
    intake_id: uuid.UUID,
    user: User = Depends(current_patient),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    with factory.begin() as session:
        record = session.get(IntakeRecord, intake_id)
        found = record is not None and record.patient_id == user.id
        audit(session, user.id, "intake.read", intake_id, "ok" if found else "denied")
        data = view(record) if found else None
    if data is None:
        raise HTTPException(404, "Not found.")
    return data
