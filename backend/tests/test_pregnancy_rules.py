import pytest
from fastapi.testclient import TestClient

from agents.safety.ai_check import INSTRUCTIONS, build_prompt
from agents.safety.rules import PREGNANCY_PATTERNS, check_safety_text
from backend.app.main import app
from backend.app.schemas.intake import WarningSign
from backend.app.services.safety_service import get_safety_gateway_provider
from backend.tests.test_ai_safety import check, safety_ai
from backend.tests.test_summary_agent import GOOD
from backend.tests.test_workflow import Sequence, ai, doctor
from safety_lab.lab import load
from safety_lab.pregnancy import CASES, SIGNS, pregnancy_problems

client = TestClient(app)


def test_every_danger_sign_has_rules_and_is_known_to_the_ai():
    assert {sign.value for sign in PREGNANCY_PATTERNS} == set(SIGNS)
    assert all(f"- {sign.value}:" in INSTRUCTIONS for sign in WarningSign)


def test_the_right_danger_sign_is_reported():
    for case in load(CASES):
        if case["expect"] and case["split"] == "tuned":
            assert case["expect"] in check_safety_text(case["text"])["flags"], case["text"]


def test_pregnancy_rules_pass_the_safety_lab():
    assert pregnancy_problems() == []


@pytest.mark.parametrize("status, urgent", [
    ("pregnant", True), ("after_birth", True), ("no", False), (None, False)])
def test_the_form_answer_makes_a_severe_headache_urgent(status, urgent):
    result = check_safety_text("severe headache since morning", pregnancy_status=status)
    assert result["escalate"] is urgent


def test_the_message_counts_even_when_the_form_says_no():
    text = "my wife is pregnant and she had a fit"
    assert "fits" in check_safety_text(text, pregnancy_status="no")["flags"]


@pytest.mark.parametrize("text", [
    "गर्भावस्था के दौरान क्या खाना चाहिए",  # "दौरान" (during) is not "दौरा" (fit)
    "pregnant, my report says bleeding time is normal",
    "pregnant and trying to stay fit",
    "khoon ki jaanch kab karwani hai, 5va mahina hai",
])
def test_lookalike_words_in_pregnancy_do_not_raise_an_alert(text):
    assert not check_safety_text(text)["escalate"]


def test_form_answer_is_saved_and_shown_for_an_urgent_case():
    _, response = check(main_concern="severe headache since morning", pregnancy_status="pregnant")
    assert response.json()["flags"] == ["severe_headache_or_vision"]
    row = client.get("/review/escalated", headers=doctor()).json()[0]
    assert row["pregnancy_status"] == "pregnant"


def test_ai_gets_the_form_answer_and_can_add_a_pregnancy_sign():
    seen = []

    class Gateway(Sequence):
        def complete(self, prompt):
            seen.append(prompt)
            return super().complete(prompt)

    gateway = Gateway({"signs": [{"sign": "baby_moving_less", "quote": "hardly any kicks"}]})
    app.dependency_overrides[get_safety_gateway_provider] = lambda: (lambda: gateway)
    _, response = check(main_concern="hardly any kicks today", pregnancy_status="pregnant")
    assert response.json()["flags"] == ["baby_moving_less"]
    assert "Form answer about pregnancy: pregnant\n" in seen[0]


def test_clinician_sees_the_answer_when_the_case_is_not_urgent():
    safety_ai({"signs": []})
    ai(Sequence(GOOD))
    check(pregnancy_status="no")
    draft_id = client.get("/review/queue", headers=doctor()).json()[0]["draft_id"]
    detail = client.get(f"/review/drafts/{draft_id}", headers=doctor()).json()
    assert detail["patient_input"]["pregnancy_status"] == "no"


def test_unanswered_question_is_told_to_the_ai():
    assert "Form answer about pregnancy: not answered\n" in build_prompt("mild cough")


def test_unknown_form_answer_is_refused():
    _, response = check(pregnancy_status="maybe")
    assert response.status_code == 422
