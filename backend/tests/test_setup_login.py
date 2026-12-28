"""The login setup for a website that is online, with a stand-in for Keycloak."""

import pytest

from backend.app.core.config import Settings
from backend.tests.test_going_online import ONLINE
from scripts import setup_login

READY = {**ONLINE, "keycloak_admin_password": "a-long-password", "smtp_host": "smtp.example",
         "smtp_user": "clinic", "smtp_password": "secret"}


class FakeKeycloak:
    def __init__(self, **_kwargs):
        self.sent = {}

    def find_user(self, name):
        return {"id": f"id-{name}", "username": name, "enabled": True}

    def call(self, method, path="", missing_ok=False, **kwargs):
        if method != "GET":
            self.sent[f"{method} {path}"] = kwargs.get("json")
        if path == "/clients":
            return [{"id": "web", "redirectUris": ["http://localhost:5173/*"],
                     "webOrigins": ["http://localhost:5173"]}]
        return {"attributes": []} if path == "/users/profile" else None


@pytest.fixture
def run(monkeypatch):
    def start(**settings):
        keycloak = FakeKeycloak()
        found = Settings(_env_file=None, **settings)
        monkeypatch.setattr(setup_login, "get_settings", lambda: found)
        monkeypatch.setattr(setup_login, "Keycloak", lambda **_kwargs: keycloak)
        monkeypatch.setattr(setup_login, "docker", lambda *_args: pytest.fail("Docker was used"))
        monkeypatch.setattr(setup_login.subprocess, "run", lambda *_args, **_kwargs: None)
        monkeypatch.setattr(setup_login, "set_up_server_access", lambda _keycloak: None)
        setup_login.main()
        return keycloak.sent
    return start


def test_online_only_the_website_may_use_the_login(run):
    sent = run(**READY)
    client = sent["PUT /clients/web"]
    assert client["redirectUris"] == ["https://mediflow.example/*"]
    assert client["webOrigins"] == ["https://mediflow.example"]
    assert sent["PUT "]["verifyEmail"] is True
    for name in ("patient_demo", "clinician_demo"):
        assert sent[f"PUT /users/id-{name}"]["enabled"] is False


@pytest.mark.parametrize("change, name", [
    ({"smtp_user": ""}, "SMTP"), ({"keycloak_admin_password": "admin"}, "KEYCLOAK_ADMIN_PASSWORD"),
    ({"web_app_url": "http://127.0.0.1:5173"}, "WEB_APP_URL")])
def test_online_setup_stops_with_unsafe_settings(run, change, name):
    with pytest.raises(SystemExit) as stopped:
        run(**{**READY, **change})
    assert name in str(stopped.value)
