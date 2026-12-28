import uuid
from datetime import timezone

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, sessionmaker

from backend.app.core.config import get_settings
from backend.app.core.security import read_token
from backend.app.models import AuditEvent, ConsentRecord, User

NOTICE_VERSION = "0.1-draft"
# Their passwords are in infrastructure/keycloak/mediflow-realm.json, which everybody can read.
DEMO_ACCOUNTS = ("patient_demo", "clinician_demo")
ROLE_ORDER = ("admin", "clinician", "reception", "patient")  # highest first


def audit(session: Session, actor, action: str, resource=None, outcome="ok") -> None:
    session.add(AuditEvent(
        actor_id=actor, action=action, outcome=outcome,
        resource_id=str(resource) if resource else None,
    ))


def role_from(claims: dict) -> str | None:
    roles = set((claims.get("realm_access") or {}).get("roles") or [])
    return next((role for role in ROLE_ORDER if role in roles), None)


def _ended(user: User, claims: dict) -> bool:
    """Was this token made before an admin removed this person? Tokens last five minutes."""
    at = user.signed_out_at
    if at is None:
        return False
    at = at if at.tzinfo else at.replace(tzinfo=timezone.utc)  # the test database has no zone
    return claims.get("iat", 0) <= at.timestamp()


def authenticate(factory: sessionmaker[Session], token: str | None) -> User | None:
    """Checks the Keycloak token, then finds or creates our user record."""
    claims = read_token(token) if token else None
    role = role_from(claims) if claims else None
    if not role:
        return None
    subject = claims["sub"]
    name = str(claims.get("preferred_username") or subject)[:100]
    if name in DEMO_ACCOUNTS and get_settings().online:
        return None
    full_name = " ".join(str(claims.get("name") or "").split())[:80] or None
    for _attempt in (1, 2):  # a second try covers two first requests at once
        try:
            with factory(expire_on_commit=False) as session, session.begin():
                user = session.scalar(select(User).where(User.oidc_subject == subject))
                if user is None:
                    user = User(id=uuid.uuid4(), oidc_subject=subject, username=name,
                                full_name=full_name, role=role, is_active=True)
                    session.add(user)
                    audit(session, user.id, "user.provision", user.id)
                elif _ended(user, claims):
                    return None
                elif (user.role, user.username) != (role, name):
                    if user.role != role:
                        audit(session, user.id, "user.role_sync", user.id)
                    user.role, user.username = role, name
                if user.full_name is None:
                    user.full_name = full_name
                return user if user.is_active else None
        except IntegrityError:
            continue
    return None


def has_consent(session: Session, user_id: uuid.UUID) -> bool:
    latest = session.scalars(
        select(ConsentRecord).where(ConsentRecord.user_id == user_id)
        .order_by(ConsentRecord.id.desc()).limit(1)
    ).first()
    return bool(latest and latest.granted and latest.notice_version == NOTICE_VERSION)
