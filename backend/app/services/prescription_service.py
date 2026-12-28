"""Digital prescriptions. The doctor writes and signs them. No AI takes part."""

import secrets
import uuid
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from agents.safety.medicines import check_medicines
from backend.app.models import (
    DoctorHours, IntakeRecord, PatientProfile, Prescriber, Prescription, User, Visit)
from backend.app.schemas.prescription import PrescriberIn, PrescriptionIn, SignIn
from backend.app.services.accounts import audit, has_consent
from backend.app.services.appointment_links import as_utc, clinic_day, clock
from backend.app.services.profile_service import for_desk, for_doctor, listed
from backend.app.services.visit_service import visit_status

LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"  # without 0/O and 1/I/L, which look alike
NOT_FOUND = (404, "Not found.")
DETAILS = ("full_name", "qualification", "registration_number", "council", "clinic_name",
           "clinic_address", "signature")  # printed on every page
PROFILE = (*DETAILS, "speciality", "languages", "photo")


def new_number(prefix: str) -> str:
    return f"{prefix}-" + "".join(secrets.choice(LETTERS) for _ in range(8))


def _view(row: Prescription) -> dict:
    signed_at = as_utc(row.signed_at)
    return {
        "id": str(row.id),
        "number": row.number,
        "intake_id": str(row.intake_id),
        "signed_at": signed_at,
        "signed_day": clinic_day(signed_at).isoformat(),
        "signed_time": clock(signed_at),
        "cancelled": row.cancelled_at is not None,
        "cancel_reason": row.cancel_reason,
        **row.content,
    }


def prescriber_details(row: Prescriber | None) -> dict | None:
    return {field: getattr(row, field) for field in DETAILS} if row else None


def doctor_profile(row: Prescriber | None) -> dict | None:
    return {field: getattr(row, field) for field in PROFILE} if row else None


def _of_patient(session: Session, patient_id: uuid.UUID) -> list[Prescription]:
    return list(session.scalars(
        select(Prescription).where(Prescription.patient_id == patient_id)
        .order_by(Prescription.signed_at.desc())))


def _still_taking(rows: list[Prescription]) -> list[dict]:
    now = datetime.now(timezone.utc)
    return [medicine for row in rows if row.cancelled_at is None
            for medicine in row.content["medicines"]
            if as_utc(row.signed_at) + timedelta(days=medicine["days"]) > now]


def access_problem(session: Session, intake: IntakeRecord | None) -> tuple[int, str] | None:
    if intake is None:
        return NOT_FOUND
    if not has_consent(session, intake.patient_id):
        return 409, "The patient has withdrawn consent, so this page cannot be opened."
    return None


def not_seen(session: Session, intake: IntakeRecord) -> str | None:
    visit = session.scalar(select(Visit).where(Visit.intake_id == intake.id))
    if visit_status(visit) == "waiting":
        return "Press Call in first. You can only do this for a patient you have seen."
    return None


def start(factory: sessionmaker[Session], doctor: User, intake_id: uuid.UUID) -> dict:
    """Everything the prescription page needs for one patient."""
    data = None
    with factory.begin() as session:
        intake = session.get(IntakeRecord, intake_id)
        problem = access_problem(session, intake)
        if not problem:
            rows = _of_patient(session, intake.patient_id)
            last = rows[0].content if rows else None
            data = {
                "patient": session.get(User, intake.patient_id).name,
                "age_years": intake.age_years,
                "pregnancy_status": intake.pregnancy_status,
                "main_concern": intake.main_concern,
                "not_seen": not_seen(session, intake),
                "prescriber": doctor_profile(session.get(Prescriber, doctor.id)),
                "profile": for_doctor(session, intake.patient_id),
                "desk": for_desk(session, intake),
                "last": {"name": last["patient"]["name"], "address": last["patient"]["address"],
                         "sex": last["patient"]["sex"], "allergies": last["allergies"]}
                if last else None,
                "prescriptions": [{**_view(row), "mine": row.doctor_id == doctor.id}
                                  for row in rows],
            }
        audit(session, doctor.id, "prescription.open", intake_id, "denied" if problem else "ok")
    if problem:
        raise HTTPException(*problem)
    return data


def my_details(factory: sessionmaker[Session], doctor: User) -> dict | None:
    with factory.begin() as session:
        audit(session, doctor.id, "prescriber.open")
        return doctor_profile(session.get(Prescriber, doctor.id))


def save_prescriber(factory: sessionmaker[Session], doctor: User, data: PrescriberIn) -> dict:
    with factory.begin() as session:
        row = session.merge(Prescriber(doctor_id=doctor.id, **data.model_dump()))
        session.get(User, doctor.id).full_name = data.full_name
        if hours := session.get(DoctorHours, doctor.id):  # what patients see when they book
            hours.display_name = data.full_name
            hours.speciality = data.speciality or hours.speciality
        audit(session, doctor.id, "prescriber.save")
        session.flush()
        return doctor_profile(row)


