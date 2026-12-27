"""The one-page brief a doctor reads before calling a patient in. No AI call is made here."""

import uuid

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from agents.care_coordination.brief import questions_to_ask
from agents.care_coordination.handover import build_note
from backend.app.models import (
    DraftSummary, Handover, IntakeRecord, PatientReport, ReviewAction, User, Visit)
from backend.app.services.accounts import audit, has_consent
from backend.app.services.profile_service import for_doctor
from backend.app.services.record_service import doctor_record
from backend.app.services.report_service import current_summary
from backend.app.services.visit_service import ai_check, visit_status

MAX_ITEMS = 5  # keeps the brief on one page; the totals are always shown


def patient_brief(factory: sessionmaker[Session], clinician: User,
                  intake_id: uuid.UUID) -> dict:
    problem, data = None, None
    with factory.begin() as session:
        intake = session.get(IntakeRecord, intake_id)
        if intake is None:
            problem = (404, "Not found.")
        elif not has_consent(session, intake.patient_id):
            problem = (409, "The patient has withdrawn consent, so this brief cannot be opened.")
        else:
            data = _brief(session, intake)
        audit(session, clinician.id, "visit.brief", intake_id, "denied" if problem else "ok")
    if problem:
        raise HTTPException(*problem)
    return data


def _brief(session: Session, intake: IntakeRecord) -> dict:
    visit = session.scalar(select(Visit).where(Visit.intake_id == intake.id))
    handover = session.scalar(select(Handover).where(Handover.intake_id == intake.id))
    draft = session.scalar(select(DraftSummary).where(DraftSummary.intake_id == intake.id)
                           .order_by(DraftSummary.version.desc()).limit(1))
    reports = _reports(session, intake)
    past = _past_visits(session, intake)
    note = build_note(
        age_years=intake.age_years, duration_days=intake.duration_days,
        main_concern=intake.main_concern, flags=intake.flags, ticked=intake.warning_signs,
        ai_signs=[item["sign"] for item in (intake.ai_safety or {}).get("signs", [])],
        pregnancy_status=intake.pregnancy_status,
        weeks_pregnant=handover.weeks_pregnant if handover else None,
        days_since_birth=handover.days_since_birth if handover else None,
        started=handover.started if handover else None)
    return {
        "intake_id": str(intake.id),
        "patient": session.get(User, intake.patient_id).name,
        "profile": for_doctor(session, intake.patient_id),
        "token": visit.token if visit else None,
        "status": visit_status(visit),
        "urgent": intake.escalated,
        "ai_check": ai_check(intake),
        "submitted_at": intake.submitted_at,
        "record": doctor_record(session, intake, {
            report["report_id"]: report["flagged_values"] for report in reports}),
        "note": note,
        "questions": questions_to_ask(
            pregnancy_status=intake.pregnancy_status, weeks_pregnant=note["weeks_pregnant"],
            days_since_birth=note["days_since_birth"], started=note["started"],
            has_medicines=any(report["medications"] for report in reports),
            has_past_visits=bool(past)),
        "reports": reports[:MAX_ITEMS],
        "reports_total": len(reports),
        "past_visits": past[:MAX_ITEMS],
        "past_visits_total": len(past),
        "draft_id": str(draft.id) if draft else None,
        "draft_status": draft.review_status if draft else None,
    }


def _reports(session: Session, intake: IntakeRecord) -> list[dict]:
    """Only reports the patient checked and sent to the clinic, newest first."""
    rows = session.execute(
        select(PatientReport.id, PatientReport.title, PatientReport.document_type,
               PatientReport.report_date, PatientReport.summary, PatientReport.status,
               PatientReport.raw_text, PatientReport.summary_source,
               PatientReport.patient_note, PatientReport.safety_flags, PatientReport.confirmed_at)
        .where(PatientReport.patient_id == intake.patient_id,
               PatientReport.status != "pending_confirmation")
        .order_by(PatientReport.confirmed_at.desc())).all()
    summaries = [current_summary(row.summary_source, row.document_type, row.title, row.raw_text,
                                 row.summary) for row in rows]
    return [{
        "report_id": str(row.id),
        "title": row.title,
        "document_type": row.document_type,
        "report_date": row.report_date,
        "sent_at": row.confirmed_at,
        "status": row.status,
        "patient_note": row.patient_note,
        "safety_flags": row.safety_flags,
        "flagged_values": summary.get("flagged_values", []),
        "flagged_text": summary.get("flagged_text", []),
        "medications": summary.get("medications", []),
    } for row, summary in zip(rows, summaries)]


def _past_visits(session: Session, intake: IntakeRecord) -> list[dict]:
    earlier = session.scalars(
        select(IntakeRecord).where(IntakeRecord.patient_id == intake.patient_id,
                                   IntakeRecord.id != intake.id,
                                   IntakeRecord.submitted_at <= intake.submitted_at)
        .order_by(IntakeRecord.submitted_at.desc())).all()
    notes = {intake_id: text for intake_id, text in session.execute(
        select(DraftSummary.intake_id, ReviewAction.patient_note)
        .join(ReviewAction, ReviewAction.draft_id == DraftSummary.id)
        .where(DraftSummary.intake_id.in_([row.id for row in earlier]),
               ReviewAction.patient_note.is_not(None))
        .order_by(ReviewAction.id))}  # later notes replace earlier ones
    return [{
        "intake_id": str(row.id),
        "submitted_at": row.submitted_at,
        "main_concern": row.main_concern,
        "urgent": row.escalated,
        "clinician_note": notes.get(row.id),
    } for row in earlier]
