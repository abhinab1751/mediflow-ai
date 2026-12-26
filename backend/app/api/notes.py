import uuid

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session, sessionmaker

from backend.app.api.deps import current_clinician
from backend.app.api.drafts import get_gateway
from backend.app.db.session import get_session_factory
from backend.app.models import User
from backend.app.schemas.notes import NotesIn
from backend.app.services.llm_gateway import LLMGateway
from backend.app.services.notes_service import draft_from_notes

router = APIRouter(tags=["notes"])


@router.post("/review/intakes/{intake_id}/notes/draft")
def draft(
    intake_id: uuid.UUID,
    data: NotesIn,
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
    gateway: LLMGateway = Depends(get_gateway),
) -> dict:
    return draft_from_notes(factory, gateway, clinician, intake_id, data.notes)
