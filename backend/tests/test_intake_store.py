from unittest.mock import MagicMock

from fastapi.testclient import TestClient
from sqlalchemy import select

from backend.app.db.session import get_session_factory
from backend.app.main import app
from backend.app.models.intake import IntakeRecord

client = TestClient(app)


def body(concern="mild sore throat", consent=True):
    return {
        "age_years": 30,
        "main_concern": concern,
        "duration_days": 1,
        "consent_given": consent,
    }


def rows(factory):
    with factory() as session:
        return session.scalars(select(IntakeRecord)).all()


def test_submission_is_saved(db):
    client.post("/intake/check", json=body())
    client.post("/intake/check", json=body("chest pain"))
    assert sorted(row.escalated for row in rows(db)) == [False, True]


def test_nothing_saved_without_consent(db):
    client.post("/intake/check", json=body(consent=False))
    client.post("/intake/check", json=body("chest pain", consent=False))
    assert rows(db) == []


def test_database_failure_does_not_block_emergency_message():
    broken = MagicMock()
    broken.begin.side_effect = RuntimeError("down")
    app.dependency_overrides[get_session_factory] = lambda: broken
    urgent = client.post("/intake/check", json=body("chest pain"))
    assert urgent.status_code == 200 and urgent.json()["escalate"]
    assert client.post("/intake/check", json=body()).status_code == 503
