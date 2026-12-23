"""Deterministic pre-review checklist for clinician verification of AI drafts.

Does not approve or reject drafts automatically: a human clinician always decides.
"""

from dataclasses import dataclass

from agents.clinical_summary.schemas import SummaryDraft


@dataclass(frozen=True)
class ReviewChecklist:
    has_summary: bool
    point_count: int
    unique_sources: tuple[str, ...]
    has_uncertainties: bool
    flagged_issues: tuple[str, ...]
    ready_for_human_review: bool


def build_review_checklist(
    draft: SummaryDraft,
    safety_flags: list[str] | tuple[str, ...] = (),
) -> ReviewChecklist:
    """Produces a compact checklist to help a clinician inspect draft provenance."""
    issues: list[str] = []
    if safety_flags:
        issues.append("safety_flags_present")
    sources = tuple(sorted({p.source for p in draft.points}))
    if "main_concern" not in sources:
        issues.append("missing_main_concern_source")
    if not draft.uncertainties:
        issues.append("no_uncertainties_listed")

    return ReviewChecklist(
        has_summary=bool(draft.summary.strip()),
        point_count=len(draft.points),
        unique_sources=sources,
        has_uncertainties=bool(draft.uncertainties),
        flagged_issues=tuple(issues),
        ready_for_human_review=bool(draft.summary.strip()) and len(draft.points) > 0,
    )
