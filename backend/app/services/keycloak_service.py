"""The website's own access to Keycloak. It uses the account of the mediflow-server client, which
scripts/setup_login.py creates. That account can manage users and
read settings. It is not the Keycloak admin."""

import httpx
from fastapi import HTTPException

from backend.app.core.config import get_settings

NOT_SET_UP = (503, "Adding staff is not set up yet. Run python -m scripts.setup_login once, "
                   "then start the server again.")
NO_ANSWER = (503, "The login service did not answer. Please try again in a minute.")
REFUSED = (502, "The login service refused this. Please try again.")
INVITE_SECONDS = 3 * 24 * 60 * 60
MOST = 1000  # people in one list


class Keycloak:
    def __init__(self):
        settings = get_settings()
        self.secret = settings.keycloak_server_secret.get_secret_value()
        self.server, self.realm = settings.oidc_issuer.split("/realms/")
        self.token = None

    def _send(self, method: str, url: str, **kwargs) -> httpx.Response:
        try:
            return httpx.request(method, url, timeout=5, **kwargs)
        except httpx.TransportError:
            raise HTTPException(*NO_ANSWER) from None

    def _sign_in(self) -> str:
        if not self.secret:
            raise HTTPException(*NOT_SET_UP)
        reply = self._send(
            "POST", f"{self.server}/realms/{self.realm}/protocol/openid-connect/token",
            data={"grant_type": "client_credentials", "client_id": "mediflow-server",
                  "client_secret": self.secret})
        if reply.status_code in (400, 401):  # Keycloak does not know this secret
            raise HTTPException(*NOT_SET_UP)
        if reply.is_error:
            raise HTTPException(*NO_ANSWER)
        return reply.json()["access_token"]

    def _call(self, method: str, path: str, allowed: tuple[int, ...] = (), **kwargs):
        self.token = self.token or self._sign_in()
        reply = self._send(method, f"{self.server}/admin/realms/{self.realm}{path}",
                           headers={"Authorization": f"Bearer {self.token}"}, **kwargs)
        if reply.is_error and reply.status_code not in allowed:
            raise HTTPException(*REFUSED)
        return reply

    def _role(self, path: str, **kwargs):
        reply = self._call("GET", f"/roles/{path}", allowed=(404,), **kwargs)
        if reply.status_code == 404:  # an older setup has no reception role
            raise HTTPException(*NOT_SET_UP)
        return reply.json()

    def members(self, role: str) -> list[dict]:
        """Everyone with this role: clinician or reception."""
        return self._role(f"{role}/users", params={"max": MOST})

    def find(self, email: str) -> dict | None:
        found = self._call("GET", "/users", params={"email": email, "exact": "true"}).json()
        return found[0] if found else None

    def confirmed_email(self, account_id: str) -> str | None:
        """None: the account is gone or switched off, or nobody confirmed that the email is theirs."""
        reply = self._call("GET", f"/users/{account_id}", allowed=(404,))
        account = {} if reply.status_code == 404 else reply.json()
        ok = account.get("enabled") and account.get("emailVerified")
        return account.get("email") if ok else None

    def roles(self, account_id: str) -> set[str]:
        reply = self._call("GET", f"/users/{account_id}/role-mappings/realm", allowed=(404,))
        return set() if reply.status_code == 404 else {role["name"] for role in reply.json()}

    def create(self, email: str, full_name: str) -> str | None:
        """A new account without a password. None: someone just made one for this email."""
        reply = self._call("POST", "/users", allowed=(409,), json={
            "username": email, "email": email, "firstName": full_name, "enabled": True})
        return None if reply.status_code == 409 else reply.headers["Location"].rsplit("/", 1)[1]

    def delete(self, account_id: str) -> None:
        self._call("DELETE", f"/users/{account_id}", allowed=(404,))

    def set_role(self, account_id: str, role: str, on: bool) -> None:
        self._call("POST" if on else "DELETE", f"/users/{account_id}/role-mappings/realm",
                   json=[self._role(role)])

    def sign_out(self, account_id: str) -> None:
        self._call("POST", f"/users/{account_id}/logout")

    def send_invite(self, account_id: str) -> bool:
        """The link in this email confirms the address and lets the person choose a password."""
        reply = self._call("PUT", f"/users/{account_id}/execute-actions-email", allowed=(500,),
                           params={"client_id": "mediflow-web", "lifespan": INVITE_SECONDS},
                           json=["VERIFY_EMAIL", "UPDATE_PASSWORD"])
        return reply.is_success


def get_keycloak() -> Keycloak:
    return Keycloak()
