import uuid

from fastapi import HTTPException
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session, sessionmaker

from agents.clinical_summary.schemas import SummaryDraft
from backend.app.models import DraftSummary, IntakeRecord, ReviewAction, User
from backend.app.services.accounts import audit, has_consent
from backend.app.services.research_service import research_view
from backend.app.services.summary_service import view

NOT_FOUND = (404, "Not found.")
NO_CONSENT = (409, "The patient has withdrawn consent, so this draft cannot be reviewed.")
ALREADY = (409, "This draft has already been reviewed or replaced by a newer one.")


def review_queue(factory: sessionmaker[Session], clinician: User) -> list[dict]:
    with factory.begin() as session:
        rows = session.execute(
            select(DraftSummary, IntakeRecord)
            .join(IntakeRecord, IntakeRecord.id == DraftSummary.intake_id)
            .where(DraftSummary.review_status == "pending_review")
            .order_by(DraftSummary.created_at)
        ).all()
        audit(session, clinician.id, "review.queue")
        return [
            {
                "draft_id": str(draft.id),
                "intake_id": str(intake.id),
                "version": draft.version,
                "queued_at": draft.created_at,
                "age_years": intake.age_years,
                "main_concern_preview": intake.main_concern[:80],
            }
            for draft, intake in rows
            if has_consent(session, intake.patient_id)
        ]


def review_history(factory: sessionmaker[Session], clinician: User) -> list[dict]:
    """Returns completed review decisions (approved or rejected), newest first."""
    with factory.begin() as session:
        rows = session.execute(
            select(ReviewAction, DraftSummary, IntakeRecord, User.username)
            .join(DraftSummary, DraftSummary.id == ReviewAction.draft_id)
            .join(IntakeRecord, IntakeRecord.id == DraftSummary.intake_id)
            .join(User, User.id == ReviewAction.clinician_id)
            .order_by(ReviewAction.created_at.desc(), ReviewAction.id.desc())
        ).all()
        audit(session, clinician.id, "review.history")
        return [
            {
                "draft_id": str(draft.id),
                "intake_id": str(intake.id),
                "version": action.draft_version,
                "action": action.action,
                "review_status": draft.review_status,
                "by": name,
                "comment": action.comment,
                "patient_note": action.patient_note,
                "edited": action.edited_content is not None,
                "reviewed_at": action.created_at,
                "age_years": intake.age_years,
                "main_concern_preview": intake.main_concern[:80],
            }
            for action, draft, intake, name in rows
        ]


def review_escalated(factory: sessionmaker[Session], clinician: User) -> list[dict]:
    """Read-only list of consented urgent/escalated intakes (no AI draft generated)."""
    with factory.begin() as session:
        rows = session.execute(
            select(IntakeRecord, User.username)
            .join(User, User.id == IntakeRecord.patient_id)
            .where(IntakeRecord.escalated.is_(True))
            .order_by(IntakeRecord.submitted_at.desc())
        ).all()
        audit(session, clinician.id, "review.escalated")
        return [
            {
                "intake_id": str(intake.id),
                "patient": username,
                "age_years": intake.age_years,
                "duration_days": intake.duration_days,
                "main_concern": intake.main_concern,
                "warning_signs": intake.warning_signs,
                "pregnancy_status": intake.pregnancy_status,
                "safety_flags": intake.flags,
                "safety_rules_version": intake.rules_version,
                "ai_safety": intake.ai_safety,
                "submitted_at": intake.submitted_at,
            }
            for intake, username in rows
            if has_consent(session, intake.patient_id)
        ]


def review_detail(factory: sessionmaker[Session], clinician: User,
                  draft_id: uuid.UUID) -> dict:
    problem, result = None, None
    with factory.begin() as session:
        draft = session.get(DraftSummary, draft_id)
        intake = session.get(IntakeRecord, draft.intake_id) if draft else None
        if draft is None:
            problem = NOT_FOUND
        elif not has_consent(session, intake.patient_id):
            problem = NO_CONSENT
        if problem:
            audit(session, clinician.id, "draft.review.view", draft_id, "denied")
        else:
            audit(session, clinician.id, "draft.review.view", draft_id)
            history = session.execute(
                select(ReviewAction, User.username)
                .join(User, User.id == ReviewAction.clinician_id)
                .where(ReviewAction.draft_id == draft_id)
                .order_by(ReviewAction.id)
            ).all()
            result = {
                "draft": {**view(draft, include_content=True),
                          "prompt_version": draft.prompt_version,
                          "final_content": draft.final_content},
                "patient_input": {
                    "patient": session.get(User, intake.patient_id).username,
                    "age_years": intake.age_years,
                    "main_concern": intake.main_concern,
                    "duration_days": intake.duration_days,
                    "warning_signs": intake.warning_signs,
                    "pregnancy_status": intake.pregnancy_status,
                    "safety_flags": intake.flags,
                    "safety_rules_version": intake.rules_version,
                    "ai_safety": intake.ai_safety,
                    "submitted_at": intake.submitted_at,
                },
                "research": research_view(session, intake.id),
                "history": [
                    {"action": a.action, "by": name, "comment": a.comment,
                     "patient_note": a.patient_note,
                     "draft_version": a.draft_version, "edited": a.edited_content is not None,
                     "at": a.created_at}
                    for a, name in history
                ],
            }
    if problem:
        raise HTTPException(*problem)
    return result


def decide(factory: sessionmaker[Session], clinician: User, draft_id: uuid.UUID,
           action: str, comment: str | None, edited: SummaryDraft | None,
           patient_note: str | None = None) -> dict:
    status = "approved" if action == "approve" else "rejected"
    problem, version = None, None
    with factory.begin() as session:
        draft = session.get(DraftSummary, draft_id)
        intake = session.get(IntakeRecord, draft.intake_id) if draft else None
        if draft is None:
            problem = NOT_FOUND
        elif not has_consent(session, intake.patient_id):
            problem = NO_CONSENT
        else:
            version = draft.version
            final = (edited.model_dump() if edited else draft.content) if action == "approve" else None
            # Only one reviewer can win: the update only matches a still-pending draft.
            changed = session.execute(
                update(DraftSummary)
                .where(DraftSummary.id == draft_id, DraftSummary.review_status == "pending_review")
                .values(review_status=status, final_content=final,
                        reviewed_by=clinician.id, reviewed_at=func.now())
            ).rowcount
            if changed != 1:
                problem = ALREADY
        if problem:
            audit(session, clinician.id, f"draft.{action}", draft_id, "denied")
        else:
            session.add(ReviewAction(
                draft_id=draft_id, draft_version=version, clinician_id=clinician.id,
                action=action, comment=comment,
                patient_note=(patient_note or "").strip() or None,
                edited_content=edited.model_dump() if edited else None))
            audit(session, clinician.id, f"draft.{action}", draft_id)
    if problem:
        raise HTTPException(*problem)
    return {"draft_id": str(draft_id), "version": version, "review_status": status}
