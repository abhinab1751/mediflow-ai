import pytest
from fastapi.testclient import TestClient

from backend.app.main import app

client = TestClient(app)


def body(**changes):
    data = {
        "age_years": 30,
        "main_concern": "mild sore throat",
        "duration_days": 2,
        "consent_given": True,
    }
    return data | changes


@pytest.mark.parametrize(
    "changes",
    [
        {"main_concern": "I have CHEST   PAIN since morning"},
        {"main_concern": "I can\u2019t breathe properly"},
        {"main_concern": "I keep thinking about suicide"},
        {"warning_signs": ["stroke_signs"]},
        {"main_concern": "chest pain", "consent_given": False},
    ],
)
def test_red_flags_escalate(changes):
    response = client.post("/intake/check", json=body(**changes))
    assert response.status_code == 200
    assert response.json()["escalate"] is True


def test_no_flag_does_not_claim_safety():
    result = client.post("/intake/check", json=body()).json()
    assert result["escalate"] is False
    assert "does not mean you are safe" in result["message"]


@pytest.mark.parametrize(
    "changes, status",
    [
        ({"consent_given": False}, 400),
        ({"age_years": 200}, 422),
        ({"main_concern": "  "}, 422),
        ({"phone": "0000000000"}, 422),
    ],
)
def test_invalid_submissions(changes, status):
    assert client.post("/intake/check", json=body(**changes)).status_code == status
