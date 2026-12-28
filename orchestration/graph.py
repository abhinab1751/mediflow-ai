"""intake -> safety rules -> (urgent stop | AI draft -> clinician review) -> done.

The graph only routes. The work is done by the existing, tested services.
"""

import uuid

from fastapi import HTTPException
from langgraph.graph import END, START, StateGraph
from langgraph.types import interrupt
from sqlalchemy import func

from agents.safety.rules import check_safety
from backend.app.models import IntakeRecord, User, WorkflowRun
from backend.app.schemas.intake import IntakeSubmission, WarningSign
from backend.app.services.accounts import audit
from backend.app.services.llm_gateway import GatewayError
from backend.app.services.research_service import run_research
from backend.app.services.summary_service import generate_draft
from orchestration.state import WorkflowState

GRAPH_VERSION = "0.2"
MAX_DRAFT_ATTEMPTS = 2
# Problems that may go away on a second try. Quota, consent and setup problems will not.
RETRYABLE = {"busy", "timeout", "connection", "provider", "empty", "unusable_draft"}
HTTP_REASONS = {502: "unusable_draft", 403: "no_consent", 404: "missing", 409: "not_allowed"}


def build_graph(factory, gateway_provider, saver):
    def set_status(run_id: str, status: str, failure: str | None = None, done: bool = False):
        with factory.begin() as session:
            run = session.get(WorkflowRun, uuid.UUID(run_id))
            if run is None or run.status == status:
                return
            run.status, run.failure = status, failure
            if done:
                run.completed_at = func.now()
            audit(session, None, f"workflow.{status}", run.id)

    def safety_check(state: WorkflowState):
        with factory() as session:
            record = session.get(IntakeRecord, uuid.UUID(state["intake_id"]))
            if record is None or record.patient_id is None:
                return {"failure": "missing"}
            intake = IntakeSubmission(
                age_years=record.age_years, main_concern=record.main_concern,
                duration_days=record.duration_days,
                warning_signs=[WarningSign(sign) for sign in record.warning_signs],
                pregnancy_status=record.pregnancy_status)
            patient_id = str(record.patient_id)
            already_urgent, saved_flags = record.escalated, list(record.flags)
        safety = check_safety(intake)
        # Keep an alert that the AI second check added earlier.
        safety["escalate"] = safety["escalate"] or already_urgent
        safety["flags"] = sorted({*safety["flags"], *saved_flags})
        return {"patient_id": patient_id, "safety": safety}

    def route_after_safety(state: WorkflowState) -> str:
        if state.get("failure"):
            return "failed"
        return "urgent_stop" if state["safety"]["escalate"] else "research"

    def urgent_stop(state: WorkflowState):
        # The normal workflow ends here. The patient already saw the emergency advice.
        set_status(state["run_id"], "urgent_stopped", done=True)
        return {}

    def research(state: WorkflowState):
        # Helpful but optional: whatever goes wrong here, the workflow carries on.
        set_status(state["run_id"], "researching")
        try:
            outcome = run_research(factory, gateway_provider(), uuid.UUID(state["intake_id"]))
        except Exception:
            outcome = "failed"
        return {"research_outcome": outcome}

    def draft(state: WorkflowState):
        attempts = state.get("attempts", 0) + 1
        set_status(state["run_id"], "drafting")
        try:
            with factory(expire_on_commit=False) as session:
                user = session.get(User, uuid.UUID(state["patient_id"]))
            result = generate_draft(factory, gateway_provider(), user, uuid.UUID(state["intake_id"]))
        except GatewayError as exc:
            return {"attempts": attempts, "failure": exc.category}
        except HTTPException as exc:
            return {"attempts": attempts, "failure": HTTP_REASONS.get(exc.status_code, "error")}
        return {"attempts": attempts, "failure": None,
                "draft_id": result["draft_id"], "draft_version": result["version"]}

    def route_after_draft(state: WorkflowState) -> str:
        failure = state.get("failure")
        if not failure:
            return "clinician_review"
        if failure in RETRYABLE and state["attempts"] < MAX_DRAFT_ATTEMPTS:
            return "draft"
        return "failed"

    def failed(state: WorkflowState):
        set_status(state["run_id"], "failed", state.get("failure") or "error", done=True)
        return {}

    def clinician_review(state: WorkflowState):
        set_status(state["run_id"], "awaiting_review")
        # The workflow stops here and is saved. It can wait for days, even across restarts.
        decision = interrupt({"draft_id": state["draft_id"], "version": state["draft_version"]})
        return {"decision": decision["action"]}

    def finalize(state: WorkflowState):
        status = "approved" if state["decision"] == "approve" else "rejected"
        set_status(state["run_id"], status, done=True)
        return {}

    graph = StateGraph(WorkflowState)
    for name, node in [("safety_check", safety_check), ("urgent_stop", urgent_stop),
                       ("research", research), ("draft", draft), ("failed", failed),
                       ("clinician_review", clinician_review), ("finalize", finalize)]:
        graph.add_node(name, node)
    graph.add_edge(START, "safety_check")
    graph.add_conditional_edges("safety_check", route_after_safety,
                                {"urgent_stop": "urgent_stop", "research": "research", "failed": "failed"})
    graph.add_conditional_edges("draft", route_after_draft,
                                {"clinician_review": "clinician_review", "draft": "draft",
                                 "failed": "failed"})
    graph.add_edge("research", "draft")
    graph.add_edge("clinician_review", "finalize")
    for last in ("urgent_stop", "failed", "finalize"):
        graph.add_edge(last, END)
    return graph.compile(checkpointer=saver)
