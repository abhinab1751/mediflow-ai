import uuid

from fastapi import APIRouter, BackgroundTasks, Depends
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session, sessionmaker

from agents.clinical_summary.schemas import SummaryDraft
from backend.app.api.deps import current_clinician
from backend.app.api.workflow import get_workflow_service
from backend.app.db.session import get_session_factory
from backend.app.models import User
from backend.app.services.review_service import (
    decide, review_detail, review_escalated, review_history, review_queue)
from backend.app.services.workflow_service import WorkflowService, in_background

router = APIRouter(prefix="/review", tags=["review"])


class Approve(BaseModel):
    model_config = ConfigDict(extra="forbid")

    comment: str | None = Field(default=None, max_length=1000)  # internal, never shown to patients
    patient_note: str | None = Field(default=None, max_length=1000)  # shown to the patient
    edited_content: SummaryDraft | None = None  # send this to approve an edited version


class Reject(BaseModel):
    model_config = ConfigDict(extra="forbid")

    comment: str = Field(min_length=3, max_length=1000)  # internal, never shown to patients
    patient_note: str | None = Field(default=None, max_length=1000)  # shown to the patient


@router.get("/queue")
def queue(
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> list[dict]:
    return review_queue(factory, clinician)


@router.get("/history")
def history(
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> list[dict]:
    return review_history(factory, clinician)


@router.get("/escalated")
def escalated(
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> list[dict]:
    return review_escalated(factory, clinician)


@router.get("/drafts/{draft_id}")
def detail(
    draft_id: uuid.UUID,
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return review_detail(factory, clinician, draft_id)


@router.post("/drafts/{draft_id}/approve")
def approve(
    draft_id: uuid.UUID,
    body: Approve,
    tasks: BackgroundTasks,
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
    workflow: WorkflowService = Depends(get_workflow_service),
) -> dict:
    result = decide(factory, clinician, draft_id, "approve", body.comment, body.edited_content,
                    body.patient_note)
    tasks.add_task(in_background, workflow.resume, draft_id, "approve")
    return result


@router.post("/drafts/{draft_id}/reject")
def reject(
    draft_id: uuid.UUID,
    body: Reject,
    tasks: BackgroundTasks,
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
    workflow: WorkflowService = Depends(get_workflow_service),
) -> dict:
    result = decide(factory, clinician, draft_id, "reject", body.comment, None, body.patient_note)
    tasks.add_task(in_background, workflow.resume, draft_id, "reject")
    return result
