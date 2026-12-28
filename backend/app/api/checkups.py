import uuid
from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session, sessionmaker

from backend.app.api.deps import current_clinician, current_patient
from backend.app.db.session import get_session_factory
from backend.app.models import User
from backend.app.services import checkup_service as service

router = APIRouter(tags=["check-ups"])


class Booking(BaseModel):
    model_config = ConfigDict(extra="forbid")

    booking_id: uuid.UUID  # the same id sent twice never makes two bookings
    package: str = Field(max_length=20)
    starts_at: AwareDatetime
    maybe_pregnant: bool | None = None
    price: int  # the price the patient saw


class Step(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    reason: str = Field(default="", max_length=200)


@router.get("/public/checkups/days")
def free_days(factory: sessionmaker[Session] = Depends(get_session_factory)) -> list[dict]:
    """For the open pages of the website. Only free times, and no login needed."""
    return service.free_days(factory)


@router.get("/public/checkups/prices")
def prices(factory: sessionmaker[Session] = Depends(get_session_factory)) -> dict[str, int]:
    """The price of each package now, in rupees. No login needed."""
    return service.prices(factory)


@router.get("/checkups")
def my_checkups(
    user: User = Depends(current_patient),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> list[dict]:
    return service.mine(factory, user)


@router.post("/checkups")
def book(
    data: Booking,
    user: User = Depends(current_patient),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.book(factory, user, data.booking_id, data.package, data.starts_at,
                        data.maybe_pregnant, data.price)


@router.post("/checkups/{booking_id}/cancel")
def cancel(
    booking_id: uuid.UUID,
    user: User = Depends(current_patient),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.cancel_mine(factory, user, booking_id)


@router.get("/review/checkups")
def clinic_list(
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> list[dict]:
    return service.clinic_list(factory, clinician)


@router.post("/review/checkups/{booking_id}/{step}")
def mark(
    booking_id: uuid.UUID,
    step: Literal["done", "no_show", "booked", "cancel"],
    data: Step,
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.mark(factory, clinician, booking_id, step, data.reason)
