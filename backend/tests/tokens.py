"""Makes fake Keycloak tokens for tests. Nothing here is a real key."""

import time

import jwt
from cryptography.hazmat.primitives.asymmetric import rsa

KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
OTHER_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
ISSUER = "http://127.0.0.1:8080/realms/mediflow"
AUDIENCE = "mediflow-api"


def make_token(username, roles=("patient",), key=KEY, **claims) -> str:
    now = int(time.time())
    payload = {
        "sub": f"subject-{username}",
        "preferred_username": username,
        "iss": ISSUER,
        "aud": AUDIENCE,
        "iat": now,
        "exp": now + 300,
        "realm_access": {"roles": list(roles)},
    } | claims
    return jwt.encode(payload, key, algorithm="RS256")


def auth(username, roles=("patient",), **kwargs) -> dict:
    return {"Authorization": f"Bearer {make_token(username, roles, **kwargs)}"}
