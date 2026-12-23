"""Reusable triage workflow definitions and status metadata."""

from dataclasses import dataclass

from agents.care_coordination import CoordinationPlan, build_coordination_plan
from agents.intake import IntakePreparation, prepare_intake
from backend.app.schemas.intake import IntakeSubmission


@dataclass(frozen=True)
class WorkflowStep:
    key: str
    label: str
    terminal: bool = False


TRIAGE_STEPS: tuple[WorkflowStep, ...] = (
    WorkflowStep("safety_check", "Deterministic safety check"),
    WorkflowStep("urgent_stop", "Urgent emergency stop", terminal=True),
    WorkflowStep("research", "Approved knowledge retrieval"),
    WorkflowStep("draft", "AI summary draft generation"),
    WorkflowStep("clinician_review", "Human clinician review"),
    WorkflowStep("finalize", "Completed decision", terminal=True),
)

TERMINAL_STATUSES = frozenset({"urgent_stopped", "approved", "rejected", "failed", "error"})


def is_terminal_status(status: str) -> bool:
    return status in TERMINAL_STATUSES


def prepare_and_route(
    intake: IntakeSubmission,
    *,
    escalated: bool,
    review_status: str | None = None,
    has_research_sources: bool = False,
) -> tuple[IntakePreparation, CoordinationPlan]:
    """Combines deterministic intake preparation with non-diagnostic coordination output."""
    prep = prepare_intake(intake)
    plan = build_coordination_plan(
        escalated=escalated,
        review_status=review_status,
        has_research_sources=has_research_sources,
    )
    return prep, plan
