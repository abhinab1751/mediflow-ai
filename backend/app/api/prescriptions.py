import uuid

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session, sessionmaker

from backend.app.api.deps import current_clinician, current_patient
from backend.app.db.session import get_session_factory
from backend.app.models import User
from backend.app.schemas.prescription import CancelIn, PrescriberIn, PrescriptionIn, SignIn
from backend.app.services import prescription_service as service

router = APIRouter(tags=["prescriptions"])


@router.get("/prescriptions")
def my_prescriptions(
    user: User = Depends(current_patient),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> list[dict]:
    return service.my_prescriptions(factory, user)


@router.get("/review/prescriber")
def my_details(
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict | None:
    """Nothing until the doctor has saved them once."""
    return service.my_details(factory, clinician)


@router.put("/review/prescriber")
def save_prescriber(
    data: PrescriberIn,
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.save_prescriber(factory, clinician, data)


@router.get("/review/intakes/{intake_id}/prescription")
def start(
    intake_id: uuid.UUID,
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.start(factory, clinician, intake_id)


@router.post("/review/intakes/{intake_id}/prescription/check")
def check(
    intake_id: uuid.UUID,
    data: PrescriptionIn,
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.check(factory, clinician, intake_id, data)


@router.post("/review/intakes/{intake_id}/prescription/sign")
def sign(
    intake_id: uuid.UUID,
    data: SignIn,
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.sign(factory, clinician, intake_id, data)


@router.post("/review/prescriptions/{prescription_id}/cancel")
def cancel(
    prescription_id: uuid.UUID,
    data: CancelIn,
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.cancel(factory, clinician, prescription_id, data.reason)
