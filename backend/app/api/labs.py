import uuid
from typing import Literal

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session, sessionmaker

from backend.app.api.deps import current_clinician, current_patient
from backend.app.db.session import get_session_factory
from backend.app.models import User
from backend.app.schemas.lab import LabIn, OrderIn, RemindIn, RemindMeIn, StepIn
from backend.app.services import lab_service as service

router = APIRouter(tags=["tests"])


@router.get("/test-orders")
def my_orders(
    user: User = Depends(current_patient),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> list[dict]:
    return service.my_orders(factory, user)


@router.post("/test-orders/{order_id}/remind-me")
def remind_me(
    order_id: uuid.UUID,
    data: RemindMeIn,
    user: User = Depends(current_patient),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.remind_me(factory, user, order_id, data.day)


@router.get("/review/labs")
def labs(
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> list[dict]:
    return service.list_labs(factory, clinician)


@router.put("/review/labs/{lab_id}")
def save_lab(
    lab_id: uuid.UUID,
    data: LabIn,
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.save_lab(factory, clinician, lab_id, data)


@router.get("/review/test-orders")
def doctor_orders(
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> list[dict]:
    return service.doctor_orders(factory, clinician)


@router.post("/review/test-orders/{order_id}/remind")
def remind(
    order_id: uuid.UUID,
    data: RemindIn,
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.remind(factory, clinician, order_id, data.text)


@router.post("/review/test-orders/{order_id}/{step}")
def step(
    order_id: uuid.UUID,
    step: Literal["complete", "reopen", "cancel"],
    data: StepIn,
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.step(factory, clinician, order_id, step, data.reason)


@router.get("/review/intakes/{intake_id}/tests")
def start(
    intake_id: uuid.UUID,
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.start(factory, clinician, intake_id)


@router.post("/review/intakes/{intake_id}/tests")
def order(
    intake_id: uuid.UUID,
    data: OrderIn,
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.order(factory, clinician, intake_id, data)
