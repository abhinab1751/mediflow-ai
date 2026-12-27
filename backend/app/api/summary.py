import uuid

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session, sessionmaker

from backend.app.api.deps import current_clinician, current_patient
from backend.app.api.drafts import get_gateway
from backend.app.db.session import get_session_factory
from backend.app.models import User
from backend.app.services.llm_gateway import LLMGateway
from backend.app.services.patient_summary_service import write_summary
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