def _check(session: Session, intake: IntakeRecord, data: PrescriptionIn) -> dict:
    """What the patient wrote in the profile counts too, even if the doctor did not type it.

    A patient without an account has no profile. Then the form of this visit counts.
    """
    profile, asked = session.get(PatientProfile, intake.patient_id), intake.asked or {}
    source = "the patient's profile" if profile else "the form of this visit"
    saved = profile.allergies if profile else asked.get("allergies", "")
    medicines = profile.medicines if profile else asked.get("medicines", "")
    allergies = data.allergies
    if saved.casefold() not in allergies.casefold():
        allergies = f"{allergies}, {saved}" if allergies else saved
    current = _still_taking(_of_patient(session, intake.patient_id))
    current += [{"name": name, "where": f" (from {source})"} for name in listed(medicines)]
    result = check_medicines(
        [m.model_dump() for m in data.medicines], allergies=allergies,
        age_years=intake.age_years, pregnancy_status=intake.pregnancy_status, current=current)
    if saved and data.no_allergies:
        result["warnings"].insert(0, {
            "id": f"profile:{saved.casefold()}", "kind": "allergy",
            "message": f"You ticked no known allergies, but {source} says \"{saved}\"."})
    return result


def check(factory: sessionmaker[Session], doctor: User, intake_id: uuid.UUID,
          data: PrescriptionIn) -> dict:
    with factory.begin() as session:
        intake = session.get(IntakeRecord, intake_id)
        problem = access_problem(session, intake)
        result = None if problem else _check(session, intake, data)
        audit(session, doctor.id, "prescription.check", intake_id, "denied" if problem else "ok")
    if problem:
        raise HTTPException(*problem)
    return result


def sign(factory: sessionmaker[Session], doctor: User, intake_id: uuid.UUID,
         data: SignIn) -> dict:
    result = None
    with factory.begin() as session:
        # Signing for one patient happens one at a time, so a double click cannot sign twice
        # and two doctors cannot miss each other's medicines.
        intake = session.get(IntakeRecord, intake_id)
        problem = access_problem(session, intake)
        if not problem:
            session.scalar(select(User).where(User.id == intake.patient_id)
                           .with_for_update(key_share=True))
            row = session.get(Prescription, data.prescription_id)
            if row is None:
                problem, row = _sign(session, doctor, intake, data)
            elif (row.doctor_id, row.intake_id) != (doctor.id, intake.id):
                problem = NOT_FOUND
            result = None if problem else _view(row)
        audit(session, doctor.id, "prescription.sign", data.prescription_id,
              "denied" if problem else "ok")
    if problem:
        raise HTTPException(*problem)
    return result


def _sign(session: Session, doctor: User, intake: IntakeRecord,
          data: SignIn) -> tuple[tuple[int, str] | None, Prescription | None]:
    prescriber = session.get(Prescriber, doctor.id)
    if prescriber is None:
        return (409, "Please save your registration number and signature first."), None
    if waiting := not_seen(session, intake):
        return (409, waiting), None
    checked = _check(session, intake, data)
    if checked["blocked"]:
        return (409, " ".join(checked["blocked"])), None
    if {w["id"] for w in checked["warnings"]} - set(data.accepted):
        return (409, "There are new warnings. Please check the prescription again."), None
    row = Prescription(
        id=data.prescription_id, number=new_number("RX"), intake_id=intake.id,
        patient_id=intake.patient_id, doctor_id=doctor.id,
        content={
            "doctor": prescriber_details(prescriber),
            "patient": {"name": data.patient_name, "address": data.patient_address,
                        "age_years": intake.age_years, "sex": data.sex},
            "allergies": data.allergies,  # empty means: asked, and none known
            "diagnosis": data.diagnosis,
            "medicines": [m.model_dump() for m in data.medicines],
            "advice": data.advice.strip(),
            "follow_up_days": data.follow_up_days,
        },
        warnings=checked["warnings"], rules_version=checked["rules_version"])
    session.add(row)
    session.flush()
    session.refresh(row)
    return None, row


def cancel(factory: sessionmaker[Session], doctor: User, prescription_id: uuid.UUID,
           reason: str) -> dict:
    problem, result = None, None
    with factory.begin() as session:
        row = session.scalar(select(Prescription).where(Prescription.id == prescription_id)
                             .with_for_update())
        if row is None or row.doctor_id != doctor.id:
            problem = NOT_FOUND
        else:
            if row.cancelled_at is None:  # the first reason stays
                row.cancelled_at, row.cancel_reason = datetime.now(timezone.utc), reason
                session.flush()
            result = _view(row)
        audit(session, doctor.id, "prescription.cancel", prescription_id,
              "denied" if problem else "ok")
    if problem:
        raise HTTPException(*problem)
    return result


def pages_of(session: Session, patient_id: uuid.UUID) -> list[dict]:
    """Every prescription of one patient, newest first. A doctor needs the patient's consent."""
    return [_view(row) for row in _of_patient(session, patient_id)]


def my_prescriptions(factory: sessionmaker[Session], patient: User) -> list[dict]:
    """A patient always sees their own, also after withdrawing consent."""
    with factory.begin() as session:
        audit(session, patient.id, "prescription.list")
        return pages_of(session, patient.id)
