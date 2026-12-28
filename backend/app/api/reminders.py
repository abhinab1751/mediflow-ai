from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session, sessionmaker

from backend.app.api.deps import current_patient
from backend.app.db.session import get_session_factory
from backend.app.models import User
from backend.app.schemas.reminder import ReminderSettingsIn
from backend.app.services import reminder_service as service

router = APIRouter(tags=["reminders"])


@router.get("/reminder-settings")
def my_settings(
    user: User = Depends(current_patient),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.my_settings(factory, user)


@router.put("/reminder-settings")
def save_settings(
    data: ReminderSettingsIn,
    user: User = Depends(current_patient),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    """Works without consent too: a patient can always stop emails."""
    return service.save_settings(factory, user, data)
