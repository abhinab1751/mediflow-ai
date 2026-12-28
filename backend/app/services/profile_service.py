"""The patient's own profile. No AI takes part."""

import re
import uuid
from datetime import date

from fastapi import HTTPException
from sqlalchemy.orm import Session, sessionmaker

from backend.app.models import DeskPatient, IntakeRecord, PatientProfile, User
from backend.app.schemas.profile import ProfileIn
from backend.app.services.accounts import audit, has_consent
from backend.app.services.appointment_links import clinic_day

NO_CONSENT = (403, "Consent is required. You can give it under Privacy & consent.")
DESK_NO_AI = (409, "This patient has no account and has not agreed to AI, so AI is not used here.")
FIELDS = tuple(ProfileIn.model_fields)


def age_on(day: date, born: date) -> int:
    return day.year - born.year - ((day.month, day.day) < (born.month, born.day))


def listed(text: str) -> list[str]:
    """Medicines written with commas or on separate lines."""
    return [part.strip() for part in re.split(r"[,;\n]", text) if part.strip()]


def _view(row: PatientProfile) -> dict:
    return {**{field: getattr(row, field) for field in FIELDS},
            "age_years": age_on(clinic_day(), row.date_of_birth)}


def for_doctor(session: Session, patient_id: uuid.UUID) -> dict | None:
    """The caller must check the patient's consent first."""
    row = session.get(PatientProfile, patient_id)
    return _view(row) if row else None


def for_desk(session: Session, intake: IntakeRecord) -> dict | None:
    """For a patient without an account: the phone number, and what the doctor asked at the
    start of this visit. The caller must check the patient's consent first."""
    row = session.get(DeskPatient, intake.patient_id)
    if row is None:
        return None
    return {"phone": row.phone,
            **(intake.asked or {"allergies": "", "medicines": "", "conditions": ""})}


def my_profile(factory: sessionmaker[Session], patient: User) -> dict | None:
    """A patient always sees their own, also after withdrawing consent."""
    with factory.begin() as session:
        audit(session, patient.id, "profile.open")
        return for_doctor(session, patient.id)


def save_profile(factory: sessionmaker[Session], patient: User, data: ProfileIn) -> dict:
    problem, result = None, None
    if data.date_of_birth > clinic_day():
        raise HTTPException(422, "The date of birth is in the future.")
    with factory.begin() as session:
        if has_consent(session, patient.id):
            row = session.merge(PatientProfile(user_id=patient.id, **data.model_dump()))
            session.get(User, patient.id).full_name = data.full_name
            session.flush()
            result = _view(row)
        else:
            problem = NO_CONSENT
        audit(session, patient.id, "profile.save", outcome="denied" if problem else "ok")
    if problem:
        raise HTTPException(*problem)
    return result


def save_language(factory: sessionmaker[Session], patient: User, language: str) -> dict:
    """Changes nothing else, so an old page can never bring back old allergies."""
    problem, result = None, None
    with factory.begin() as session:
        row = session.get(PatientProfile, patient.id)
        if not has_consent(session, patient.id):
            problem = NO_CONSENT
        elif row is None:
            problem = (404, "Save your profile first.")
        else:
            row.language = language
            session.flush()
            result = _view(row)
        audit(session, patient.id, "profile.language", outcome="denied" if problem else "ok")
    if problem:
        raise HTTPException(*problem)
    return result
