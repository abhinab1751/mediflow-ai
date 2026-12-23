from typing import TypedDict


class WorkflowState(TypedDict, total=False):
    """Everything the workflow remembers. Only plain, small values."""

    run_id: str
    intake_id: str
    patient_id: str
    safety: dict          # result of the deterministic safety rules
    attempts: int         # draft attempts so far
    failure: str | None   # reason code of the last problem
    draft_id: str
    draft_version: int
    decision: str         # approve or reject, from the clinician
    research_outcome: str  # evidence, no_evidence, skipped, unusable or failed
