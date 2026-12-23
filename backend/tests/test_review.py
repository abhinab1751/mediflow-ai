import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from backend.app.main import app
from backend.app.models import AuditEvent, ReviewAction
from backend.tests.test_summary_agent import GOOD, FakeGateway, setup_intake, use
from backend.tests.tokens import auth

client = TestClient(app)
EDITED = {
    "summary": "Clinician-corrected: 30-year-old with a mild sore throat for 2 days.",
    "points": [{"statement": "Mild sore throat.", "source": "main_concern"}],
    "uncertainties": [],
}


def doctor(name="doc_a"):
    return auth(name, ("clinician",))


def make_draft(username="patient_a", **changes):
    use(FakeGateway(GOOD))
    headers, intake_id = setup_intake(username, **changes)
    draft_id = client.post(f"/intakes/{intake_id}/draft", headers=headers).json()["draft_id"]
    return headers, intake_id, draft_id


def test_only_clinicians_can_use_review_routes():
    headers, _, draft_id = make_draft()
    for path in ("/review/queue", f"/review/drafts/{draft_id}"):
        assert client.get(path, headers=headers).status_code == 403
        assert client.get(path).status_code == 401
    assert client.post(f"/review/drafts/{draft_id}/approve", json={}, headers=headers).status_code == 403


def test_queue_shows_only_the_latest_draft_per_intake():
    headers, intake_id, _ = make_draft()
    newest = client.post(f"/intakes/{intake_id}/draft", headers=headers).json()
    queue = client.get("/review/queue", headers=doctor()).json()
    assert [item["draft_id"] for item in queue] == [newest["draft_id"]]
    assert queue[0]["version"] == 2


def test_detail_shows_original_answers_next_to_the_draft(db):
    _, _, draft_id = make_draft()
    body = client.get(f"/review/drafts/{draft_id}", headers=doctor()).json()
    assert body["patient_input"]["main_concern"] == "mild sore throat"
    assert body["patient_input"]["safety_rules_version"]
    assert body["draft"]["content"]["points"][0]["source"] == "age_years"
    assert body["draft"]["ai_generated"] is True and body["history"] == []
    with db() as session:
        assert "draft.review.view" in [e.action for e in session.scalars(select(AuditEvent))]


def test_approve_keeps_the_draft_and_records_the_decision(db):
    headers, intake_id, draft_id = make_draft()
    path = f"/review/drafts/{draft_id}/approve"
    assert client.post(path, json={"comment": "Looks accurate."}, headers=doctor()).json()[
        "review_status"] == "approved"
    detail = client.get(f"/review/drafts/{draft_id}", headers=doctor()).json()
    assert detail["draft"]["final_content"] == GOOD
    assert detail["history"][0]["by"] == "doc_a" and detail["history"][0]["draft_version"] == 1
    assert client.get("/review/queue", headers=doctor()).json() == []
    assert client.post(path, json={}, headers=doctor("doc_b")).status_code == 409
    statuses = client.get(f"/intakes/{intake_id}/drafts", headers=headers).json()
    assert statuses[0]["review_status"] == "approved" and "content" not in statuses[0]


def test_edited_approval_stores_both_versions():
    _, _, draft_id = make_draft()
    client.post(f"/review/drafts/{draft_id}/approve",
                json={"edited_content": EDITED}, headers=doctor())
    detail = client.get(f"/review/drafts/{draft_id}", headers=doctor()).json()
    assert detail["draft"]["content"] == GOOD            # the AI original is kept
    assert detail["draft"]["final_content"] == EDITED    # the approved text
    assert detail["history"][0]["edited"] is True


def test_reject_needs_a_comment_and_is_final(db):
    _, _, draft_id = make_draft()
    path = f"/review/drafts/{draft_id}/reject"
    assert client.post(path, json={}, headers=doctor()).status_code == 422
    assert client.post(path, json={"comment": "x"}, headers=doctor()).status_code == 422
    assert client.post(path, json={"comment": "Does not match the form."},
                       headers=doctor()).json()["review_status"] == "rejected"
    detail = client.get(f"/review/drafts/{draft_id}", headers=doctor()).json()
    assert detail["draft"]["final_content"] is None
    assert client.post(f"/review/drafts/{draft_id}/approve", json={},
                       headers=doctor()).status_code == 409
    with db() as session:
        actions = session.scalars(select(ReviewAction)).all()
        assert [a.action for a in actions] == ["reject"]
        assert "draft.reject" in [e.action for e in session.scalars(select(AuditEvent))]


@pytest.mark.parametrize("bad_edit", [
    {"summary": "x", "points": [{"statement": "x", "source": "made_up"}]},
    {"summary": "x", "points": []},
    "just text",
])
def test_bad_edits_are_rejected(bad_edit):
    _, _, draft_id = make_draft()
    response = client.post(f"/review/drafts/{draft_id}/approve",
                           json={"edited_content": bad_edit}, headers=doctor())
    assert response.status_code == 422


def test_withdrawn_consent_blocks_review():
    headers, _, draft_id = make_draft()
    client.post("/consent", json={"granted": False}, headers=headers)
    assert client.get("/review/queue", headers=doctor()).json() == []
    assert client.get(f"/review/drafts/{draft_id}", headers=doctor()).status_code == 409
    assert client.post(f"/review/drafts/{draft_id}/approve", json={},
                       headers=doctor()).status_code == 409


def test_unknown_draft_is_not_found():
    missing = "00000000-0000-0000-0000-000000000000"
    assert client.get(f"/review/drafts/{missing}", headers=doctor()).status_code == 404
    assert client.post(f"/review/drafts/{missing}/reject", json={"comment": "none"},
                       headers=doctor()).status_code == 404


def test_review_history_lists_completed_decisions():
    _, _, draft_a = make_draft("patient_a")
    _, _, draft_b = make_draft("patient_b")
    client.post(f"/review/drafts/{draft_a}/approve", json={"comment": "OK"}, headers=doctor("doc_a"))
    client.post(f"/review/drafts/{draft_b}/reject", json={"comment": "Needs detail"}, headers=doctor("doc_b"))

    history = client.get("/review/history", headers=doctor("doc_a")).json()
    assert len(history) == 2
    assert {item["draft_id"] for item in history} == {draft_a, draft_b}
    assert {item["review_status"] for item in history} == {"approved", "rejected"}
    assert client.get("/review/history", headers=auth("patient_a")).status_code == 403


def test_escalated_lists_consented_urgent_intakes_only():
    headers = auth("patient_urgent")
    client.post("/consent", json={"granted": True}, headers=headers)
    client.post(
        "/intake/check",
        json={"age_years": 40, "duration_days": 1, "main_concern": "I have chest pain"},
        headers=headers,
    )
    rows = client.get("/review/escalated", headers=doctor()).json()
    assert len(rows) == 1
    assert rows[0]["patient"] == "patient_urgent"
    assert "chest_pain" in rows[0]["safety_flags"]
    assert client.get("/review/escalated", headers=headers).status_code == 403

    # Withdrawing consent hides it from clinicians
    client.post("/consent", json={"granted": False}, headers=headers)
    assert client.get("/review/escalated", headers=doctor()).json() == []
