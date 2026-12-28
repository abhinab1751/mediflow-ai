"""How much one person may use in 24 hours, so that nobody can use up the AI for everyone else.

The counts are in the audit log, so they are the same for every server process and after a restart.
Urgent words are never limited: the callers look for those first.
"""

import logging
import uuid
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

from backend.app.models import AuditEvent, User
from backend.app.services.accounts import audit

logger = logging.getLogger(__name__)
WINDOW = timedelta(hours=24)
# After these, the work goes on without the AI, as when the AI does not answer.
AI = {"safety_ai": 8, "assistant_ai": 8, "report_ai": 10}
# After these, the request is refused.
REFUSE = {"form": 10, "message": 40, "report": 30, "extract": 40, "draft": 5}
TOO_MANY = (429, "You have sent a lot today. Please try again tomorrow, or call the clinic. "
                 "If you feel very unwell, call 112.")


def _take(factory: sessionmaker[Session], user_id: uuid.UUID, kind: str, most: int) -> bool:
    with factory.begin() as session:
        # Requests of the same person wait for each other here, so many at once are all counted.
        session.scalar(select(User.id).where(User.id == user_id).with_for_update(key_share=True))
        used = session.scalar(select(func.count(AuditEvent.id)).where(
            AuditEvent.actor_id == user_id, AuditEvent.action == f"use.{kind}",
            AuditEvent.created_at > datetime.now(timezone.utc) - WINDOW))
        if used >= most:
            return False
        audit(session, user_id, f"use.{kind}")
        return True


def may_use_ai(factory: sessionmaker[Session], user_id: uuid.UUID, kind: str) -> bool:
    """Never raises: a problem with counting must not stop a safety check."""
    try:
        return _take(factory, user_id, kind, AI[kind])
    except Exception as exc:
        logger.error("could not count %s: %s", kind, type(exc).__name__)
        return True


def check(factory: sessionmaker[Session], user_id: uuid.UUID, kind: str) -> None:
    if not _take(factory, user_id, kind, REFUSE[kind]):
        raise HTTPException(*TOO_MANY)
