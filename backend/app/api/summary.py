import uuid

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session, sessionmaker

from backend.app.api.deps import current_clinician, current_patient
from backend.app.api.drafts import get_gateway
from backend.app.db.session import get_session_factory
from backend.app.models import User
from backend.app.schemas.summary import ApproveIn, TakeBackIn
from backend.app.services.llm_gateway import LLMGateway
from backend.app.services.patient_summary_service import (
    approve_for_patient, take_back, write_summary)
from backend.app.services.record_service import my_summary

router = APIRouter(tags=["summary"])


@router.get("/summary")
def summary(
    user: User = Depends(current_patient),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return my_summary(factory, user)


@router.post("/review/intakes/{intake_id}/summary")
def ai_summary(
    intake_id: uuid.UUID,
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
    gateway: LLMGateway = Depends(get_gateway),
) -> dict:
    return write_summary(factory, gateway, clinician, intake_id)


@router.post("/review/intakes/{intake_id}/summary/approve")
def approve(
    intake_id: uuid.UUID,
    data: ApproveIn,
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return approve_for_patient(factory, clinician, intake_id, data.summary_id, data.text)


@router.post("/review/intakes/{intake_id}/summary/take-back")
def take_back_summary(
    intake_id: uuid.UUID,
    data: TakeBackIn,
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return take_back(factory, clinician, intake_id, data.message_id)
