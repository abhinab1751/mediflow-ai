import uuid
from datetime import date, time
from typing import Annotated, Literal

from fastapi import APIRouter, Depends
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, model_validator
from sqlalchemy.orm import Session, sessionmaker

from backend.app.api.deps import current_clinician, current_patient
from backend.app.db.session import get_session_factory
from backend.app.models import User
from backend.app.schemas.departments import Department
from backend.app.services import appointment_service as service

router = APIRouter(tags=["appointments"])


class Booking(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    doctor_id: uuid.UUID
    starts_at: AwareDatetime
    reason: str = Field(min_length=3, max_length=300)
    video: bool = False


class NewTime(BaseModel):
    model_config = ConfigDict(extra="forbid")

    starts_at: AwareDatetime


class Hours(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    display_name: str = Field(min_length=2, max_length=80)
    speciality: str = Field(min_length=2, max_length=60)
    department: Department | Literal[""] = ""
    weekdays: list[Annotated[int, Field(ge=0, le=6)]] = Field(min_length=1, max_length=7)
    start_time: time
    end_time: time
    break_start: time | None = None
    break_end: time | None = None
    slot_minutes: int = Field(ge=5, le=60)
    accepting: bool = True
    auto_confirm: bool = False
    video: bool = False

    @model_validator(mode="after")
    def check_times(self):
        self.weekdays = sorted(set(self.weekdays))
        if self.start_time >= self.end_time:
            raise ValueError("The end time must be after the start time.")
        if (self.break_start is None) != (self.break_end is None):
            raise ValueError("Give both the start and the end of the break, or neither.")
        if self.break_start and not (
                self.start_time <= self.break_start < self.break_end <= self.end_time):
            raise ValueError("The break must be inside your hours.")
        return self


class Answer(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    reason: str | None = Field(default=None, max_length=200)


class DayOff(BaseModel):
    off: bool


@router.get("/public/doctors")
def public_doctors(
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> list[dict]:
    """For the open pages of the website. Nothing about patients, and no login needed."""
    return service.public_doctors(factory)


@router.get("/doctors")
def doctors(
    user: User = Depends(current_patient),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> list[dict]:
    return service.list_doctors(factory, user)


@router.get("/appointments")
def my_appointments(
    user: User = Depends(current_patient),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> list[dict]:
    return service.my_appointments(factory, user)


@router.post("/appointments")
def book(
    data: Booking,
    user: User = Depends(current_patient),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.book(factory, user, data.doctor_id, data.starts_at, data.reason,
                        video=data.video)


@router.post("/appointments/{appointment_id}/cancel")
def cancel(
    appointment_id: uuid.UUID,
    user: User = Depends(current_patient),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.cancel_mine(factory, user, appointment_id)


@router.post("/appointments/{appointment_id}/move")
def move(
    appointment_id: uuid.UUID,
    data: NewTime,
    user: User = Depends(current_patient),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.move(factory, user, appointment_id, data.starts_at)


@router.get("/review/schedule")
def schedule(
    day: date | None = None,
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.doctor_day(factory, clinician, day)


@router.put("/review/schedule/hours")
def save_hours(
    data: Hours,
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.save_hours(factory, clinician, data.model_dump())


@router.put("/review/schedule/days-off/{day}")
def day_off(
    day: date,
    data: DayOff,
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.set_day_off(factory, clinician, day, data.off)


@router.post("/review/schedule/{appointment_id}/{step}")
def mark(
    appointment_id: uuid.UUID,
    step: Literal["accept", "reject", "done", "no_show", "cancel", "booked"],
    data: Answer | None = None,
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.mark(factory, clinician, appointment_id, step,
                        (data.reason or None) if data else None)
