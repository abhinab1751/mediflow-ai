"""What the clinic's admin can do: add and remove doctors and reception staff, and change prices.

An admin sees no patient. Keycloak decides who has which role. No AI takes part.
"""

from datetime import datetime, timezone

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

from backend.app.models import Appointment, CheckupPrice, DoctorHours, User
from backend.app.services.accounts import audit
from backend.app.services.appointment_links import as_utc
from backend.app.services.checkup_service import PACKAGES, newest_prices
from backend.app.services.keycloak_service import Keycloak

WHO = {"clinician": "a doctor", "reception": "reception staff"}
AUDIT = {"clinician": "admin.doctor", "reception": "admin.reception"}
LEFT = "This doctor has left the clinic. Please book another doctor."


def _no_longer(role: str) -> HTTPException:
    return HTTPException(404, f"This person is no longer {WHO[role]}.")


def _name(account: dict) -> str:
    parts = (account.get("firstName"), account.get("lastName"))
    return " ".join(part for part in parts if part) or account["username"]


def _coming_up(doctor_id):
    return (Appointment.doctor_id == doctor_id, Appointment.status.in_(("requested", "booked")),
            Appointment.starts_at > datetime.now(timezone.utc))


def _doctor_view(session: Session, account: dict) -> dict:
    user = session.scalar(select(User).where(User.oidc_subject == account["id"]))
    hours = session.get(DoctorHours, user.id) if user else None
    if not account.get("emailVerified"):
        status = "invited"
    elif hours is None:
        status = "no_hours"
    else:
        status = "taking" if hours.accepting else "not_taking"
    return {
        "id": account["id"],
        "name": hours.display_name if hours else _name(account),
        "email": account.get("email") or account["username"],
        "status": status,
        "speciality": hours.speciality if hours else "",
        "department": hours.department if hours else "",
        "coming_up": session.scalar(select(func.count(Appointment.id))
                                    .where(*_coming_up(user.id))) if user else 0,
    }


def list_doctors(factory: sessionmaker[Session], keycloak: Keycloak, admin: User) -> list[dict]:
    accounts = keycloak.members("clinician")
    with factory.begin() as session:
        audit(session, admin.id, "admin.doctors")
        shown = [_doctor_view(session, account) for account in accounts]
    return sorted(shown, key=lambda doctor: doctor["name"].casefold())


def list_reception(factory: sessionmaker[Session], keycloak: Keycloak, admin: User) -> list[dict]:
    accounts = keycloak.members("reception")
    with factory.begin() as session:
        audit(session, admin.id, "admin.reception")
    return sorted(({"id": account["id"], "name": _name(account),
                    "email": account.get("email") or account["username"],
                    "status": "active" if account.get("emailVerified") else "invited"}
                   for account in accounts), key=lambda person: person["name"].casefold())


def _account_problem(account: dict, roles: set[str], role: str) -> str | None:
    if "admin" in roles:
        return "This is an admin account. Please use an account with another email."
    if role in roles:
        return f"This person is already {WHO[role]}."
    if other := next((WHO[r] for r in WHO if r in roles), None):  # each person has one kind of page
        return f"This person is {other}. Please use an account with another email."
    if not account.get("enabled", True):
        return "This account is switched off."
    if not account.get("emailVerified"):  # someone else may have typed this address
        return ("This person signed up but has not confirmed the email yet. "
                "Ask them to open the link in the email first.")
    return None


def add_staff(factory: sessionmaker[Session], keycloak: Keycloak, admin: User, role: str,
              email: str, full_name: str, confirmed: bool) -> dict:
    """role is clinician or reception. result is added, invited, or confirm: the account exists and the admin must say yes."""
    account = keycloak.find(email)
    email_sent = None
    if account is None:
        account_id = keycloak.create(email, full_name)
        if account_id is None:
            raise HTTPException(409, "Someone just signed up with this email. Please try again.")
        try:
            keycloak.set_role(account_id, role, True)
        except HTTPException:
            keycloak.delete(account_id)  # or the next try would find half an account
            raise
        email_sent = keycloak.send_invite(account_id)
        result, name = "invited", full_name
    else:
        account_id, name = account["id"], _name(account)
        if problem := _account_problem(account, keycloak.roles(account_id), role):
            raise HTTPException(409, problem)
        if not confirmed:
            return {"result": "confirm", "name": name, "email": email, "email_sent": None}
        keycloak.set_role(account_id, role, True)
        keycloak.sign_out(account_id)  # the next sign-in opens the new pages
        result = "added"
    with factory.begin() as session:
        audit(session, admin.id, f"{AUDIT[role]}_add", account_id)
    return {"result": result, "name": name, "email": email, "email_sent": email_sent}


