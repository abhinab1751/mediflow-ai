import time
from unittest.mock import MagicMock

import jwt
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from backend.app.core import security
from backend.app.db.session import get_session_factory
from backend.app.main import app
from backend.app.models import AuditEvent, IntakeRecord
from backend.tests.tokens import ISSUER, OTHER_KEY, auth, make_token

client = TestClient(app)
INTAKE = {"age_years": 30, "main_concern": "mild sore throat", "duration_days": 1}


def submit(headers=None, **changes):
    return client.post("/intake/check", json=INTAKE | changes, headers=headers)


def consenting(username):
    headers = auth(username)
    client.post("/consent", json={"granted": True}, headers=headers)
    return headers


def test_login_and_consent_are_required():
    assert submit().status_code == 401
    headers = auth("patient_a")
    assert submit(headers).status_code == 403
    client.post("/consent", json={"granted": True}, headers=headers)
    assert submit(headers).status_code == 200
    client.post("/consent", json={"granted": False}, headers=headers)
    assert submit(headers).status_code == 403


def test_me_shows_role_and_first_login_is_audited(db):
    assert client.get("/me", headers=auth("patient_a")).json() == {
        "username": "patient_a", "role": "patient"}
    with db() as session:
        assert session.scalars(select(AuditEvent)).one().action == "user.provision"


def test_patients_cannot_see_each_other():
    a, b = consenting("patient_a"), consenting("patient_b")
    submit(a)
    record_id = client.get("/intakes", headers=a).json()[0]["id"]
    assert client.get("/intakes", headers=b).json() == []
    assert client.get(f"/intakes/{record_id}", headers=b).status_code == 404
    assert client.get(f"/intakes/{record_id}", headers=a).status_code == 200


def test_urgent_case_is_saved_only_with_consent(db):
    submit(main_concern="chest pain")
    submit(auth("patient_a"), main_concern="chest pain")
    submit(consenting("patient_b"), main_concern="chest pain")
    with db() as session:
        assert len(session.scalars(select(IntakeRecord)).all()) == 1


def test_clinician_cannot_use_patient_routes():
    assert client.get("/intakes", headers=auth("doctor", ("clinician",))).status_code == 403


def test_highest_role_wins_and_role_changes_are_synced(db):
    client.get("/me", headers=auth("sam"))
    response = client.get("/me", headers=auth("sam", ("patient", "clinician")))
    assert response.json()["role"] == "clinician"
    with db() as session:
        actions = [event.action for event in session.scalars(select(AuditEvent))]
    assert "user.role_sync" in actions


@pytest.mark.parametrize("token", [
    make_token("x", aud="someone-else"),
    make_token("x", iss="http://evil.test/realms/mediflow"),
    make_token("x", exp=int(time.time()) - 10),
    make_token("x", key=OTHER_KEY),
    make_token("x", roles=("offline_access",)),
    make_token("x", realm_access={}),
    "not-a-token",
])
def test_bad_tokens_are_rejected(token):
    response = client.get("/me", headers={"Authorization": f"Bearer {token}"})
    assert response.status_code == 401


def test_unsigned_token_is_rejected():
    claims = {"sub": "x", "iss": ISSUER, "aud": "mediflow-api",
              "exp": int(time.time()) + 300, "realm_access": {"roles": ["patient"]}}
    token = jwt.encode(claims, key=None, algorithm="none")
    assert client.get("/me", headers={"Authorization": f"Bearer {token}"}).status_code == 401


def test_keycloak_outage_does_not_block_emergency_message(monkeypatch):
    def down(token):
        raise jwt.PyJWKClientConnectionError("Keycloak is down")

    monkeypatch.setattr(security, "signing_key", down)
    headers = auth("patient_a")
    assert submit(headers, main_concern="chest pain").json()["escalate"]
    assert submit(headers).status_code == 401


def test_database_failure_does_not_block_emergency_message():
    broken = MagicMock(side_effect=RuntimeError("down"))
    broken.begin.side_effect = RuntimeError("down")
    app.dependency_overrides[get_session_factory] = lambda: broken
    assert submit(auth("patient_a"), main_concern="chest pain").json()["escalate"]


def test_get_consent_reflects_latest_decision():
    headers = auth("patient_c")
    assert client.get("/consent", headers=headers).json()["granted"] is False
    client.post("/consent", json={"granted": True}, headers=headers)
    assert client.get("/consent", headers=headers).json()["granted"] is True
    client.post("/consent", json={"granted": False}, headers=headers)
    assert client.get("/consent", headers=headers).json()["granted"] is False
