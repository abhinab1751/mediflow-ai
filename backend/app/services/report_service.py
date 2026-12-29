import logging
import uuid

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

from agents.report_summary.agent import (
    build_report_prompt,
    check_with_report,
    extract_deterministic_summary,
    parse_report_summary,
)
from agents.clinical_summary.guard import check_text
from agents.safety.rules import check_safety_text
from backend.app.models import PatientReport, User
from backend.app.services import limits
from backend.app.services.accounts import audit, has_consent
from backend.app.services.lab_service import open_order_problem
from backend.app.services.llm_gateway import answered_by

logger = logging.getLogger(__name__)

NOTICE = (
    "AI-extracted preview. Please confirm this matches your document before sending to the clinic. "
    "Not medical advice or a diagnosis."
)
FIXED_RULES = "deterministic_fallback"
NO_CONSENT_UPLOAD = (403, "Consent is required before uploading reports.")


def _deny(session: Session, actor: uuid.UUID, action: str, report_id: uuid.UUID,
          status: int, message: str) -> HTTPException:
    """Saves the audit record now, because raising the error rolls back anything unsaved."""
    audit(session, actor, action, report_id, "denied")
    session.commit()
    return HTTPException(status, message)


def current_summary(source: str, document_type: str, title: str, raw_text: str,
                    saved: dict) -> dict:
    """Reports read by the fixed rules are read again, so a better rule also helps old reports.

    What was saved with the report is not changed. Summaries written by the AI are shown as saved.
    """
    if source != FIXED_RULES:
        return saved
    return extract_deterministic_summary(document_type, title, raw_text).model_dump()


