"""Deterministic intake preparation and PII screening helpers.

No LLM is used here. The intake agent normalizes text and flags potential
accidental personal identifiers before downstream review.
"""

import re
from dataclasses import dataclass

from backend.app.schemas.intake import IntakeSubmission

EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")
PHONE_RE = re.compile(r"(?<!\d)(?:\+?\d[\d\s\-()]{7,}\d)(?!\d)")


@dataclass(frozen=True)
class IntakePreparation:
    normalized_concern: str
    age_years: int
    duration_days: int
    warning_signs: tuple[str, ...]
    pii_warnings: tuple[str, ...]
    is_chronic_duration: bool


def detect_pii(text: str) -> tuple[str, ...]:
    """Detects obvious email or phone patterns so synthetic-only rules stay clear."""
    warnings: list[str] = []
    if EMAIL_RE.search(text):
        warnings.append("email_detected")
    if PHONE_RE.search(text):
        warnings.append("phone_detected")
    return tuple(warnings)


def prepare_intake(intake: IntakeSubmission) -> IntakePreparation:
    """Normalizes an IntakeSubmission without altering its clinical meaning."""
    normalized = re.sub(r"\s+", " ", intake.main_concern.strip())
    return IntakePreparation(
        normalized_concern=normalized,
        age_years=intake.age_years,
        duration_days=intake.duration_days,
        warning_signs=tuple(sorted(s.value for s in intake.warning_signs)),
        pii_warnings=detect_pii(normalized),
        is_chronic_duration=intake.duration_days >= 14,
    )
