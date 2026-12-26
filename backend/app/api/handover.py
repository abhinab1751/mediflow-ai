import uuid
from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session, sessionmaker

from backend.app.api.deps import current_clinician, current_patient
from backend.app.db.session import get_session_factory
from backend.app.models import User
from backend.app.services.handover_service import add_facts, incoming, mark, patient_handover

router = APIRouter(tags=["handover"])


class Facts(BaseModel):
    """Everything is optional. A field that is left out stays as it was."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    weeks_pregnant: int | None = Field(default=None, ge=1, le=45)
    days_since_birth: int | None = Field(default=None, ge=0, le=365)
    started: str | None = Field(default=None, max_length=120)


@router.get("/intakes/{intake_id}/handover")
def my_handover(
    intake_id: uuid.UUID,
    user: User = Depends(current_patient),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return patient_handover(factory, user, intake_id)


@router.patch("/intakes/{intake_id}/handover")
def add_my_facts(
    intake_id: uuid.UUID,
    facts: Facts,
    user: User = Depends(current_patient),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return add_facts(factory, user, intake_id, facts.model_dump(exclude_unset=True))


@router.get("/review/handovers")
def list_handovers(
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> list[dict]:
    return incoming(factory, clinician)


@router.post("/review/handovers/{handover_id}/{step}")
def mark_handover(
    handover_id: uuid.UUID,
    step: Literal["seen", "arrived"],
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return mark(factory, clinician, handover_id, step)
