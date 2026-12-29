import uuid

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session, sessionmaker

from backend.app.api.deps import current_reception
from backend.app.db.session import get_session_factory
from backend.app.models import User
from backend.app.schemas.beds import AdmitIn, BedIn
from backend.app.services import bed_service as service

router = APIRouter(tags=["beds"])


@router.get("/public/beds")
def public_beds(factory: sessionmaker[Session] = Depends(get_session_factory)) -> dict[str, str]:
    """For the walk-through. No login needed, and it never says who is in a bed."""
    return service.public_beds(factory)


@router.get("/reception/beds")
def board(
    staff: User = Depends(current_reception),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> list[dict]:
    return service.board(factory, staff)


@router.post("/reception/beds/admit")
def admit(
    data: AdmitIn,
    staff: User = Depends(current_reception),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> list[dict]:
    return service.admit(factory, staff, data.patient_id, data.doctor_id, data.bed)


@router.post("/reception/admissions/{admission_id}/move")
def move(
    admission_id: uuid.UUID,
    data: BedIn,
    staff: User = Depends(current_reception),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> list[dict]:
    return service.move(factory, staff, admission_id, data.bed)


@router.post("/reception/admissions/{admission_id}/discharge")
def discharge(
    admission_id: uuid.UUID,
    staff: User = Depends(current_reception),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> list[dict]:
    return service.discharge(factory, staff, admission_id)


@router.post("/reception/beds/{bed}/ready")
def ready(
    bed: str,
    staff: User = Depends(current_reception),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> list[dict]:
    return service.ready(factory, staff, bed)
