from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session, sessionmaker

from backend.app.api.deps import current_patient
from backend.app.db.session import get_session_factory
from backend.app.models import User
from backend.app.services.record_service import my_summary

router = APIRouter(tags=["summary"])


@router.get("/summary")
def summary(
    user: User = Depends(current_patient),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return my_summary(factory, user)
