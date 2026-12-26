import uuid
from typing import Literal

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session, sessionmaker

from backend.app.api.deps import current_clinician
from backend.app.db.session import get_session_factory
from backend.app.models import User
from backend.app.services.visit_service import move, todays_patients

router = APIRouter(prefix="/review/today", tags=["today"])


@router.get("")
def today(
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> list[dict]:
    return todays_patients(factory, clinician)


@router.post("/{intake_id}/{step}")
def move_patient(
    intake_id: uuid.UUID,
    step: Literal["call", "done", "waiting"],
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return move(factory, clinician, intake_id, step)
