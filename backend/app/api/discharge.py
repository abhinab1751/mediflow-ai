import uuid

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session, sessionmaker

from backend.app.api.deps import current_clinician, current_patient
from backend.app.api.reports import optional_gateway
from backend.app.db.session import get_session_factory
from backend.app.models import User
from backend.app.schemas.discharge import NoteIn, PaperIn
from backend.app.schemas.prescription import CancelIn
from backend.app.services import discharge_service as service
from backend.app.services.llm_gateway import LLMGateway

router = APIRouter(tags=["discharge"])


@router.get("/discharge-papers")
def my_papers(
    user: User = Depends(current_patient),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> list[dict]:
    return service.my_papers(factory, user)


@router.get("/review/stays")
def stays(
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> list[dict]:
    return service.list_stays(factory, clinician)


@router.get("/review/stays/{admission_id}")
def stay(
    admission_id: uuid.UUID,
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.open_stay(factory, clinician, admission_id)


@router.post("/review/stays/{admission_id}/notes")
def add_note(
    admission_id: uuid.UUID,
    data: NoteIn,
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.add_note(factory, clinician, admission_id, data.note_id, data.text)


@router.post("/review/stays/{admission_id}/notes/{note_id}/remove")
def remove_note(
    admission_id: uuid.UUID,
    note_id: uuid.UUID,
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.remove_note(factory, clinician, admission_id, note_id)


@router.post("/review/stays/{admission_id}/draft")
def write_draft(
    admission_id: uuid.UUID,
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
    gateway: LLMGateway | None = Depends(optional_gateway),
) -> dict:
    return service.write_draft(factory, gateway, clinician, admission_id)


@router.post("/review/stays/{admission_id}/papers")
def sign(
    admission_id: uuid.UUID,
    data: PaperIn,
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.sign(factory, clinician, admission_id, data)


@router.post("/review/stays/{admission_id}/papers/{paper_id}/cancel")
def cancel(
    admission_id: uuid.UUID,
    paper_id: uuid.UUID,
    data: CancelIn,
    clinician: User = Depends(current_clinician),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.cancel(factory, clinician, admission_id, paper_id, data.reason)
