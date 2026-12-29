import uuid

from fastapi import HTTPException
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, sessionmaker

from agents.clinical_summary.agent import PROMPT_VERSION, build_prompt, parse_draft
from agents.clinical_summary.guard import find_violations
from backend.app.models import DraftSummary, IntakeRecord, User
from backend.app.services.accounts import audit, has_consent
from backend.app.services.llm_gateway import LLMGateway, answered_by

NOTICE = "AI-generated draft. Not medical advice or a diagnosis. A clinician must review it."
URGENT = ("This submission had urgent warning signs, so no automatic draft is made. "
          "Please follow the emergency advice you were shown.")


def view(row: DraftSummary, include_content: bool = False) -> dict:
    data = {
        "draft_id": str(row.id),
        "intake_id": str(row.intake_id),
        "version": row.version,
        "ai_generated": True,
        "review_status": row.review_status,
        "notice": NOTICE,
        "model_id": row.model_id,
        "created_at": row.created_at,
    }
    if include_content:
        data["content"] = row.content
    return data


def generate_draft(factory: sessionmaker[Session], gateway: LLMGateway,
                   user: User, intake_id: uuid.UUID) -> dict:
    # 1. Checks and a copy of the data. No database transaction stays open during the slow AI call.
    problem, data = None, {}
    with factory.begin() as session:
        record = session.get(IntakeRecord, intake_id)
        if record is None or record.patient_id != user.id:
            problem = (404, "Not found.")
        elif not has_consent(session, user.id):
            problem = (403, "Consent is required.")
        elif record.escalated:
            problem = (409, URGENT)
        else:
            data = {
                "age_years": record.age_years,
                "duration_days": record.duration_days,
                "warning_signs": list(record.warning_signs),
                "main_concern": record.main_concern,
            }
        if problem:
            audit(session, user.id, "draft.create", intake_id, "denied")
    if problem:
        raise HTTPException(*problem)

    # 2. Ask the model. A GatewayError here becomes a safe API error.
    raw = gateway.complete(build_prompt(**data))

    # 3. Check the answer before anything is stored.
    reason = None
    draft = None
    try:
        draft = parse_draft(raw)
    except ValueError:
        reason = "invalid"
    if draft:
        source_text = f"{data['main_concern']} {data['age_years']} {data['duration_days']}"
        if find_violations(draft, source_text):
            reason = "blocked"
    if reason:
        with factory.begin() as session:
            audit(session, user.id, "draft.create", intake_id, reason)
        raise HTTPException(
            502, "The AI draft could not be used. Please try again later.")

    # 4. Store it as an unreviewed draft.
    try:
        with factory.begin() as session:
            if not has_consent(session, user.id):  # withdrawn during the slow AI call
                raise HTTPException(403, "Consent is required.")
            latest = session.scalar(
                select(func.max(DraftSummary.version)).where(DraftSummary.intake_id == intake_id))
            row = DraftSummary(
                id=uuid.uuid4(), intake_id=intake_id, version=(latest or 0) + 1,
                content=draft.model_dump(), model_id=answered_by(gateway, raw),
                prompt_version=PROMPT_VERSION, review_status="pending_review")
            session.execute(
                update(DraftSummary)
                .where(DraftSummary.intake_id == intake_id,
                       DraftSummary.review_status == "pending_review")
                .values(review_status="superseded"))
            session.add(row)
            audit(session, user.id, "draft.create", row.id)
            session.flush()
            session.refresh(row)
            return view(row)
    except IntegrityError:
        raise HTTPException(409, "Another draft was just created. Please try again.") from None
