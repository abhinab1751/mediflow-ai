from agents.care_coordination import build_coordination_plan
from agents.clinical_summary.schemas import SummaryDraft
from agents.intake import detect_pii, prepare_intake
from agents.medical_review import build_review_checklist
from agents.safety.rules import CLINICAL_REVIEW_CHECKLIST, RULES_REVIEW_STATUS
from backend.app.schemas.intake import IntakeSubmission
from orchestration.workflows import TRIAGE_STEPS, is_terminal_status, prepare_and_route


def test_intake_preparation_normalizes_and_flags_pii():
    intake = IntakeSubmission(
        age_years=28,
        duration_days=16,
        main_concern="  tired   email me at test@example.com or 9876543210  ",
    )
    prep = prepare_intake(intake)
    assert prep.normalized_concern == "tired email me at test@example.com or 9876543210"
    assert prep.is_chronic_duration is True
    assert set(prep.pii_warnings) == {"email_detected", "phone_detected"}
    assert detect_pii("mild headache for two days") == ()


def test_medical_review_checklist_flags_gaps():
    draft = SummaryDraft(
        summary="Mild concern reported.",
        points=[{"statement": "Age 30.", "source": "age_years"}],
        uncertainties=[],
    )
    checklist = build_review_checklist(draft, safety_flags=["chest_pain"])
    assert checklist.ready_for_human_review is True
    assert "safety_flags_present" in checklist.flagged_issues
    assert "missing_main_concern_source" in checklist.flagged_issues
    assert "no_uncertainties_listed" in checklist.flagged_issues


def test_care_coordination_and_workflow_helpers():
    urgent = build_coordination_plan(escalated=True)
    assert urgent.urgency == "immediate"
    assert urgent.stage == "urgent_escalation"

    approved = build_coordination_plan(
        escalated=False, review_status="approved", has_research_sources=True
    )
    assert approved.stage == "post_review_approved"
    assert len(approved.next_steps) == 3

    rejected = build_coordination_plan(escalated=False, review_status="rejected")
    assert rejected.stage == "post_review_rejected"

    intake = IntakeSubmission(age_years=30, duration_days=3, main_concern="mild cough")
    prep, plan = prepare_and_route(intake, escalated=False)
    assert prep.is_chronic_duration is False
    assert plan.stage == "awaiting_clinician_review"
    assert is_terminal_status("approved") is True
    assert is_terminal_status("awaiting_review") is False
    assert len(TRIAGE_STEPS) == 6
    assert RULES_REVIEW_STATUS == "pending_clinician_review"
    assert len(CLINICAL_REVIEW_CHECKLIST) >= 4
