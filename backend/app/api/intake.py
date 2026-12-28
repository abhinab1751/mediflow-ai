import uuid

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from agents.safety.rules import check_safety
from backend.app.api.deps import current_patient
from backend.app.api.workflow import get_workflow_service
from backend.app.core.config import get_settings
from backend.app.core.security import bearer
from backend.app.db.session import get_session_factory
from backend.app.models import DraftSummary, IntakeRecord, ReviewAction, User, WorkflowRun
from backend.app.schemas.intake import IntakeSubmission
from backend.app.services.accounts import audit
from backend.app.services.intake_store import save_and_start, save_intake
from backend.app.services.safety_service import get_safety_gateway_provider, second_check
from backend.app.services.visit_service import patient_visits
from backend.app.services.workflow_service import WorkflowService, in_background

router = APIRouter(tags=["intake"])

PROBLEMS = {
    "login": (401, "Please log in."),
    "consent": (403, "Consent is required."),
    "too_many": (429, "You have sent many forms today. Please call the clinic."),
    "error": (503, "Could not save."),
}


@router.post("/intake/check")
def check_intake(
    intake: IntakeSubmission,
    tasks: BackgroundTasks,
    token: str | None = Depends(bearer),
    factory: sessionmaker[Session] = Depends(get_session_factory),
    workflow: WorkflowService = Depends(get_workflow_service),
    safety_ai=Depends(get_safety_gateway_provider),
) -> dict:
    # The id is made here so the page can look up the handover note after an urgent reply.
    intake_id = uuid.uuid4()
    result = {**check_safety(intake), "intake_id": str(intake_id)}
    if result["escalate"]:
        # No database, login or AI check before replying to an urgent case.
        tasks.add_task(save_and_start, factory, workflow, token, intake, result,
                       intake_id)
        return result
    outcome, patient_id = save_intake(factory, token, intake, result, intake_id)
    if outcome != "saved":
        status, message = PROBLEMS[outcome]
        raise HTTPException(status, f"{message} If you feel very unwell, call 112.")
    # The rules found nothing, so ask the AI too. It can add an alert but never cancel one.
    result, saved = second_check(factory, safety_ai, get_settings().safety_ai_timeout_seconds,
                                 intake_id, intake.main_concern, result,
                                 intake.pregnancy_status, patient_id)
    if saved or not result["escalate"]:  # never draft an urgent case that could not be marked
        tasks.add_task(in_background, workflow.start, intake_id)  # the AI draft runs after the reply
    return result


def view(record: IntakeRecord, workflow_status: str | None = None,
         clinician_note: dict | None = None, visit: dict | None = None) -> dict:
    return {
        "id": str(record.id),
        "main_concern": record.main_concern,
        "escalated": record.escalated,
        "submitted_at": record.submitted_at,
        "workflow_status": workflow_status,
        "clinician_note": clinician_note,
        "visit": visit,  # today's token number and status, or nothing
    }


def latest_statuses(session: Session, intake_ids: list[uuid.UUID]) -> dict[uuid.UUID, str]:
    """The status of the newest workflow run of each intake."""
    runs = session.execute(
        select(WorkflowRun.intake_id, WorkflowRun.status)
        .where(WorkflowRun.intake_id.in_(intake_ids)).order_by(WorkflowRun.started_at))
    return {intake_id: status for intake_id, status in runs}  # later runs replace earlier ones


def latest_notes(session: Session, intake_ids: list[uuid.UUID]) -> dict[uuid.UUID, dict]:
    """The newest note that a clinician wrote for the patient, for each intake.

    The internal review comment is not read here, so it can never reach a patient.
    """
    rows = session.execute(
        select(DraftSummary.intake_id, ReviewAction.patient_note, ReviewAction.created_at)
        .join(ReviewAction, ReviewAction.draft_id == DraftSummary.id)
        .where(DraftSummary.intake_id.in_(intake_ids), ReviewAction.patient_note.is_not(None))
        .order_by(ReviewAction.id))
    return {intake_id: {"text": text, "written_at": at} for intake_id, text, at in rows}


@router.get("/intakes")
def my_intakes(
    user: User = Depends(current_patient),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> list[dict]:
    with factory.begin() as session:
        records = session.scalars(
            select(IntakeRecord).where(IntakeRecord.patient_id == user.id)
            .order_by(IntakeRecord.submitted_at.desc())
        ).all()
        ids = [record.id for record in records]
        statuses, notes = latest_statuses(session, ids), latest_notes(session, ids)
        visits = patient_visits(session, ids)
        audit(session, user.id, "intake.list")
        return [view(record, statuses.get(record.id), notes.get(record.id),
                     visits.get(record.id)) for record in records]


@router.get("/intakes/{intake_id}")
def one_intake(
    intake_id: uuid.UUID,
    user: User = Depends(current_patient),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    with factory.begin() as session:
        record = session.get(IntakeRecord, intake_id)
        found = record is not None and record.patient_id == user.id
        audit(session, user.id, "intake.read", intake_id, "ok" if found else "denied")
        data = (view(record, latest_statuses(session, [record.id]).get(record.id),
                     latest_notes(session, [record.id]).get(record.id),
                     patient_visits(session, [record.id]).get(record.id))
                if found else None)
    if data is None:
        raise HTTPException(404, "Not found.")
    return data