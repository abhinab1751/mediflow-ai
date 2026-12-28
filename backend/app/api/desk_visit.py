import uuid

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session, sessionmaker

from backend.app.api.deps import current_clinician
from backend.app.db.session import get_session_factory
from backend.app.models import User
from backend.app.schemas.desk_visit import DeskVisitIn
from backend.app.services import desk_visit_service as service

router = APIRouter(prefix="/review/desk-visits", tags=["desk visits"])


@router.get("/{appointment_id}")
def last_answers(
    appointment_id: uuid.UUID,
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.last_answers(factory, clinician, appointment_id)


@router.post("/{appointment_id}")
def start(
    appointment_id: uuid.UUID,
    data: DeskVisitIn,
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.start(factory, clinician, appointment_id, data)
