"""The AI summary a doctor can ask for on the brief.

Only the button asks the AI. Opening or refreshing the brief never does. The AI gets numbered
facts without the patient's name, and fixed checks drop every sentence that does not match them.
"""

import logging
import uuid

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from agents.patient_summary.agent import (
    PROMPT_VERSION, UnusableAnswer, build_prompt, parse_answer)
from agents.patient_summary.checks import CHECKS_VERSION, check_sentences
from agents.patient_summary.facts import build_facts
from backend.app.models import IntakeRecord, PatientSummary, User
from backend.app.services.accounts import audit, has_consent
from backend.app.services.llm_gateway import GatewayError, LLMGateway
from backend.app.services.record_service import doctor_record
from backend.app.services.report_service import flagged_values, sent_reports

logger = logging.getLogger(__name__)

NOT_FOUND = (404, "Not found.")
NO_CONSENT = (409, "The patient has withdrawn consent, so no AI summary can be written.")
URGENT = (409, "This patient is marked urgent. MediFlow does not use AI here: see them first.")


def _problem(session: Session, intake: IntakeRecord | None) -> tuple[int, str] | None:
    if intake is None:
        return NOT_FOUND
    if not has_consent(session, intake.patient_id):
        return NO_CONSENT
    return URGENT if intake.escalated else None


def _facts(session: Session, intake: IntakeRecord, record: dict) -> list[dict]:
    return build_facts(
        record, age_years=intake.age_years, main_concern=intake.main_concern,
        duration_days=intake.duration_days, pregnancy_status=intake.pregnancy_status,
        patient_name=session.get(User, intake.patient_id).name)


def summary_view(session: Session, intake: IntakeRecord, record: dict) -> dict | None:
    """The newest saved summary, or None. The caller must check consent first."""
    row = session.scalar(select(PatientSummary).where(PatientSummary.intake_id == intake.id)
                         .order_by(PatientSummary.id.desc()).limit(1))
    if row is None or intake.escalated:
        return None
    used = {fact_id for sentence in row.sentences for fact_id in sentence["facts"]}
    by_id = {fact["id"]: fact["text"] for fact in row.facts}
    return {
        "sentences": [{"text": sentence["text"], "from": [by_id[i] for i in sentence["facts"]]}
                      for sentence in row.sentences],
        "left_out": [fact["text"] for fact in row.facts
                     if fact["important"] and fact["id"] not in used],
        "dropped": len(row.dropped),
        "model_id": row.model_id,
        "written_at": row.created_at,
        "outdated": (row.facts, row.prompt_version, row.checks_version)
        != (_facts(session, intake, record), PROMPT_VERSION, CHECKS_VERSION),
    }


def write_summary(factory: sessionmaker[Session], gateway: LLMGateway, doctor: User,
                  intake_id: uuid.UUID) -> dict:
    saved, facts = None, []
    with factory.begin() as session:
        intake = session.get(IntakeRecord, intake_id)
        problem = _problem(session, intake)
        if not problem:
            record = _record(session, intake)
            facts = _facts(session, intake, record)
            saved = summary_view(session, intake, record)
        audit(session, doctor.id, "summary.write", intake_id, "denied" if problem else "ok")
    if problem:
        raise HTTPException(*problem)
    if saved and not saved["outdated"]:
        return saved  # nothing changed, so no AI request is spent

    # The database is not held open during the slow AI call.
    raw = gateway.complete(build_prompt(facts))
    try:
        sentences, dropped = check_sentences(parse_answer(raw), facts)
    except UnusableAnswer:
        sentences, dropped = [], ["unreadable"]
    if dropped:
        logger.warning("patient summary: dropped=%s prompt=%s", dropped, PROMPT_VERSION)
    if not sentences:
        raise GatewayError("unusable", "The AI's answer did not pass the safety checks, so it is "
                           "not shown. Use the facts above, or try again.")

    with factory.begin() as session:
        intake = session.get(IntakeRecord, intake_id)
        problem = _problem(session, intake)  # consent may have been withdrawn during the AI call
        if not problem:
            session.add(PatientSummary(
                intake_id=intake_id, facts=facts, sentences=sentences, dropped=dropped,
                model_id=gateway.model, prompt_version=PROMPT_VERSION,
                checks_version=CHECKS_VERSION, written_for=doctor.id))
            session.flush()
            saved = summary_view(session, intake, _record(session, intake))
        audit(session, doctor.id, "summary.save", intake_id, "denied" if problem else "ok")
    if problem:
        raise HTTPException(*problem)
    return saved


def _record(session: Session, intake: IntakeRecord) -> dict:
    return doctor_record(session, intake,
                         flagged_values(sent_reports(session, intake.patient_id)))