def sent_reports(session: Session, patient_id: uuid.UUID) -> list[dict]:
    """Only reports the patient checked and sent to the clinic, newest first."""
    rows = session.execute(
        select(PatientReport.id, PatientReport.title, PatientReport.document_type,
               PatientReport.report_date, PatientReport.summary, PatientReport.status,
               PatientReport.raw_text, PatientReport.summary_source,
               PatientReport.patient_note, PatientReport.safety_flags, PatientReport.confirmed_at)
        .where(PatientReport.patient_id == patient_id,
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


def flagged_values(reports: list[dict]) -> dict[str, list[str]]:
    """The values that each report itself marks as high or low, by report id."""
    return {report["report_id"]: report["flagged_values"] for report in reports}


def report_view(row: PatientReport, *, patient_name: str | None = None,
                clinician_name: str | None = None) -> dict:
    return {
        "report_id": str(row.id),
        "order_id": str(row.order_id) if row.order_id else None,
        "patient": patient_name,
        "document_type": row.document_type,
        "title": row.title,
        "filename": row.filename,
        "has_file": row.file_bytes is not None,
        "file_content_type": row.file_content_type,
        "report_date": row.report_date,
        "raw_text": row.raw_text,
        "summary": current_summary(row.summary_source, row.document_type, row.title,
                                   row.raw_text, row.summary),
        "summary_source": row.summary_source,
        "model_id": row.model_id,
        "ai_generated": True,
        "notice": NOTICE,
        "safety_escalated": row.safety_escalated,
        "safety_flags": row.safety_flags,
        "status": row.status,
        "patient_note": row.patient_note,
        "reviewed_by": clinician_name,
        "clinician_comment": row.clinician_comment,
        "created_at": row.created_at,
        "confirmed_at": row.confirmed_at,
        "reviewed_at": row.reviewed_at,
    }


def _generate_summary(gateway, document_type: str, title: str, raw_text: str):
    fallback = extract_deterministic_summary(document_type, title, raw_text)
    if gateway is not None:
        try:
            raw = gateway.complete(build_report_prompt(document_type, title, raw_text))
            parsed = parse_report_summary(raw)
            # Same backstop as intake drafts: no diagnosis, treatment advice or reassurance.
            output = " ".join([parsed.overview, *parsed.key_findings, *parsed.medications,
                               *parsed.flagged_values, *parsed.flagged_text, *parsed.questions_for_clinic,
                               *parsed.uncertainties])
            source = f"{title} {raw_text}"
            checked = check_with_report(parsed, fallback, f"{document_type} {source}")
            if checked and not check_text(output, source):
                return checked, "llm", answered_by(gateway, raw)
            logger.warning("report summary blocked by the guard, using the local extractor")
        except Exception as exc:
            # Log the error type only: the details can contain patient text.
            logger.warning("report summary fell back to the local extractor: %s",
                           type(exc).__name__)
    return fallback, FIXED_RULES, "local/rule-extractor-v0.2"


def analyze_report(
    factory: sessionmaker[Session],
    gateway,
    user: User,
    *,
    document_type: str,
    title: str,
    filename: str | None,
    report_date: str | None,
    raw_text: str,
    order_id: uuid.UUID | None = None,
) -> dict:
    # Consent comes first: without it the text must not be sent to the AI service.
    with factory.begin() as session:
        problem = None if has_consent(session, user.id) else NO_CONSENT_UPLOAD
        if not problem and order_id:
            problem = open_order_problem(session, user, order_id)
        if problem:
            audit(session, user.id, "report.analyze", outcome="denied")
    if problem:
        raise HTTPException(*problem)

    # Check deterministic safety phrases on the whole uploaded report text too
    safety = check_safety_text(f"{title}\n{raw_text}")
    limits.check(factory, user.id, "report")
    if gateway is not None and not limits.may_use_ai(factory, user.id, "report_ai"):
        gateway = None
    summary, source, model_id = _generate_summary(gateway, document_type, title, raw_text)

    with factory.begin() as session:
        if not has_consent(session, user.id):  # withdrawn during the slow AI call
            raise HTTPException(*NO_CONSENT_UPLOAD)
        row = PatientReport(
            id=uuid.uuid4(),
            patient_id=user.id,
            order_id=order_id,
            document_type=document_type,
            title=title,
            filename=filename,
            report_date=report_date,
            raw_text=raw_text,
            summary=summary.model_dump(),
            summary_source=source,
            model_id=model_id,
            safety_escalated=bool(safety["escalate"]),
            safety_flags=safety["flags"],
            status="pending_confirmation",
        )
        session.add(row)
        audit(session, user.id, "report.analyze", row.id)
        session.flush()
        session.refresh(row)
        data = report_view(row, patient_name=user.name)
        data["safety"] = safety
        return data


def confirm_report(
    factory: sessionmaker[Session],
    user: User,
    report_id: uuid.UUID,
    patient_note: str | None,
) -> dict:
    note = (patient_note or "").strip() or None
    safety = check_safety_text(note or "")  # people also write here how they feel right now
    with factory.begin() as session:
        row = session.get(PatientReport, report_id)
        if row is None or row.patient_id != user.id:
            raise _deny(session, user.id, "report.confirm", report_id, 404, "Not found.")
        if not has_consent(session, user.id):
            raise HTTPException(403, "Consent is required.")
        if row.status != "pending_confirmation":
            raise HTTPException(409, "This report has already been sent to the clinic.")
        row.status = "submitted_for_review"
        row.patient_note = note
        if safety["escalate"]:
            row.safety_escalated = True
            row.safety_flags = sorted({*row.safety_flags, *safety["flags"]})
        row.confirmed_at = func.now()
        audit(session, user.id, "report.confirm", row.id)
        session.flush()
        session.refresh(row)
        return {**report_view(row, patient_name=user.name), "note_safety": safety}


def list_patient_reports(factory: sessionmaker[Session], user: User) -> list[dict]:
    with factory.begin() as session:
        rows = session.scalars(
            select(PatientReport)
            .where(PatientReport.patient_id == user.id)
            .order_by(PatientReport.created_at.desc())
        ).all()
        audit(session, user.id, "report.list")
        result = []
        for row in rows:
            clinician_name = None
            if row.clinician_id:
                c = session.get(User, row.clinician_id)
                clinician_name = c.name if c else None
            result.append(report_view(row, patient_name=user.name, clinician_name=clinician_name))
        return result


def list_clinic_reports(factory: sessionmaker[Session], clinician: User) -> list[dict]:
    with factory.begin() as session:
        rows = session.execute(
            select(PatientReport, User.name)
            .join(User, User.id == PatientReport.patient_id)
            .where(PatientReport.status != "pending_confirmation")
            .order_by(PatientReport.confirmed_at.desc(), PatientReport.created_at.desc())
        ).all()
        audit(session, clinician.id, "report.clinic.list")
        result = []
        for row, patient_name in rows:
            if not has_consent(session, row.patient_id):
                continue
            clinician_name = None
            if row.clinician_id:
                c = session.get(User, row.clinician_id)
                clinician_name = c.name if c else None
            result.append(report_view(row, patient_name=patient_name, clinician_name=clinician_name))
        return result


def decide_report(
    factory: sessionmaker[Session],
    clinician: User,
    report_id: uuid.UUID,
    status: str,
    comment: str | None,
) -> dict:
    with factory.begin() as session:
        row = session.get(PatientReport, report_id)
        if row is None or row.status == "pending_confirmation":
            raise _deny(session, clinician.id, "report.clinic.decide", report_id, 404, "Not found.")
        if not has_consent(session, row.patient_id):
            raise HTTPException(409, "The patient has withdrawn consent.")
        row.status = status
        row.clinician_id = clinician.id
        row.clinician_comment = comment.strip() if comment and comment.strip() else None
        row.reviewed_at = func.now()
        audit(session, clinician.id, f"report.{status}", row.id)
        session.flush()
        session.refresh(row)
        patient = session.get(User, row.patient_id)
        return report_view(row, patient_name=patient.name if patient else None,
                           clinician_name=clinician.name)


def attach_report_file(
    factory: sessionmaker[Session],
    user: User,
    report_id: uuid.UUID,
    *,
    filename: str,
    content_type: str,
    data: bytes,
) -> dict:
    with factory.begin() as session:
        row = session.get(PatientReport, report_id)
        if row is None or row.patient_id != user.id:
            raise _deny(session, user.id, "report.file.upload", report_id, 404, "Not found.")
        if row.status != "pending_confirmation":
            raise HTTPException(409, "This report was already sent, so its file cannot be changed.")
        row.filename = filename[:200]
        row.file_content_type = content_type[:120]
        row.file_bytes = data
        audit(session, user.id, "report.file.upload", row.id)
        session.flush()
        session.refresh(row)
        return report_view(row, patient_name=user.name)


def get_report_file(
    factory: sessionmaker[Session],
    user: User,
    report_id: uuid.UUID,
) -> tuple[bytes, str, str]:
    with factory.begin() as session:
        row = session.get(PatientReport, report_id)
        if row is None or row.file_bytes is None:
            raise HTTPException(404, "File not found.")
        if user.role == "patient":
            if row.patient_id != user.id:
                raise _deny(session, user.id, "report.file.download", report_id, 404, "File not found.")
        elif user.role == "clinician":
            if row.status == "pending_confirmation" or not has_consent(session, row.patient_id):
                raise _deny(session, user.id, "report.file.download", report_id, 404, "File not found.")
        else:
            raise HTTPException(403, "Forbidden.")
        audit(session, user.id, "report.file.download", row.id)
        return (
            row.file_bytes,
            row.file_content_type or "application/octet-stream",
            row.filename or "report",
        )
