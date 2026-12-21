from fastapi import APIRouter, HTTPException

from agents.safety.rules import check_safety
from backend.app.schemas.intake import IntakeSubmission

router = APIRouter(tags=["intake"])


@router.post("/intake/check")
def check_intake(intake: IntakeSubmission) -> dict:
    result = check_safety(intake)
    # Urgent guidance is never withheld because consent is missing.
    if not result["escalate"] and not intake.consent_given:
        raise HTTPException(status_code=400, detail="Consent is required.")
    return result
