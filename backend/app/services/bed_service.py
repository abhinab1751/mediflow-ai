"""The hospital's beds: who is in which bed, and which beds are free. No AI takes part.

Visitors and patients see only free, taken or cleaning. Reception also sees the name, the phone
number and the doctor, but never why someone is here.
"""

import json
import uuid
from datetime import datetime, timezone
from pathlib import Path

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, sessionmaker

from backend.app.models import (
    Admission, BedStay, DeskPatient, DischargePaper, DoctorHours, PatientProfile, User)
from backend.app.services.accounts import audit, has_consent
from backend.app.services.appointment_links import as_utc
from backend.app.services.reception_service import PHONE

# The web app reads this same file and builds the walk-through from it.
WARDS = json.loads((Path(__file__).parents[1] / "catalog/wards.json")
                   .read_text(encoding="utf-8"))["wards"]
BEDS = {f"{ward['code']}{number}": ward["name"]
        for ward in WARDS for number in range(1, ward["beds"] + 1)}
NOT_FOUND = (404, "Not found.")
NOT_FREE = (409, "This bed is not free any more. Please choose another one.")


def _status(stay: BedStay) -> str:
    return "taken" if stay.left_at is None else "cleaning"


def _in_use(session: Session) -> dict[str, BedStay]:
    return {stay.bed: stay for stay in session.scalars(
        select(BedStay).where(BedStay.ready_at.is_(None)))}


def public_beds(factory: sessionmaker[Session]) -> dict[str, str]:
    """Every bed and its status. It never says who is in a bed, or since when."""
    with factory.begin() as session:
        in_use = _in_use(session)
        return {bed: _status(in_use[bed]) if bed in in_use else "free" for bed in BEDS}


def _patient_in(session: Session, stay: BedStay) -> dict:
    admission, patient, phone, doctor = session.execute(
        select(Admission, User, PHONE, DoctorHours.display_name)
        .join(User, User.id == Admission.patient_id)
        .outerjoin(DeskPatient, DeskPatient.user_id == User.id)
        .outerjoin(PatientProfile, PatientProfile.user_id == User.id)
        .outerjoin(DoctorHours, DoctorHours.doctor_id == Admission.doctor_id)
        .where(Admission.id == stay.admission_id)).one()
    shown = has_consent(session, patient.id)
    return {
        "admission_id": str(admission.id),
        "patient": patient.name if shown else None,
        "phone": phone if shown else None,
        "doctor": doctor,
        "admitted_at": as_utc(admission.admitted_at).isoformat(),
        # Only if a doctor has signed the discharge papers, never what they say.
        "papers": session.scalar(select(DischargePaper.id).where(
            DischargePaper.admission_id == admission.id,
            DischargePaper.cancelled_at.is_(None))) is not None,
    }


def _board(session: Session) -> list[dict]:
    in_use, board = _in_use(session), []
    for bed in BEDS:
        stay = in_use.get(bed)
        status = _status(stay) if stay else "free"
        board.append({"bed": bed, "status": status,
                      "stay": _patient_in(session, stay) if status == "taken" else None})
    return board


def board(factory: sessionmaker[Session], staff: User) -> list[dict]:
    with factory.begin() as session:
        audit(session, staff.id, "beds.board")
        return _board(session)


def _change(factory: sessionmaker[Session], staff: User, action: str, resource, work) -> list[dict]:
    """Runs one change and gives the new board. work returns what is wrong, or None."""
    try:
        with factory.begin() as session:
            problem = work(session, datetime.now(timezone.utc))
            audit(session, staff.id, action, resource, "denied" if problem else "ok")
            session.flush()
            result = None if problem else _board(session)
    except IntegrityError:
        problem = NOT_FREE  # the database refused, because someone else was faster
    if problem:
        raise HTTPException(*problem)
    return result


def _bed_problem(session: Session, bed: str) -> tuple[int, str] | None:
    if bed not in BEDS:
        return NOT_FOUND
    return NOT_FREE if bed in _in_use(session) else None


def admit(factory: sessionmaker[Session], staff: User, patient_id: uuid.UUID,
          doctor_id: uuid.UUID, bed: str) -> list[dict]:
    def work(session: Session, now: datetime):
        # Two receptionists who admit the same patient wait for each other here.
        patient = session.scalar(select(User).where(User.id == patient_id).with_for_update())
        doctor = session.get(User, doctor_id)
        if (patient is None or patient.role != "patient" or not patient.is_active
                or doctor is None or doctor.role != "clinician" or not doctor.is_active
                or session.get(DoctorHours, doctor_id) is None):
            return NOT_FOUND
        if not has_consent(session, patient.id):
            return 409, "This patient has withdrawn consent, so no bed can be given here."
        here = session.scalar(
            select(BedStay.bed).join(Admission, Admission.id == BedStay.admission_id)
            .where(Admission.patient_id == patient.id, Admission.discharged_at.is_(None),
                   BedStay.left_at.is_(None)))
        if here:
            return 409, f"This patient is already in bed {here}. Move them from there instead."
        if problem := _bed_problem(session, bed):
            return problem
        admission = Admission(id=uuid.uuid4(), patient_id=patient.id, doctor_id=doctor.id,
                              admitted_at=now, admitted_by=staff.id)
        session.add(admission)
        session.flush()
        session.add(BedStay(admission_id=admission.id, bed=bed, came_at=now))
        return None

    return _change(factory, staff, "beds.admit", patient_id, work)


def _open_stay(session: Session, admission_id: uuid.UUID) -> tuple[Admission, BedStay] | None:
    admission = session.scalar(select(Admission).where(
        Admission.id == admission_id, Admission.discharged_at.is_(None)).with_for_update())
    if admission is None:
        return None
    return admission, session.scalars(select(BedStay).where(
        BedStay.admission_id == admission.id, BedStay.left_at.is_(None))).one()


def move(factory: sessionmaker[Session], staff: User, admission_id: uuid.UUID,
         bed: str) -> list[dict]:
    """The old bed must be cleaned before anyone else gets it."""
    def work(session: Session, now: datetime):
        found = _open_stay(session, admission_id)
        if found is None:
            return NOT_FOUND
        _, stay = found
        if stay.bed == bed:
            return None  # a second click changes nothing
        if problem := _bed_problem(session, bed):
            return problem
        stay.left_at = now
        session.add(BedStay(admission_id=admission_id, bed=bed, came_at=now))
        return None

    return _change(factory, staff, "beds.move", admission_id, work)


def discharge(factory: sessionmaker[Session], staff: User, admission_id: uuid.UUID) -> list[dict]:
    def work(session: Session, now: datetime):
        found = _open_stay(session, admission_id)
        if found is None:  # a second click changes nothing
            return None if session.get(Admission, admission_id) else NOT_FOUND
        admission, stay = found
        admission.discharged_at, admission.discharged_by = now, staff.id
        stay.left_at = now
        return None

    return _change(factory, staff, "beds.discharge", admission_id, work)


def ready(factory: sessionmaker[Session], staff: User, bed: str) -> list[dict]:
    """The bed is clean. A second click changes nothing."""
    def work(session: Session, now: datetime):
        if bed not in BEDS:
            return NOT_FOUND
        stay = session.scalar(select(BedStay).where(
            BedStay.bed == bed, BedStay.ready_at.is_(None)).with_for_update())
        if stay and stay.left_at is None:
            return 409, "A patient is still in this bed."
        if stay:
            stay.ready_at = now
        return None

    return _change(factory, staff, "beds.ready", bed, work)
