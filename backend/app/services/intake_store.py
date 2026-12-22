import logging
import uuid

from sqlalchemy.orm import Session, sessionmaker

from backend.app.models import IntakeRecord
from backend.app.schemas.intake import IntakeSubmission
from backend.app.services.accounts import audit, authenticate, has_consent

logger = logging.getLogger(__name__)


def save_intake(factory: sessionmaker[Session], token: str | None,
                intake: IntakeSubmission, result: dict) -> str:
    """Returns saved, login, consent or error."""
    try:
        user = authenticate(factory, token)
        if not user or user.role != "patient":
            return "login"
        with factory.begin() as session:
            if not has_consent(session, user.id):
                return "consent"
            record = IntakeRecord(
                id=uuid.uuid4(),
                patient_id=user.id,
                age_years=intake.age_years,
                main_concern=intake.main_concern,
                duration_days=intake.duration_days,
                warning_signs=[sign.value for sign in intake.warning_signs],
                flags=result["flags"],
                escalated=result["escalate"],
                rules_version=result["rules_version"],
            )
            session.add(record)
            audit(session, user.id, "intake.create", record.id)
        return "saved"
    except Exception as exc:
        # Log the error type only: the details can contain patient text.
        logger.error("intake save failed: %s", type(exc).__name__)
        return "error"
