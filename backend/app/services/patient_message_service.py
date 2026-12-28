"""The text for the patient that a doctor approved. No AI is asked here.

The patient sees it only while the facts it was written from are unchanged. After a cancelled
prescription, for example, it disappears at once, because it could still name the medicine.
"""

from sqlalchemy import select
from sqlalchemy.orm import Session

from agents.patient_summary.facts import build_patient_facts
from backend.app.models import IntakeRecord, PatientMessage, PatientSummary, User
from backend.app.services.appointment_links import as_utc, clinic_day


def patient_facts(patient: User, record: dict) -> list[dict]:
    return build_patient_facts(record, patient.name)


def newest_message(session: Session, patient: User) -> tuple[PatientMessage, PatientSummary] | None:
    row = session.execute(
        select(PatientMessage, PatientSummary)
        .join(PatientSummary, PatientSummary.id == PatientMessage.summary_id)
        .join(IntakeRecord, IntakeRecord.id == PatientSummary.intake_id)
        .where(IntakeRecord.patient_id == patient.id)
        .order_by(PatientMessage.id.desc()).limit(1)).first()
    # Taking back the newest text must not bring back an older one.
    return None if row is None or row[0].withdrawn_at else (row[0], row[1])


def shown_to_patient(session: Session, patient: User, record: dict) -> dict | None:
    found = newest_message(session, patient)
    if found is None or found[1].patient_facts != patient_facts(patient, record):
        return None
    message = found[0]
    return {"id": message.id, "text": message.text,
            "doctor": session.get(User, message.approved_by).name,
            "day": clinic_day(as_utc(message.approved_at)).isoformat()}
