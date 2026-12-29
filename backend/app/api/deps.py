from fastapi import Depends, HTTPException
from sqlalchemy.orm import Session, sessionmaker

from backend.app.core.security import bearer
from backend.app.db.session import get_session_factory
from backend.app.models import User
from backend.app.services.accounts import authenticate


def current_user(
    token: str | None = Depends(bearer),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> User:
    user = authenticate(factory, token)
    if not user:
        raise HTTPException(401, "Please log in.", {"WWW-Authenticate": "Bearer"})
    return user


def current_patient(user: User = Depends(current_user)) -> User:
    if user.role != "patient":
        raise HTTPException(403, "Patients only.")
    return user


def current_admin(user: User = Depends(current_user)) -> User:
    if user.role != "admin":
        raise HTTPException(403, "Admins only.")
    return user


def current_reception(user: User = Depends(current_user)) -> User:
    if user.role != "reception":
        raise HTTPException(403, "Reception staff only.")
    return user


def current_clinic_staff(user: User = Depends(current_user)) -> User:
    if user.role not in ("reception", "clinician"):
        raise HTTPException(403, "Doctors and reception only.")
    return user


def current_clinician(user: User = Depends(current_user)) -> User:
    if user.role != "clinician":
        raise HTTPException(403, "Clinicians only.")
    return user
