"""The AI summary a doctor can ask for on the brief.

Only the button asks the AI. Opening or refreshing the brief never does. The AI gets numbered
facts without the patient's name, and fixed checks drop every sentence that does not match them.
The same request writes a draft for the patient, which stays hidden until a doctor approves it.
"""

import logging
import uuid

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

from agents.patient_summary.agent import (
    PROMPT_VERSION, UnusableAnswer, build_prompt, parse_answer)
from agents.patient_summary.checks import CHECKS_VERSION, check_sentences, patient_text
from agents.patient_summary.facts import build_facts
from backend.app.models import IntakeRecord, PatientMessage, PatientSummary, User
from backend.app.services.accounts import audit, has_consent
from backend.app.services.llm_gateway import GatewayError, LLMGateway, answered_by
from backend.app.services.patient_message_service import (
    newest_message, patient_facts, shown_to_patient)
from backend.app.services.profile_service import DESK_NO_AI
from backend.app.services.record_service import doctor_record, patient_record
from backend.app.services.report_service import flagged_values, sent_reports

logger = logging.getLogger(__name__)

NOT_FOUND = (404, "Not found.")
NO_CONSENT = (409, "The patient has withdrawn consent, so no AI summary can be written.")
URGENT = (409, "This patient is marked urgent. MediFlow does not use AI here: see them first.")


CHANGED = (409, "The record changed after this was written. Press Write again first.")
ALREADY = (409, "This was already approved or taken back. Open the brief again.")


def _problem(session: Session, intake: IntakeRecord | None) -> tuple[int, str] | None:
    if intake is None:
        return NOT_FOUND
    if not has_consent(session, intake.patient_id):
        return NO_CONSENT
    if intake.entered_by:
        return DESK_NO_AI
    return URGENT if intake.escalated else None


def _facts(session: Session, intake: IntakeRecord, record: dict) -> list[dict]:
    return build_facts(
        record, age_years=intake.age_years, main_concern=intake.main_concern,
        duration_days=intake.duration_days, pregnancy_status=intake.pregnancy_status,
        patient_name=session.get(User, intake.patient_id).name)


def _newest(session: Session, intake: IntakeRecord) -> PatientSummary | None:
    return session.scalar(select(PatientSummary).where(PatientSummary.intake_id == intake.id)
                          .order_by(PatientSummary.id.desc()).limit(1))


def _outdated(session: Session, intake: IntakeRecord, row: PatientSummary, record: dict,
              for_patient: list[dict]) -> bool:
    return (row.facts, row.patient_facts, row.prompt_version, row.checks_version) != (
        _facts(session, intake, record), for_patient, PROMPT_VERSION, CHECKS_VERSION)


def summary_view(session: Session, intake: IntakeRecord, record: dict) -> dict | None:
    """The newest saved summary, or None. The caller must check consent first."""
    row = _newest(session, intake)
    if row is None or intake.escalated:
        return None
    patient = session.get(User, intake.patient_id)
    own_record = patient_record(session, patient.id)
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
        "outdated": _outdated(session, intake, row, record, patient_facts(patient, own_record)),
        "id": row.id,
        "patient_draft": row.patient_draft,
        # What the patient reads now, also when it was approved on another form.
        "patient_sees": shown_to_patient(session, patient, own_record),
    }


