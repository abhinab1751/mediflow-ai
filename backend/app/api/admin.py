import uuid

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session, sessionmaker

from backend.app.api.deps import current_admin
from backend.app.db.session import get_session_factory
from backend.app.models import User
from backend.app.schemas.admin import PriceIn, StaffIn
from backend.app.services import admin_service as service
from backend.app.services.keycloak_service import Keycloak, get_keycloak

router = APIRouter(prefix="/admin", tags=["admin"])


@router.get("/doctors")
def doctors(
    admin: User = Depends(current_admin),
    keycloak: Keycloak = Depends(get_keycloak),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> list[dict]:
    return service.list_doctors(factory, keycloak, admin)


@router.post("/doctors")
def add_doctor(
    data: StaffIn,
    admin: User = Depends(current_admin),
    keycloak: Keycloak = Depends(get_keycloak),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.add_staff(factory, keycloak, admin, "clinician", data.email, data.full_name,
                             data.confirmed)


@router.post("/doctors/{account_id}/invite")
def send_invite(
    account_id: uuid.UUID,
    admin: User = Depends(current_admin),
    keycloak: Keycloak = Depends(get_keycloak),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.send_invite(factory, keycloak, admin, "clinician", str(account_id))


@router.delete("/doctors/{account_id}")
def remove_doctor(
    account_id: uuid.UUID,
    admin: User = Depends(current_admin),
    keycloak: Keycloak = Depends(get_keycloak),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.remove_doctor(factory, keycloak, admin, str(account_id))


@router.get("/reception")
def reception(
    admin: User = Depends(current_admin),
    keycloak: Keycloak = Depends(get_keycloak),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> list[dict]:
    return service.list_reception(factory, keycloak, admin)


@router.post("/reception")
def add_receptionist(
    data: StaffIn,
    admin: User = Depends(current_admin),
    keycloak: Keycloak = Depends(get_keycloak),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.add_staff(factory, keycloak, admin, "reception", data.email, data.full_name,
                             data.confirmed)


@router.post("/reception/{account_id}/invite")
def send_reception_invite(
    account_id: uuid.UUID,
    admin: User = Depends(current_admin),
    keycloak: Keycloak = Depends(get_keycloak),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.send_invite(factory, keycloak, admin, "reception", str(account_id))


@router.delete("/reception/{account_id}")
def remove_receptionist(
    account_id: uuid.UUID,
    admin: User = Depends(current_admin),
    keycloak: Keycloak = Depends(get_keycloak),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.remove_receptionist(factory, keycloak, admin, str(account_id))


@router.get("/prices")
def prices(
    admin: User = Depends(current_admin),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> list[dict]:
    return service.list_prices(factory, admin)


@router.put("/prices/{key}")
def set_price(
    key: str,
    data: PriceIn,
    admin: User = Depends(current_admin),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.set_price(factory, admin, key, data.price)
