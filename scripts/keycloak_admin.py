"""The small part of Keycloak's admin API that our scripts need."""

import sys
import time

import httpx

from backend.app.core.config import get_settings

NOT_STARTED = "Keycloak did not answer. Is Docker running? Try: docker compose up -d"


class Keycloak:
    def __init__(self, wait_seconds: int = 0):
        settings = get_settings()
        self.server, self.realm = settings.oidc_issuer.split("/realms/")
        self.http = httpx.Client(timeout=15)
        self._wait(wait_seconds)
        reply = self.http.post(f"{self.server}/realms/master/protocol/openid-connect/token", data={
            "grant_type": "password", "client_id": "admin-cli", "username": "admin",
            "password": settings.keycloak_admin_password.get_secret_value()})
        if reply.status_code != 200:
            sys.exit("Keycloak refused the admin password. KEYCLOAK_ADMIN_PASSWORD in .env must be "
                     "the one that was used when Keycloak first started.")
        self.http.headers["Authorization"] = f"Bearer {reply.json()['access_token']}"

    def _wait(self, seconds: int) -> None:
        end = time.monotonic() + seconds
        while True:
            try:
                if self.http.get(f"{self.server}/realms/{self.realm}").status_code == 200:
                    return
            except httpx.TransportError:
                pass
            if time.monotonic() >= end:
                sys.exit(NOT_STARTED)
            time.sleep(2)

    def call(self, method: str, path: str = "", missing_ok: bool = False, **kwargs):
        reply = self.http.request(method, f"{self.server}/admin/realms/{self.realm}{path}", **kwargs)
        if missing_ok and reply.status_code == 404:
            return None
        if reply.is_error:  # only the answer is shown: a request may hold a secret
            sys.exit(f"Keycloak refused {method} {path or '/'}: {reply.status_code} {reply.text}")
        return reply.json() if reply.content else None

    def find_user(self, name: str) -> dict | None:
        """By the exact email or user name."""
        for field in ("email", "username"):
            found = self.call("GET", "/users", params={field: name, "exact": "true"})
            if found:
                return found[0]
        return None
