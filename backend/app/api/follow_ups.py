from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session, sessionmaker

from backend.app.api.deps import current_clinic_staff, current_patient
from backend.app.db.session import get_session_factory
from backend.app.models import User
from backend.app.services import follow_up_service, stuck_service

router = APIRouter(tags=["follow-ups"])


@router.get("/follow-ups")
def my_follow_ups(
    user: User = Depends(current_patient),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> list[dict]:
    """Choosing a time uses POST /appointments, like every other booking."""
    return follow_up_service.my_follow_ups(factory, user)


@router.get("/stuck")
def stuck(
    staff: User = Depends(current_clinic_staff),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> list[dict]:
    return stuck_service.board(factory, staff)
