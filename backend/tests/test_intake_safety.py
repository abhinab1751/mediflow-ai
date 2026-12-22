import pytest
from fastapi.testclient import TestClient

from backend.app.main import app

client = TestClient(app)


def body(**changes):
    return {"age_years": 30, "main_concern": "mild sore throat", "duration_days": 2} | changes


@pytest.mark.parametrize("changes", [
    {"main_concern": "I have CHEST   PAIN since morning"},
    {"main_concern": "I can\u2019t breathe properly"},
    {"main_concern": "I keep thinking about suicide"},
    {"warning_signs": ["stroke_signs"]},
])
def test_red_flags_escalate_without_login(changes):
    response = client.post("/intake/check", json=body(**changes))
    assert response.status_code == 200 and response.json()["escalate"]


@pytest.mark.parametrize("changes", [   
    {"age_years": 200}, {"main_concern": "  "}, {"phone": "0000000000"},
])
def test_invalid_submissions(changes):
    assert client.post("/intake/check", json=body(**changes)).status_code == 422
