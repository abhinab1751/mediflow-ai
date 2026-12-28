"""Drafts that a restart interrupted, and an AI that is slow."""

import threading
import time
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from langgraph.checkpoint.memory import InMemorySaver
from sqlalchemy import select, update

from agents.clinical_summary.schemas import SummaryDraft
from backend.app.main import app
from backend.app.models import DraftSummary, IntakeRecord, WorkflowRun
from backend.app.services import llm_gateway
from backend.app.services.llm_gateway import GatewayError
from backend.app.services.workflow_service import (
    WorkflowService, get_gateway_provider, get_saver_provider)
from backend.tests.test_llm_gateway import make_gateway
from backend.tests.tokens import auth

client = TestClient(app)
LONG_AGO = datetime.now(timezone.utc) - timedelta(hours=1)


class Ai:
    model = "test/model"

    def complete(self, _prompt):
        return SummaryDraft(summary="A cough.", points=[
            {"statement": "Cough", "source": "main_concern"}]).model_dump_json()


@pytest.fixture
def service(db):
    saver = InMemorySaver()
    app.dependency_overrides[get_gateway_provider] = lambda: (lambda: Ai())
    app.dependency_overrides[get_saver_provider] = lambda: (lambda: saver)
    return WorkflowService(db, lambda: Ai(), lambda: saver)


@pytest.fixture
def form(service):
    headers = auth("asha")
    client.post("/consent", json={"granted": True}, headers=headers)
    return uuid.UUID(client.post("/intake/check", headers=headers, json={
        "age_years": 30, "main_concern": "mild cough", "duration_days": 3}).json()["intake_id"])


def change(db, form, status=None, submitted=LONG_AGO):
    with db.begin() as session:
        if status:
            session.execute(update(WorkflowRun).values(status=status, started_at=LONG_AGO))
        session.execute(update(IntakeRecord).where(IntakeRecord.id == form)
                        .values(submitted_at=submitted))


def statuses(db):
    with db() as session:
        return sorted(session.scalars(select(WorkflowRun.status)))


def test_interrupted_run_is_started_again_once(db, service, form):
    change(db, form, "drafting")
    service.recover()
    assert statuses(db) == ["awaiting_review", "error"]
    change(db, form, "drafting")  # interrupted again
    service.recover()
    assert statuses(db) == ["error", "error"]


def test_running_and_old_forms_are_left_alone(db, service, form):
    service.recover()
    assert statuses(db) == ["awaiting_review"]
    change(db, form, "drafting", submitted=LONG_AGO - timedelta(days=3))
    service.recover()
    assert statuses(db) == ["error"]


def test_form_without_a_run_gets_one(db, service, form):
    with db.begin() as session:
        session.delete(session.scalar(select(WorkflowRun)))
    service.recover()
    assert statuses(db) == []  # it may still be starting
    change(db, form)
    service.recover()
    assert statuses(db) == ["awaiting_review"]


def test_decision_made_just_before_a_restart_is_finished(db, service, form, monkeypatch):
    doctor = auth("doc", ("clinician",))
    draft = client.get("/review/queue", headers=doctor).json()[0]["draft_id"]
    monkeypatch.setattr(WorkflowService, "resume", lambda *_args: None)
    client.post(f"/review/drafts/{draft}/approve", json={}, headers=doctor)
    monkeypatch.undo()
    with db.begin() as session:
        session.execute(update(DraftSummary).values(reviewed_at=LONG_AGO))
    assert statuses(db) == ["awaiting_review"]
    service.recover()
    assert statuses(db) == ["approved"]


def test_drafts_do_not_use_the_threads_of_the_website(service, monkeypatch):
    names = []
    monkeypatch.setattr(WorkflowService, "start",
                        lambda *_args: names.append(threading.current_thread().name))
    headers = auth("ravi")
    client.post("/consent", json={"granted": True}, headers=headers)
    client.post("/intake/check", headers=headers, json={
        "age_years": 30, "main_concern": "mild cough", "duration_days": 3})
    assert names[0].startswith("workflow")


def test_a_request_does_not_wait_for_ever_for_a_busy_ai(monkeypatch):
    monkeypatch.setattr(llm_gateway, "MAX_WAIT", 0.05)
    gateway = make_gateway(client=None)
    while gateway._slots.acquire(blocking=False):
        pass
    started = time.monotonic()
    with pytest.raises(GatewayError) as error:
        gateway.complete("hi")
    assert error.value.category == "busy" and time.monotonic() - started < 2
