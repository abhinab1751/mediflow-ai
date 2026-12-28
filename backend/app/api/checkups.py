import uuid
from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session, sessionmaker

from backend.app.api.deps import current_clinician, current_patient
from backend.app.db.session import get_session_factory
from backend.app.models import User
from backend.app.services import checkup_service as service
from backend.app.services import payment_service
from backend.app.services.razorpay_service import Razorpay, get_razorpay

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


class PaymentDone(BaseModel):
    """What Razorpay's window gives to the page after a payment."""

    model_config = ConfigDict(extra="forbid")

    payment_id: str = Field(max_length=40)
    signature: str = Field(max_length=200)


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
    razorpay: Razorpay = Depends(get_razorpay),
) -> dict:
    row = service.cancel_mine(factory, user, booking_id)
    return row | payment_service.settle_cancelled(factory, razorpay, booking_id, user)


@router.post("/checkups/{booking_id}/pay")
def pay(
    booking_id: uuid.UUID,
    user: User = Depends(current_patient),
    factory: sessionmaker[Session] = Depends(get_session_factory),
    razorpay: Razorpay = Depends(get_razorpay),
) -> dict:
    return payment_service.start(factory, razorpay, user, booking_id)


@router.post("/checkups/{booking_id}/pay/done")
def pay_done(
    booking_id: uuid.UUID,
    data: PaymentDone,
    user: User = Depends(current_patient),
    factory: sessionmaker[Session] = Depends(get_session_factory),
    razorpay: Razorpay = Depends(get_razorpay),
) -> dict:
    return payment_service.confirm(factory, razorpay, user, booking_id, data.payment_id,
                                   data.signature)


@router.post("/checkups/{booking_id}/pay/check")
def pay_check(
    booking_id: uuid.UUID,
    user: User = Depends(current_patient),
    factory: sessionmaker[Session] = Depends(get_session_factory),
    razorpay: Razorpay = Depends(get_razorpay),
) -> dict:
    """Asks Razorpay again, for a window that was closed early or a refund that did not go out."""
    return payment_service.settle(factory, razorpay, booking_id, user)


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
    razorpay: Razorpay = Depends(get_razorpay),
) -> dict:
    row = service.mark(factory, clinician, booking_id, step, data.reason)
    if step != "cancel":
        return row
    return row | payment_service.settle_cancelled(factory, razorpay, booking_id, clinician)
