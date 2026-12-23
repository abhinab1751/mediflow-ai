import uuid

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

from agents.report_summary.agent import (
    build_report_prompt,
    extract_deterministic_summary,
    parse_report_summary,
)
from agents.safety.rules import check_safety
from backend.app.models import PatientReport, User
from backend.app.schemas.intake import IntakeSubmission
from backend.app.services.accounts import audit, has_consent

NOTICE = (
    "AI-extracted preview. Please confirm this matches your document before sending to the clinic. "
    "Not medical advice or a diagnosis."
)


def report_view(row: PatientReport, *, patient_name: str | None = None,
                clinician_name: str | None = None) -> dict:
    return {
        "report_id": str(row.id),
        "patient": patient_name,
        "document_type": row.document_type,
        "title": row.title,
        "filename": row.filename,
        "has_file": row.file_bytes is not None,
        "file_content_type": row.file_content_type,
        "report_date": row.report_date,
        "raw_text": row.raw_text,
        "summary": row.summary,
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
    if gateway is not None:
        try:
            raw = gateway.complete(build_report_prompt(document_type, title, raw_text))
            parsed = parse_report_summary(raw)
            return parsed, "llm", getattr(gateway, "model", None)
        except Exception:
            pass
    fallback = extract_deterministic_summary(document_type, title, raw_text)
    return fallback, "deterministic_fallback", "local/rule-extractor-v0.1"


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
) -> dict:
    # Check deterministic safety phrases on the uploaded report text too
    safety = check_safety(
        IntakeSubmission(age_years=0, duration_days=0, main_concern=raw_text[:1000])
    )
    summary, source, model_id = _generate_summary(gateway, document_type, title, raw_text)

    with factory.begin() as session:
        if not has_consent(session, user.id):
            audit(session, user.id, "report.analyze", outcome="denied")
            raise HTTPException(403, "Consent is required before uploading reports.")
        row = PatientReport(
            id=uuid.uuid4(),
            patient_id=user.id,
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
        data = report_view(row, patient_name=user.username)
        data["safety"] = safety
        return data


def confirm_report(
    factory: sessionmaker[Session],
    user: User,
    report_id: uuid.UUID,
    patient_note: str | None,
) -> dict:
    with factory.begin() as session:
        row = session.get(PatientReport, report_id)
        if row is None or row.patient_id != user.id:
            audit(session, user.id, "report.confirm", report_id, "denied")
            raise HTTPException(404, "Not found.")
        if not has_consent(session, user.id):
            raise HTTPException(403, "Consent is required.")
        if row.status != "pending_confirmation":
            raise HTTPException(409, "This report has already been sent to the clinic.")
        row.status = "submitted_for_review"
        row.patient_note = patient_note.strip() if patient_note and patient_note.strip() else None
        row.confirmed_at = func.now()
        audit(session, user.id, "report.confirm", row.id)
        session.flush()
        session.refresh(row)
        return report_view(row, patient_name=user.username)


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
                clinician_name = c.username if c else None
            result.append(report_view(row, patient_name=user.username, clinician_name=clinician_name))
        return result


def list_clinic_reports(factory: sessionmaker[Session], clinician: User) -> list[dict]:
    with factory.begin() as session:
        rows = session.execute(
            select(PatientReport, User.username)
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
                clinician_name = c.username if c else None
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
            audit(session, clinician.id, "report.clinic.decide", report_id, "denied")
            raise HTTPException(404, "Not found.")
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
        return report_view(row, patient_name=patient.username if patient else None,
                           clinician_name=clinician.username)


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
            audit(session, user.id, "report.file.upload", report_id, "denied")
            raise HTTPException(404, "Not found.")
        row.filename = filename[:200]
        row.file_content_type = content_type[:120]
        row.file_bytes = data
        audit(session, user.id, "report.file.upload", row.id)
        session.flush()
        session.refresh(row)
        return report_view(row, patient_name=user.username)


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
                audit(session, user.id, "report.file.download", report_id, "denied")
                raise HTTPException(404, "File not found.")
        elif user.role == "clinician":
            if row.status == "pending_confirmation" or not has_consent(session, row.patient_id):
                audit(session, user.id, "report.file.download", report_id, "denied")
                raise HTTPException(404, "File not found.")
        else:
            raise HTTPException(403, "Forbidden.")
        audit(session, user.id, "report.file.download", row.id)
        return (
            row.file_bytes,
            row.file_content_type or "application/octet-stream",
            row.filename or "report",
        )