def write_summary(factory: sessionmaker[Session], gateway: LLMGateway, doctor: User,
                  intake_id: uuid.UUID) -> dict:
    saved, facts, for_patient = None, [], []
    with factory.begin() as session:
        intake = session.get(IntakeRecord, intake_id)
        problem = _problem(session, intake)
        if not problem:
            record = _record(session, intake)
            facts = _facts(session, intake, record)
            for_patient = _for_patient(session, intake)
            saved = summary_view(session, intake, record)
        audit(session, doctor.id, "summary.write", intake_id, "denied" if problem else "ok")
    if problem:
        raise HTTPException(*problem)
    if saved and not saved["outdated"]:
        return saved  # nothing changed, so no AI request is spent

    # The database is not held open during the slow AI call.
    raw = gateway.complete(build_prompt(facts, for_patient))
    try:
        for_doctor, to_patient = parse_answer(raw)
        sentences, dropped = check_sentences(for_doctor, facts)
    except UnusableAnswer:
        to_patient, sentences, dropped = [], [], ["unreadable"]
    draft, dropped_for_patient = patient_text(to_patient, for_patient)
    if dropped or dropped_for_patient:
        logger.warning("patient summary: dropped=%s for_patient=%s prompt=%s",
                       dropped, dropped_for_patient, PROMPT_VERSION)
    if not sentences:
        raise GatewayError("unusable", "The AI's answer did not pass the safety checks, so it is "
                           "not shown. Use the facts above, or try again.")

    with factory.begin() as session:
        intake = session.get(IntakeRecord, intake_id)
        problem = _problem(session, intake)  # consent may have been withdrawn during the AI call
        if not problem:
            session.add(PatientSummary(
                intake_id=intake_id, facts=facts, sentences=sentences, dropped=dropped,
                patient_facts=for_patient, patient_draft=draft,
                model_id=answered_by(gateway, raw), prompt_version=PROMPT_VERSION,
                checks_version=CHECKS_VERSION, written_for=doctor.id))
            session.flush()
            saved = summary_view(session, intake, _record(session, intake))
        audit(session, doctor.id, "summary.save", intake_id, "denied" if problem else "ok")
    if problem:
        raise HTTPException(*problem)
    return saved


def approve_for_patient(factory: sessionmaker[Session], doctor: User, intake_id: uuid.UUID,
                        summary_id: int, text: str) -> dict:
    """summary_id is the summary the doctor had open, so nothing newer is approved unread."""
    view = None
    with factory.begin() as session:
        intake = session.get(IntakeRecord, intake_id)
        problem = _problem(session, intake)
        if not problem:
            # Waits for another doctor who approves the same summary at this moment.
            session.scalar(select(PatientSummary.id).where(PatientSummary.id == summary_id)
                           .with_for_update())
            row, record = _newest(session, intake), _record(session, intake)
            if row is None or row.id != summary_id or _outdated(
                    session, intake, row, record, _for_patient(session, intake)):
                problem = CHANGED
            elif _active(session, intake, summary_id):
                problem = ALREADY
            else:
                session.add(PatientMessage(summary_id=summary_id, text=text,
                                           approved_by=doctor.id))
                session.flush()
                view = summary_view(session, intake, record)
        audit(session, doctor.id, "summary.approve", intake_id, "denied" if problem else "ok")
    if problem:
        raise HTTPException(*problem)
    return view


def take_back(factory: sessionmaker[Session], doctor: User, intake_id: uuid.UUID,
              message_id: int) -> dict:
    """Also works for an urgent patient, and after consent was withdrawn."""
    problem = None
    with factory.begin() as session:
        intake = session.get(IntakeRecord, intake_id)
        found = newest_message(session, session.get(User, intake.patient_id)) if intake else None
        if intake is None:
            problem = NOT_FOUND
        elif found is None or found[0].id != message_id:
            problem = ALREADY
        else:
            found[0].withdrawn_by, found[0].withdrawn_at = doctor.id, func.now()
        audit(session, doctor.id, "summary.take_back", intake_id, "denied" if problem else "ok")
    if problem:
        raise HTTPException(*problem)
    return {"taken_back": message_id}


def _active(session: Session, intake: IntakeRecord, summary_id: int) -> bool:
    found = newest_message(session, session.get(User, intake.patient_id))
    return found is not None and found[1].id == summary_id


def _for_patient(session: Session, intake: IntakeRecord) -> list[dict]:
    return patient_facts(session.get(User, intake.patient_id),
                         patient_record(session, intake.patient_id))


def _record(session: Session, intake: IntakeRecord) -> dict:
    return doctor_record(session, intake,
                         flagged_values(sent_reports(session, intake.patient_id)))
