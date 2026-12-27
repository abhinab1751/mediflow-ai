from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session, sessionmaker

from backend.app.api.deps import current_patient
from backend.app.db.session import get_session_factory
from backend.app.models import User
from backend.app.schemas.profile import LanguageIn, ProfileIn
from backend.app.services import profile_service as service

router = APIRouter(tags=["profile"])


@router.get("/profile")
def my_profile(
    user: User = Depends(current_patient),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict | None:
    """Nothing until the patient has saved it once."""
    return service.my_profile(factory, user)


@router.put("/profile")
def save_profile(
    data: ProfileIn,
    user: User = Depends(current_patient),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.save_profile(factory, user, data)


@router.put("/profile/language")
def save_language(
    data: LanguageIn,
    user: User = Depends(current_patient),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.save_language(factory, user, data.language)
