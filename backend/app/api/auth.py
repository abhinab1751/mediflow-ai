from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy.orm import Session, sessionmaker

from backend.app.api.deps import current_patient, current_user
from backend.app.core.config import get_settings
from backend.app.db.session import get_session_factory
from backend.app.models import ConsentRecord, User
from backend.app.services.accounts import NOTICE_VERSION, audit, has_consent

router = APIRouter(tags=["auth"])


class Consent(BaseModel):
    granted: bool


@router.get("/login/options")
def login_options() -> dict:
    """The sign-in page shows Google only when the clinic has set it up."""
    settings = get_settings()
    return {"google": bool(settings.google_client_id
                           and settings.google_client_secret.get_secret_value())}


@router.get("/me")
def me(user: User = Depends(current_user)) -> dict:
    return {"username": user.username, "role": user.role}


@router.get("/consent")
def get_consent(
    user: User = Depends(current_patient),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    with factory() as session:
        granted = has_consent(session, user.id)
    return {"granted": granted, "notice_version": NOTICE_VERSION}


@router.post("/consent", status_code=201)
def set_consent(
    data: Consent,
    user: User = Depends(current_patient),
    factory: sessionmaker[Session] = Depends(get_session_factory),
):
    with factory.begin() as session:
        session.add(ConsentRecord(
            user_id=user.id, notice_version=NOTICE_VERSION, granted=data.granted))
        audit(session, user.id, "consent.grant" if data.granted else "consent.withdraw")
    return {"granted": data.granted, "notice_version": NOTICE_VERSION}
