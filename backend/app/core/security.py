"""Checks access tokens issued by Keycloak (OpenID Connect)."""

from functools import lru_cache

import jwt
from fastapi.security import OAuth2AuthorizationCodeBearer
from jwt import PyJWKClient

from backend.app.core.config import get_settings


def _oidc_url(path: str) -> str:
    return f"{get_settings().oidc_issuer}/protocol/openid-connect/{path}"


bearer = OAuth2AuthorizationCodeBearer(
    authorizationUrl=_oidc_url("auth"), tokenUrl=_oidc_url("token"), auto_error=False
)


@lru_cache
def _jwks() -> PyJWKClient:
    # Keys are cached, so a short Keycloak outage does not break logins.
    return PyJWKClient(_oidc_url("certs"), timeout=3)


def signing_key(token: str):
    return _jwks().get_signing_key_from_jwt(token).key


def read_token(token: str) -> dict | None:
    """Returns the claims of a valid token, otherwise None."""
    settings = get_settings()
    try:
        return jwt.decode(
            token,
            signing_key(token),
            algorithms=["RS256"],
            audience=settings.oidc_audience,
            issuer=settings.oidc_issuer,
            options={"require": ["exp", "iss", "aud", "sub"]},
        )
    except jwt.PyJWTError:
        return None
