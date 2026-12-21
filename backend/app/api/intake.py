from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from sqlalchemy.orm import Session, sessionmaker

from agents.safety.rules import check_safety
from backend.app.db.session import get_session_factory
from backend.app.schemas.intake import IntakeSubmission
from backend.app.services.intake_store import save_intake

router = APIRouter(tags=["intake"])


@router.post("/intake/check")
def check_intake(
    intake: IntakeSubmission,
    tasks: BackgroundTasks,
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    result = check_safety(intake)
    if result["escalate"]:
        # Reply first, save afterwards: the database must not delay urgent help.
        if intake.consent_given:
            tasks.add_task(save_intake, factory, intake, result)
        return result
    if not intake.consent_given:
        raise HTTPException(status_code=400, detail="Consent is required.")
    if not save_intake(factory, intake, result):
        raise HTTPException(
            status_code=503,
            detail="Could not save. If you feel very unwell, call 112.",
        )
    return result
