import logging

from sqlalchemy.orm import Session, sessionmaker

from backend.app.models.intake import IntakeRecord
from backend.app.schemas.intake import IntakeSubmission

logger = logging.getLogger(__name__)


def save_intake(
    factory: sessionmaker[Session], intake: IntakeSubmission, result: dict
) -> bool:
    try:
        with factory.begin() as session:
            session.add(
                IntakeRecord(
                    age_years=intake.age_years,
                    main_concern=intake.main_concern,
                    duration_days=intake.duration_days,
                    warning_signs=[sign.value for sign in intake.warning_signs],
                    flags=result["flags"],
                    escalated=result["escalate"],
                    rules_version=result["rules_version"],
                )
            )
        return True
    except Exception as exc:
        # Log the error type only: the details can contain patient text.
        logger.error("intake save failed: %s", type(exc).__name__)
        return False
