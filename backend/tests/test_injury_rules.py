import pytest
from sqlalchemy import select

from agents.safety.ai_check import merge
from agents.safety.rules import EMERGENCY_MESSAGE, INJURY_MESSAGE, check_safety_text
from backend.app.models import Appointment
from backend.tests.test_appointments import book, client, patient, set_hours
from backend.tests.test_workflow import INTAKE
from safety_lab.injuries import CASES, LANGUAGES, injury_problems, injury_section
from safety_lab.lab import load


def test_messages_are_unique_and_every_group_has_serious_and_harmless_ones():
    cases = load(CASES)
    assert len({c["id"] for c in cases}) == len({c["text"] for c in cases}) == len(cases)
    groups = {(c["split"], c["language"], bool(c["expect"])) for c in cases}
    assert len(groups) == 2 * len(LANGUAGES) * 2


def test_injury_rules_pass_the_safety_lab():
    assert injury_problems() == []
    assert "Serious injuries" in "\n".join(injury_section())


def test_serious_injuries_are_reported_as_injuries():
    for case in load(CASES):
        if case["expect"] and case["split"] == "tuned":
            assert "serious_injury" in check_safety_text(case["text"])["flags"], case["text"]


def test_an_injury_alone_has_its_own_advice():
    result = check_safety_text("broken leg")
    assert result["flags"] == ["serious_injury"] and result["message"] == INJURY_MESSAGE
    assert "emergency department now" in INJURY_MESSAGE and "112" in INJURY_MESSAGE


@pytest.mark.parametrize("text", [
    "broken leg and heavy bleeding", "I fell on my head and passed out"])
def test_an_injury_with_another_sign_gets_the_112_message(text):
    result = check_safety_text(text)
    assert len(result["flags"]) == 2 and result["message"] == EMERGENCY_MESSAGE


def test_an_injury_found_by_the_ai_gets_the_same_advice():
    result = merge(check_safety_text("my leg looks bent"), [{"sign": "serious_injury"}])
    assert result["escalate"] and result["message"] == INJURY_MESSAGE


@pytest.mark.parametrize("text", [
    "broke my leg two years ago, now I broke my arm", "no fracture but a deep wound on my leg",
    "follow-up for my broken arm. today I fell and broke my wrist"])
def test_a_new_injury_counts_next_to_an_old_or_ruled_out_one(text):
    assert check_safety_text(text)["flags"] == ["serious_injury"]


@pytest.mark.parametrize("text", [
    "X-ray left wrist: no evidence of fracture or dislocation. Mild soft tissue swelling.",
    "my father has an old fracture", "haddi mein dard hai", "the screen of my phone is broken"])
def test_ruled_out_injuries_and_lookalike_words_do_not_raise_an_alert(text):
    assert not check_safety_text(text)["escalate"]


@pytest.mark.parametrize("reason", ["broken leg", "pair toot gaya hai", "पैर टूट गया है"])
def test_a_serious_injury_is_never_booked_for_later(db, reason):
    set_hours()
    reply = book(patient(), reason=reason).json()
    assert not reply["booked"] and reply["message"] == INJURY_MESSAGE
    with db() as session:
        assert session.scalars(select(Appointment)).all() == []


@pytest.mark.parametrize("reason", ["pair mein moch", "follow-up visit for my broken arm"])
def test_a_sprain_or_a_follow_up_can_still_be_booked(reason):
    set_hours()
    assert book(patient(), reason=reason).json()["booked"]


@pytest.mark.parametrize("concern, message", [
    ("broken leg", INJURY_MESSAGE), ("chest pain", EMERGENCY_MESSAGE)])
def test_the_saved_form_keeps_showing_the_same_advice(concern, message):
    headers = patient()
    intake_id = client.post("/intake/check", json=INTAKE | {"main_concern": concern},
                            headers=headers).json()["intake_id"]
    reply = client.get(f"/intakes/{intake_id}/workflow", headers=headers).json()
    assert reply["status"] == "urgent_stopped" and reply["message"] == message
