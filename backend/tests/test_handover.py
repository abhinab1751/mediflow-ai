from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from agents.care_coordination.handover import NOT_COLLECTED
from backend.app.main import app
from backend.app.models import AuditEvent, Handover
from backend.tests.test_ai_safety import FOUND, MISSED, check, safety_ai
from backend.tests.test_workflow import doctor
from backend.tests.tokens import auth

client = TestClient(app)
WORDS = "severe headache since morning"


def urgent(**changes):
    headers, response = check(**{"main_concern": WORDS, "pregnancy_status": "pregnant"} | changes)
    assert response.json()["escalate"]
    return headers, f"/intakes/{response.json()['intake_id']}/handover"


def notes():
    return client.get("/review/handovers", headers=doctor()).json()


def press(note, step, name="doc_a"):
    return client.post(f"/review/handovers/{note['handover_id']}/{step}", headers=doctor(name))


def test_an_urgent_case_reaches_the_hospital_with_the_exact_words():
    urgent()
    (item,) = notes()
    assert item["status"] == "waiting" and item["patient"] == "patient_a"
    assert item["note"]["patient_words"] == WORDS
    assert item["note"]["signs"] == [{"sign": "severe_headache_or_vision", "found_by": "rules"}]


def test_missing_facts_are_listed_and_never_guessed():
    headers, url = urgent()
    note = client.get(url, headers=headers).json()["note"]
    assert note["weeks_pregnant"] is None and note["started"] is None
    assert note["unknown"] == ["Weeks pregnant", "Exact time it started", *NOT_COLLECTED]


def test_added_facts_leave_the_not_known_list():
    headers, url = urgent()
    client.patch(url, json={"weeks_pregnant": 34}, headers=headers)
    note = client.patch(url, json={"started": "9 AM"}, headers=headers).json()["note"]
    assert note["weeks_pregnant"] == 34 and note["started"] == "9 AM"
    assert note["unknown"] == list(NOT_COLLECTED)


@pytest.mark.parametrize("facts", [{"weeks_pregnant": 60}, {"started": "x" * 121}, {"name": "A"}])
def test_impossible_or_unknown_facts_are_refused(facts):
    headers, url = urgent()
    assert client.patch(url, json=facts, headers=headers).status_code == 422


def test_seen_then_arrived_and_the_patient_can_follow_it():
    headers, url = urgent()
    (item,) = notes()
    assert press(item, "seen").json()["status"] == "seen"
    assert client.get(url, headers=headers).json()["status"] == "seen"
    assert press(item, "arrived").json()["status"] == "arrived"
    assert client.get(url, headers=headers).json()["status"] == "arrived"


def test_a_second_click_keeps_the_first_name(db):
    urgent()
    (item,) = notes()
    press(item, "seen", "doc_a")
    with db() as session:
        first = session.scalars(select(Handover.seen_by)).one()
    assert press(item, "seen", "doc_b").status_code == 200
    with db() as session:
        assert session.scalars(select(Handover.seen_by)).one() == first


def test_facts_added_after_seen_are_marked(db):
    headers, url = urgent()
    press(notes()[0], "seen")
    with db.begin() as session:
        row = session.scalars(select(Handover)).one()
        row.seen_at = datetime.now(timezone.utc) - timedelta(minutes=5)
    client.patch(url, json={"started": "9 AM"}, headers=headers)
    assert notes()[0]["facts_added_after_seen"] is True


def test_notes_nobody_opened_come_first():
    urgent()
    press(notes()[0], "seen")
    urgent(main_concern="chest pain")
    assert [item["status"] for item in notes()] == ["waiting", "seen"]


def test_an_alert_from_the_ai_also_creates_a_note():
    safety_ai(FOUND)
    urgent(main_concern=MISSED, pregnancy_status="no")
    assert notes()[0]["note"]["signs"] == [{"sign": "breathing_difficulty", "found_by": "ai"}]


def test_no_note_for_a_case_that_is_not_urgent():
    safety_ai({"signs": []})
    headers, response = check()
    url = f"/intakes/{response.json()['intake_id']}/handover"
    assert notes() == [] and client.get(url, headers=headers).status_code == 404


def test_without_consent_the_alert_shows_but_no_note_is_sent():
    _, response = check(consent=False, main_concern=WORDS, pregnancy_status="pregnant")
    assert response.json()["escalate"] and notes() == []


def test_withdrawn_consent_hides_the_note():
    headers, url = urgent()
    (item,) = notes()
    client.post("/consent", json={"granted": False}, headers=headers)
    assert notes() == [] and press(item, "seen").status_code == 409
    assert client.patch(url, json={"started": "9 AM"}, headers=headers).status_code == 403


def test_only_the_right_people_can_use_a_note():
    headers, url = urgent()
    (item,) = notes()
    other = auth("patient_b")
    assert client.get(url, headers=other).status_code == 404
    assert client.patch(url, json={"started": "x"}, headers=other).status_code == 404
    assert client.get("/review/handovers", headers=headers).status_code == 403
    seen = client.post(f"/review/handovers/{item['handover_id']}/seen", headers=headers)
    assert seen.status_code == 403 and notes()[0]["status"] == "waiting"


def test_the_alert_never_depends_on_the_note(monkeypatch):
    def broken(*args):
        raise RuntimeError("database problem")

    monkeypatch.setattr("backend.app.services.intake_store.open_handover", broken)
    _, response = check(main_concern=WORDS, pregnancy_status="pregnant")
    assert response.status_code == 200 and response.json()["escalate"]


def test_every_step_is_logged(db):
    urgent()
    (item,) = notes()
    press(item, "seen")
    press(item, "arrived")
    with db() as session:
        actions = {event.action for event in session.scalars(select(AuditEvent))}
    assert {"handover.create", "handover.list", "handover.seen", "handover.arrived"} <= actions
