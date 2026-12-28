import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session, sessionmaker

from backend.app.api.deps import current_user
from backend.app.db.session import get_session_factory
from backend.app.models import User
from backend.app.services import video_service as service

router = APIRouter(prefix="/video", tags=["video"])


class Signal(BaseModel):
    model_config = ConfigDict(extra="forbid")

    to: uuid.UUID  # the page of the other person that this is for
    call: uuid.UUID  # a new one each time the browsers connect again
    kind: Literal["offer", "answer", "candidate", "again"]
    data: str = Field(max_length=30_000)


class Sync(BaseModel):
    model_config = ConfigDict(extra="forbid")

    entry: uuid.UUID
    after: int = Field(default=0, ge=0, le=2**31 - 1)  # the last note that this page has read
    signals: Annotated[list[Signal], Field(max_length=100)] = []


class Leave(BaseModel):
    model_config = ConfigDict(extra="forbid")

    entry: uuid.UUID
    end: bool = False


# The service checks that this person is the doctor or the patient of the appointment.
@router.post("/{appointment_id}/join")
def join(
    appointment_id: uuid.UUID,
    user: User = Depends(current_user),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.join(factory, user, appointment_id)


@router.post("/{appointment_id}/sync")
def sync(
    appointment_id: uuid.UUID,
    data: Sync,
    user: User = Depends(current_user),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.sync(factory, user, appointment_id, data.entry, data.after,
                        [signal.model_dump() for signal in data.signals])


@router.post("/{appointment_id}/leave")
def leave(
    appointment_id: uuid.UUID,
    data: Leave,
    user: User = Depends(current_user),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.leave(factory, user, appointment_id, data.entry, data.end)
