import uuid
from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session, sessionmaker

from backend.app.api.deps import current_reception
from backend.app.db.session import get_session_factory
from backend.app.models import User
from backend.app.schemas.reception import DeskBooking, DeskPatientIn
from backend.app.services import appointment_service
from backend.app.services import reception_service as service

router = APIRouter(prefix="/reception", tags=["reception"])


@router.get("/doctors")
def doctors(
    staff: User = Depends(current_reception),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> list[dict]:
    return appointment_service.list_doctors(factory, staff)


@router.get("/patients")
def find_patients(
    q: str = Query(max_length=80),
    staff: User = Depends(current_reception),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> list[dict]:
    return service.find_patients(factory, staff, q)


@router.post("/patients")
def add_patient(
    data: DeskPatientIn,
    staff: User = Depends(current_reception),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.add_patient(factory, staff, data)


@router.post("/patients/{patient_id}/withdraw")
def withdraw(
    patient_id: uuid.UUID,
    staff: User = Depends(current_reception),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.withdraw(factory, staff, patient_id)


@router.get("/day")
def day_list(
    day: date | None = None,
    staff: User = Depends(current_reception),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.clinic_day_list(factory, staff, day)


@router.post("/appointments")
def book(
    data: DeskBooking,
    staff: User = Depends(current_reception),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.book_for(factory, staff, data)


@router.post("/appointments/{appointment_id}/cancel")
def cancel(
    appointment_id: uuid.UUID,
    staff: User = Depends(current_reception),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.cancel(factory, staff, appointment_id)


@router.post("/appointments/{appointment_id}/told")
def told(
    appointment_id: uuid.UUID,
    staff: User = Depends(current_reception),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.told(factory, staff, appointment_id)


@router.post("/missed/{kind}/{item_id}/called")
def called(
    kind: Literal["visit", "test", "follow_up"],
    item_id: uuid.UUID,
    staff: User = Depends(current_reception),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.called(factory, staff, kind, item_id)
