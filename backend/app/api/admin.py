import uuid

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session, sessionmaker

from backend.app.api.deps import current_admin
from backend.app.db.session import get_session_factory
from backend.app.models import User
from backend.app.schemas.admin import DoctorIn, PriceIn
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
    data: DoctorIn,
    admin: User = Depends(current_admin),
    keycloak: Keycloak = Depends(get_keycloak),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.add_doctor(factory, keycloak, admin, data.email, data.full_name,
                              data.confirmed)


@router.post("/doctors/{account_id}/invite")
def send_invite(
    account_id: uuid.UUID,
    admin: User = Depends(current_admin),
    keycloak: Keycloak = Depends(get_keycloak),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.send_invite(factory, keycloak, admin, str(account_id))


@router.delete("/doctors/{account_id}")
def remove_doctor(
    account_id: uuid.UUID,
    admin: User = Depends(current_admin),
    keycloak: Keycloak = Depends(get_keycloak),
    factory: sessionmaker[Session] = Depends(get_session_factory),
) -> dict:
    return service.remove_doctor(factory, keycloak, admin, str(account_id))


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
