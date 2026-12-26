import uuid

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from agents.safety.rules import urgent_message
from backend.app.api.deps import current_patient
from backend.app.db.session import get_session_factory
from backend.app.models import IntakeRecord, User, WorkflowRun
from backend.app.services.accounts import audit
from backend.app.services.workflow_service import (
    WorkflowService, get_gateway_provider, get_saver_provider)

router = APIRouter(tags=["workflow"])

MESSAGES = {
    "started": "Your information is being prepared for clinician review.",
    "researching": "Your information is being prepared for clinician review.",
    "drafting": "Your information is being prepared for clinician review.",
    "awaiting_review": "Your information is waiting for a clinician to review it.",
    "approved": "A clinician has reviewed your information.",
    "rejected": "A clinician has reviewed your information.",
    "failed": "We could not prepare your information for review automatically. "
              "If you feel very unwell, call 112.",
    "error": "We could not prepare your information for review automatically. "
             "If you feel very unwell, call 112.",
}


def get_workflow_service(
    factory: sessionmaker[Session] = Depends(get_session_factory),
    gateway_provider=Depends(get_gateway_provider),
    saver_provider=Depends(get_saver_provider),
) -> WorkflowService:
    return WorkflowService(factory, gateway_provider, saver_provider)


@router.get("/intakes/{intake_id}/workflow")
def workflow_status(
    intake_id: uuid.UUID,
    user: User = Depends(current_patient),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    with factory.begin() as session:
        record = session.get(IntakeRecord, intake_id)
        found = record is not None and record.patient_id == user.id
        audit(session, user.id, "workflow.read", intake_id, "ok" if found else "denied")
        run = session.scalars(
            select(WorkflowRun).where(WorkflowRun.intake_id == intake_id)
            .order_by(WorkflowRun.started_at.desc()).limit(1)).first() if found else None
        data = None if run is None else {
            "status": run.status, "message": (urgent_message(record.flags) if run.status == "urgent_stopped"
                                             else MESSAGES.get(run.status, "")),
            "started_at": run.started_at, "completed_at": run.completed_at}
    if data is None:
        raise HTTPException(404, "Not found.")
    return data
