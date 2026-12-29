"""What must hold before anybody else can open the website."""

import logging
import os
import subprocess
import sys
import uuid

import pytest
from fastapi.testclient import TestClient

from backend.app.core.config import Settings, online_problems
from backend.app.core.web_safety import MAX_BODY, MAX_UPLOAD, NoSearchWords
from backend.app.main import app
from backend.app.services import accounts
from backend.tests.tokens import auth

client = TestClient(app)
ONLINE = {"app_env": "production", "web_app_url": "https://mediflow.example",
          "oidc_issuer": "https://login.example/realms/mediflow",
          "postgres_password": "a-long-password"}
OPEN = {"/health", "/login/options", "/public/doctors", "/public/checkups/days",
        "/public/checkups/prices", "/public/beds"}


def settings(**changes) -> Settings:
    return Settings(_env_file=None, **{**ONLINE, **changes})


def start(**env) -> subprocess.CompletedProcess:
    code = ("from backend.app.main import app; from fastapi.testclient import TestClient as T; "
            "c = T(app); print(c.get('/openapi.json').status_code, c.get('/docs').status_code, "
            "c.get('/health', headers={'Origin': 'http://localhost:5173'}).headers)")
    return subprocess.run([sys.executable, "-c", code], capture_output=True, text=True,
                          env={**os.environ, **env})


def test_good_online_settings_and_development_are_fine():
    assert online_problems(settings()) == []
    assert online_problems(Settings(_env_file=None, app_env="development")) == []


@pytest.mark.parametrize("change, name", [
    ({"web_app_url": "http://mediflow.example"}, "WEB_APP_URL"),
    ({"oidc_issuer": "http://127.0.0.1:8080/realms/mediflow"}, "OIDC_ISSUER"),
    ({"postgres_password": "short"}, "POSTGRES_PASSWORD"),
    ({"app_env": "prod", "web_app_url": "http://x"}, "WEB_APP_URL"),  # any other word is online
])
def test_unsafe_online_settings_are_named(change, name):
    problems = online_problems(settings(**change))
    assert len(problems) == 1 and problems[0].startswith(name)


def test_server_does_not_start_online_with_the_settings_of_a_laptop():
    done = start(APP_ENV="production", WEB_APP_URL="http://127.0.0.1:5173")
    assert done.returncode != 0 and "WEB_APP_URL" in done.stderr


def test_online_the_api_list_is_hidden_and_localhost_is_not_allowed():
    done = start(**{name.upper(): value for name, value in ONLINE.items()})
    assert done.returncode == 0, done.stderr
    assert done.stdout.startswith("404 404")
    assert "strict-transport-security" in done.stdout
    assert "access-control-allow-origin" not in done.stdout


def test_demo_accounts_are_refused_online(monkeypatch):
    headers = auth("clinician_demo", ("clinician",))
    assert client.get("/me", headers=headers).status_code == 200
    monkeypatch.setattr(accounts, "get_settings", settings)
    assert client.get("/me", headers=headers).status_code == 401
    assert client.get("/me", headers=auth("dr.asha", ("clinician",))).status_code == 200


def test_every_address_needs_a_login_except_the_open_ones():
    for path, methods in app.openapi()["paths"].items():
        if path in OPEN or path == "/intake/check":  # urgent advice is given without a login
            continue
        for name in ("{kind}", "{step}", "{day}", "{key}"):
            path = path.replace(name, {"{kind}": "visit", "{day}": "2026-12-31"}.get(name, "done"))
        while "{" in path:
            path = path[:path.index("{")] + str(uuid.uuid4()) + path[path.index("}") + 1:]
        for method in methods:
            assert client.request(method, path, json={}).status_code == 401, (method, path)


def test_replies_are_not_kept_by_browsers():
    headers = client.get("/me", headers=auth("asha")).headers
    assert headers["cache-control"] == "no-store"
    assert headers["x-content-type-options"] == "nosniff"
    assert headers["x-frame-options"] == "DENY"


def test_too_large_requests_are_stopped():
    patient = auth("asha")
    big = client.post("/consent", content=b" " * (MAX_BODY + 1), headers={
        **patient, "Content-Type": "application/json", "Origin": "http://localhost:5173"})
    assert big.status_code == 413
    assert big.headers["access-control-allow-origin"]  # or the page could not read the reason

    def parts():  # no length is sent
        for _ in range(MAX_UPLOAD // 65536 + 2):
            yield b"x" * 65536

    for path, kind in (("/reports/extract", "multipart/form-data; boundary=b"),
                       ("/consent", "application/json")):
        sent = client.post(path, content=parts(), headers={**patient, "Content-Type": kind})
        assert sent.status_code in (400, 413), path


def test_a_five_mb_file_still_fits():
    sent = client.post("/reports/extract", headers=auth("asha"),
                       files={"file": ("a.txt", b"x" * (5 * 1024 * 1024))})
    assert sent.status_code == 200


def test_search_words_do_not_reach_the_log():
    record = logging.LogRecord("uvicorn.access", logging.INFO, "", 0, '%s - "%s %s HTTP/%s" %d', (
        "127.0.0.1:1", "GET", "/reception/patients?q=Asha", "1.1", 200), None)
    assert NoSearchWords().filter(record)
    assert "Asha" not in record.getMessage() and "/reception/patients" in record.getMessage()