def send_invite(factory: sessionmaker[Session], keycloak: Keycloak, admin: User, role: str,
                account_id: str) -> dict:
    account = next((a for a in keycloak.members(role) if a["id"] == account_id), None)
    if account is None:
        raise _no_longer(role)
    if account.get("emailVerified"):
        raise HTTPException(409, "This person has already opened the link.")
    sent = keycloak.send_invite(account_id)
    with factory.begin() as session:
        audit(session, admin.id, f"{AUDIT[role]}_invite", account_id,
              "ok" if sent else "failed")
    return {"email_sent": sent}


def remove_doctor(factory: sessionmaker[Session], keycloak: Keycloak, admin: User,
                  account_id: str) -> dict:
    """The account stays, as a patient account. Coming appointments are cancelled."""
    if "clinician" not in keycloak.roles(account_id):
        raise _no_longer("clinician")
    cancelled = []
    with factory.begin() as session:
        user = session.scalar(select(User).where(User.oidc_subject == account_id))
        if user:
            # A patient who is booking at this moment waits here, and is then refused.
            session.scalar(select(DoctorHours).where(DoctorHours.doctor_id == user.id)
                           .with_for_update())
            cancelled = session.scalars(select(Appointment).where(*_coming_up(user.id))
                                        .with_for_update()).all()
            for row in cancelled:
                row.cancelled_by = "rejected" if row.status == "requested" else "clinic"
                row.status, row.clinic_reason = "cancelled", LEFT
        _end_role(session, keycloak, admin, user, account_id, "clinician")
    return {"cancelled": len(cancelled)}


def remove_receptionist(factory: sessionmaker[Session], keycloak: Keycloak, admin: User,
                        account_id: str) -> dict:
    """The account stays, as a patient account. Bookings that this person made stay too."""
    if "reception" not in keycloak.roles(account_id):
        raise _no_longer("reception")
    with factory.begin() as session:
        user = session.scalar(select(User).where(User.oidc_subject == account_id))
        _end_role(session, keycloak, admin, user, account_id, "reception")
    return {"removed": True}


def _end_role(session: Session, keycloak: Keycloak, admin: User, user: User | None,
              account_id: str, role: str) -> None:
    if user and user.role == role:
        user.role = "patient"
    audit(session, admin.id, f"{AUDIT[role]}_remove", account_id)
    session.flush()
    # Last, so that nothing above is saved when Keycloak does not answer.
    keycloak.sign_out(account_id)
    keycloak.set_role(account_id, role, False)
    if user:
        user.signed_out_at = datetime.now(timezone.utc)


def list_prices(factory: sessionmaker[Session], admin: User) -> list[dict]:
    with factory.begin() as session:
        audit(session, admin.id, "admin.prices")
        changes = newest_prices(session)
        return [_price_view(session, key, changes.get(key)) for key in PACKAGES]


def _price_view(session: Session, key: str, change: CheckupPrice | None) -> dict:
    package = PACKAGES[key]
    return {
        "key": key, "name": package["name"], "about": package["about"],
        "price": change.price if change else package["price"],
        "changed_at": as_utc(change.changed_at) if change else None,
        "changed_by": session.get(User, change.changed_by).name if change else None,
    }


def set_price(factory: sessionmaker[Session], admin: User, key: str, price: int) -> dict:
    """Bookings that were already made keep their own price."""
    if key not in PACKAGES:
        raise HTTPException(404, "This check-up is no longer offered.")
    with factory.begin() as session:
        change = newest_prices(session).get(key)
        if price != (change.price if change else PACKAGES[key]["price"]):
            change = CheckupPrice(package=key, price=price, changed_by=admin.id)
            session.add(change)
            session.flush()
            audit(session, admin.id, "admin.price", key)
        return _price_view(session, key, change)
