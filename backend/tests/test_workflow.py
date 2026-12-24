import json

from fastapi.testclient import TestClient
from sqlalchemy import select

from agents.safety.rules import EMERGENCY_MESSAGE
from backend.app.main import app
from backend.app.models import AuditEvent, DraftSummary, WorkflowRun
from backend.app.services.llm_gateway import GatewayError
from backend.app.services.workflow_service import get_gateway_provider
from backend.tests.test_summary_agent import GOOD
from backend.tests.tokens import auth

client = TestClient(app)
INTAKE = {"age_years": 30, "main_concern": "mild sore throat", "duration_days": 2}


class Sequence:
    """A fake AI that answers from a list, repeating the last answer."""

    model = "fake/model"

    def __init__(self, *replies):
        self.replies, self.calls = list(replies), 0

    def complete(self, prompt):
        self.calls += 1
        reply = self.replies[min(self.calls, len(self.replies)) - 1]
        if isinstance(reply, Exception):
            raise reply
        return reply if isinstance(reply, str) else json.dumps(reply)


def ai(gateway):
    app.dependency_overrides[get_gateway_provider] = lambda: (lambda: gateway)
    return gateway


def submit(username="patient_a", **changes):
    headers = auth(username)
    client.post("/consent", json={"granted": True}, headers=headers)
    client.post("/intake/check", json=INTAKE | changes, headers=headers)
    return headers, client.get("/intakes", headers=headers).json()[0]["id"]


def status(headers, intake_id):
    return client.get(f"/intakes/{intake_id}/workflow", headers=headers).json()


def doctor(name="doc_a"):
    return auth(name, ("clinician",))


def test_happy_path_pauses_for_review_then_finishes(db):
    gateway = ai(Sequence(GOOD))
    headers, intake_id = submit()
    assert status(headers, intake_id)["status"] == "awaiting_review"
    assert gateway.calls == 1
    queue = client.get("/review/queue", headers=doctor()).json()
    assert len(queue) == 1
    client.post(f"/review/drafts/{queue[0]['draft_id']}/approve", json={}, headers=doctor())
    done = status(headers, intake_id)
    assert done["status"] == "approved" and done["completed_at"]
    with db() as session:
        actions = [e.action for e in session.scalars(select(AuditEvent))]
    for expected in ("workflow.started", "workflow.drafting",
                     "workflow.awaiting_review", "workflow.approved"):
        assert expected in actions


def test_rejection_ends_the_workflow():
    ai(Sequence(GOOD))
    headers, intake_id = submit()
    draft_id = client.get("/review/queue", headers=doctor()).json()[0]["draft_id"]
    client.post(f"/review/drafts/{draft_id}/reject", json={"comment": "Not accurate."},
                headers=doctor())
    assert status(headers, intake_id)["status"] == "rejected"


def test_urgent_case_stops_the_workflow_and_never_calls_the_ai(db):
    gateway = ai(Sequence(GOOD))
    headers, intake_id = submit(main_concern="chest pain")
    result = status(headers, intake_id)
    assert result["status"] == "urgent_stopped" and result["message"] == EMERGENCY_MESSAGE
    assert gateway.calls == 0
    with db() as session:
        assert session.scalars(select(DraftSummary)).all() == []


def test_a_temporary_failure_is_retried_once():
    gateway = ai(Sequence("not json at all", GOOD))
    headers, intake_id = submit()
    assert status(headers, intake_id)["status"] == "awaiting_review"
    assert gateway.calls == 2


def test_repeated_failures_end_in_a_failed_status(db):
    gateway = ai(Sequence(GatewayError("timeout", "The AI service timed out.", 504)))
    headers, intake_id = submit()
    result = status(headers, intake_id)
    assert result["status"] == "failed" and "call 112" in result["message"]
    assert gateway.calls == 2  # one try and one retry, then it stops
    with db() as session:
        assert session.scalars(select(WorkflowRun)).one().failure == "timeout"
        assert session.scalars(select(DraftSummary)).all() == []


def test_quota_errors_are_not_retried():
    gateway = ai(Sequence(GatewayError("rate_limit", "Busy.", 429)))
    headers, intake_id = submit()
    assert status(headers, intake_id)["status"] == "failed" and gateway.calls == 1


def test_drafts_blocked_by_the_safety_check_are_retried_then_dropped(db):
    gateway = ai(Sequence({**GOOD, "summary": "This is likely strep throat."}))
    headers, intake_id = submit()
    assert status(headers, intake_id)["status"] == "failed" and gateway.calls == 2
    with db() as session:
        assert session.scalars(select(DraftSummary)).all() == []


def test_missing_ai_setup_fails_safely_without_blocking_the_patient():
    headers = auth("patient_a")
    client.post("/consent", json={"granted": True}, headers=headers)
    response = client.post("/intake/check", json=INTAKE, headers=headers)
    assert response.status_code == 200 and response.json()["escalate"] is False
    intake_id = client.get("/intakes", headers=headers).json()[0]["id"]
    assert status(headers, intake_id)["status"] == "failed"


def test_review_blocked_by_withdrawn_consent_leaves_the_workflow_waiting():
    ai(Sequence(GOOD))
    headers, intake_id = submit()
    draft_id = client.get("/review/queue", headers=doctor()).json()[0]["draft_id"]
    client.post("/consent", json={"granted": False}, headers=headers)
    assert client.post(f"/review/drafts/{draft_id}/approve", json={},
                       headers=doctor()).status_code == 409
    assert status(headers, intake_id)["status"] == "awaiting_review"


def test_workflow_status_is_private():
    ai(Sequence(GOOD))
    headers, intake_id = submit()
    other = auth("patient_b")
    path = f"/intakes/{intake_id}/workflow"
    assert client.get(path, headers=other).status_code == 404
    assert client.get(path, headers=doctor()).status_code == 403
    assert client.get(path).status_code == 401


def test_intake_list_shows_the_workflow_status():
    ai(Sequence(GOOD))
    headers, intake_id = submit()
    assert client.get("/intakes", headers=headers).json()[0]["workflow_status"] == "awaiting_review"
    draft_id = client.get("/review/queue", headers=doctor()).json()[0]["draft_id"]
    client.post(f"/review/drafts/{draft_id}/approve", json={}, headers=doctor())
    assert client.get("/intakes", headers=headers).json()[0]["workflow_status"] == "approved"
    one = client.get(f"/intakes/{intake_id}", headers=headers).json()
    assert one["workflow_status"] == "approved"
