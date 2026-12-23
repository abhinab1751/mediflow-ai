"""Non-diagnostic care coordination routing after safety check or clinician review."""

from dataclasses import dataclass

from agents.safety.rules import EMERGENCY_MESSAGE


@dataclass(frozen=True)
class CoordinationPlan:
    stage: str
    urgency: str
    next_steps: tuple[str, ...]
    patient_message: str


def build_coordination_plan(
    *,
    escalated: bool,
    review_status: str | None = None,
    has_research_sources: bool = False,
) -> CoordinationPlan:
    """Maps workflow outcome to safe, non-diagnostic next-step instructions."""
    if escalated:
        return CoordinationPlan(
            stage="urgent_escalation",
            urgency="immediate",
            next_steps=(
                "Call 112 or go to the nearest emergency department.",
                "If thinking about self-harm, call Tele-MANAS on 14416.",
                "Do not wait for a reply from this app.",
            ),
            patient_message=EMERGENCY_MESSAGE,
        )

    if review_status == "approved":
        steps = [
            "Review the clinician-verified summary of your intake.",
            "Consult a qualified doctor or pharmacist if symptoms worsen or persist.",
        ]
        if has_research_sources:
            steps.insert(1, "Read the approved educational guides attached to your record.")
        return CoordinationPlan(
            stage="post_review_approved",
            urgency="routine",
            next_steps=tuple(steps),
            patient_message="A clinician has reviewed and approved your intake summary.",
        )

    if review_status == "rejected":
        return CoordinationPlan(
            stage="post_review_rejected",
            urgency="routine",
            next_steps=(
                "Submit an updated intake with clearer details if still concerned.",
                "Speak directly with a doctor if you feel unwell.",
            ),
            patient_message="A clinician requested changes to the draft summary before use.",
        )

    return CoordinationPlan(
        stage="awaiting_clinician_review",
        urgency="routine",
        next_steps=(
            "Wait for a qualified clinician to review your intake draft.",
            "Call 112 immediately if your symptoms become urgent.",
        ),
        patient_message="Your information is waiting for a clinician to review it.",
    )
