import uuid
from collections.abc import Callable

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session, sessionmaker

from backend.app.api.deps import current_clinician, current_patient
from backend.app.db.session import get_session_factory
from backend.app.models import User
from backend.app.schemas.assistant import MessageIn, ReadIn
from backend.app.services import assistant_service as service
from backend.app.services.safety_service import get_safety_gateway_provider

router = APIRouter(tags=["assistant"])


@router.post("/assistant/messages")
def send(
    data: MessageIn,
    user: User = Depends(current_patient),
    factory: sessionmaker[Session] = Depends(get_session_factory),
    assistant_ai: Callable = Depends(service.get_assistant_gateway_provider),
    safety_ai: Callable = Depends(get_safety_gateway_provider),
) -> dict:
    return service.answer(factory, user, data, assistant_ai, safety_ai)


@router.get("/assistant/concerns")
def my_concerns(
    user: User = Depends(current_patient),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> list[dict]:
    return service.my_concerns(factory, user)


@router.get("/review/concerns")
def concerns(
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> list[dict]:
    return service.list_concerns(factory, clinician)


@router.post("/review/concerns/{concern_id}/read")
def mark_read(
    concern_id: uuid.UUID,
    data: ReadIn,
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.mark_read(factory, clinician, concern_id, data.answer)
