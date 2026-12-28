from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from backend.app.api.reports import optional_gateway
from backend.app.main import app
from backend.app.services import limits
from backend.app.services.assistant_service import get_assistant_gateway_provider
from backend.app.services.safety_service import get_safety_gateway_provider
from backend.tests.tokens import auth

client = TestClient(app)
FORM = {"age_years": 30, "main_concern": "mild cough", "duration_days": 3}


class Ai:
    model = "test/model"

    def __init__(self, answer):
        self.answer, self.asked = answer, 0

    def complete(self, prompt):
        self.asked += 1
        return self.answer


@pytest.fixture
def safety():
    ai = Ai('{"signs": []}')
    app.dependency_overrides[get_safety_gateway_provider] = lambda: (lambda: ai)
    return ai


def patient(name):
    headers = auth(name)
    client.post("/consent", json={"granted": True}, headers=headers)
    return headers


def send(headers, **changes):
    return client.post("/intake/check", json={**FORM, **changes}, headers=headers)


def test_one_patient_cannot_use_up_the_safety_check(safety):
    greedy, other = patient("greedy"), patient("other")
    checks = [send(greedy).json()["ai_check"] for _ in range(limits.AI["safety_ai"] + 1)]
    assert checks[-2:] == ["clear", "unavailable"]
    assert "could not run" in send(greedy).json()["message"]  # never told that it was clear
    assert safety.asked == limits.AI["safety_ai"]
    assert send(other).json()["ai_check"] == "clear"


def test_too_many_forms_are_refused_but_an_urgent_one_never(safety):
    headers = patient("greedy")
    codes = [send(headers).status_code for _ in range(limits.REFUSE["form"] + 1)]
    assert codes[-2:] == [200, 429]
    refused = send(headers)
    assert "112" in refused.json()["detail"]
    urgent = send(headers, main_concern="severe chest pain")
    assert urgent.status_code == 200 and urgent.json()["escalate"]
    saved = client.get("/intakes", headers=headers).json()
    assert [row["main_concern"] for row in saved if row["escalated"]] == ["severe chest pain"]


def test_chat_goes_on_with_fixed_words_after_the_ai_limit():
    ai = Ai('{"topic": "other", "health": false}')
    app.dependency_overrides[get_assistant_gateway_provider] = lambda: (lambda: ai)
    headers = patient("chatty")

    def write(text="can I bring my brother"):
        return client.post("/assistant/messages", json={"text": text}, headers=headers)

    used = [write().json()["ai"] for _ in range(limits.AI["assistant_ai"] + 1)]
    assert used[-2:] == ["used", "unavailable"]
    for _ in range(limits.REFUSE["message"] - len(used)):
        assert write().status_code == 200
    assert write().status_code == 429
    assert write("I have severe chest pain").json()["urgent"]


def test_reports_are_read_by_the_fixed_rules_after_the_ai_limit():
    ai = Ai('{"overview": "A blood test."}')
    app.dependency_overrides[optional_gateway] = lambda: ai
    headers = patient("sender")
    report = {"title": "Blood test", "raw_text": "Hemoglobin 13.1 g/dL"}
    sources = [client.post("/reports/analyze", json=report, headers=headers).json()["summary_source"]
               for _ in range(limits.AI["report_ai"] + 1)]
    assert sources[-2:] == ["llm", "deterministic_fallback"]


def test_a_counting_problem_never_stops_the_safety_check():
    def broken():
        raise RuntimeError
    assert limits.may_use_ai(SimpleNamespace(begin=broken), None, "safety_ai")
