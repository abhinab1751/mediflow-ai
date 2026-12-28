import uuid
from functools import lru_cache

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from backend.app.api.deps import current_patient
from backend.app.core.config import get_settings
from backend.app.db.session import get_session_factory
from backend.app.models import DraftSummary, IntakeRecord, User
from backend.app.services import limits
from backend.app.services.accounts import audit
from backend.app.services.llm_gateway import LLMGateway
from backend.app.services.summary_service import generate_draft, view

router = APIRouter(tags=["drafts"])

# "Thinking" can use up the whole answer and leave it empty. These tasks do not need it.
NO_THINKING = {"extra_body": {"reasoning": {"enabled": False}}}


@lru_cache
def _gateway() -> LLMGateway:
    return LLMGateway(get_settings(), request_options=NO_THINKING)


def get_gateway() -> LLMGateway:
    return _gateway()  # raises a safe 503 error when the AI service is not configured


@router.post("/intakes/{intake_id}/draft", status_code=201)
def create_draft(
    intake_id: uuid.UUID,
    user: User = Depends(current_patient),
    factory: sessionmaker[Session] = Depends(get_session_factory),
    gateway: LLMGateway = Depends(get_gateway),
) -> dict:
    limits.check(factory, user.id, "draft")
    return generate_draft(factory, gateway, user, intake_id)


@router.get("/intakes/{intake_id}/drafts")
def list_drafts(
    intake_id: uuid.UUID,
    user: User = Depends(current_patient),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> list[dict]:
    with factory.begin() as session:
        record = session.get(IntakeRecord, intake_id)
        found = record is not None and record.patient_id == user.id
        audit(session, user.id, "draft.list", intake_id, "ok" if found else "denied")
        rows = session.scalars(
            select(DraftSummary).where(DraftSummary.intake_id == intake_id)
            .order_by(DraftSummary.version)).all() if found else None
        result = [view(row) for row in rows] if rows is not None else None
    if result is None:
        raise HTTPException(404, "Not found.")
    return result
