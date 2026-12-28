import logging
import uuid

from fastapi import HTTPException
from sqlalchemy.orm import Session, sessionmaker

from backend.app.models import IntakeRecord
from backend.app.schemas.intake import IntakeSubmission
from backend.app.services import limits
from backend.app.services.accounts import audit, authenticate, has_consent
from backend.app.services.handover_service import open_handover
from backend.app.services.visit_service import give_token

logger = logging.getLogger(__name__)


def save_intake(factory: sessionmaker[Session], token: str | None,
                intake: IntakeSubmission, result: dict,
                intake_id: uuid.UUID) -> tuple[str, uuid.UUID | None]:
    """Returns (saved | login | consent | too_many | error, the patient's id if it was saved)."""
    try:
        user = authenticate(factory, token)
        if not user or user.role != "patient":
            return "login", None
        # Withdrawn consent is told first. An urgent form is never too many.
        with factory() as session:
            if not has_consent(session, user.id):
                return "consent", None
        try:
            if not result["escalate"]:
                limits.check(factory, user.id, "form")
        except HTTPException:
            return "too_many", None
        with factory.begin() as session:
            if not has_consent(session, user.id):
                return "consent", None
            record = IntakeRecord(
                id=intake_id,
                patient_id=user.id,
                age_years=intake.age_years,
                main_concern=intake.main_concern,
                duration_days=intake.duration_days,
                warning_signs=[sign.value for sign in intake.warning_signs],
                pregnancy_status=intake.pregnancy_status,
                flags=result["flags"],
                escalated=result["escalate"],
                rules_version=result["rules_version"],
            )
            session.add(record)
            audit(session, user.id, "intake.create", record.id)
            if record.escalated:
                session.flush()
                open_handover(session, record.id)
        # A separate step, so a token problem can never lose the intake.
        give_token(factory, intake_id)
        return "saved", user.id
    except Exception as exc:
        # Log the error type only: the details can contain patient text.
        logger.error("intake save failed: %s", type(exc).__name__)
        return "error", None


def save_and_start(factory, workflow, token, intake, result, intake_id) -> None:
    """For urgent cases: runs after the emergency message was already sent."""
    outcome, _ = save_intake(factory, token, intake, result, intake_id)
    if outcome == "saved":
        workflow.start(intake_id)
