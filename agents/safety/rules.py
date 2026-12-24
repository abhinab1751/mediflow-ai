"""Deterministic red-flag rules. No LLM is used here.

PLACEHOLDER rules and wording: a qualified clinician must review them
before any real-world use.
"""

import re
from collections.abc import Iterable

from backend.app.schemas.intake import IntakeSubmission, WarningSign

RULES_VERSION = "0.1-unreviewed"
RULES_REVIEW_STATUS = "pending_clinician_review"

CLINICAL_REVIEW_CHECKLIST: tuple[str, ...] = (
    "Verify every WarningSign enum phrase list for regional language and phrasing gaps.",
    "Confirm escalation wording matches local emergency numbers (112, Tele-MANAS 14416).",
    "Approve false-positive policy (over-escalating negated phrases vs missing urgent cases).",
    "Sign off and bump RULES_VERSION before any real-world or non-synthetic use.",
)

# Matched even after words like "no": over-escalating is preferred to missing one.
PHRASES: dict[WarningSign, tuple[str, ...]] = {
    WarningSign.CHEST_PAIN: ("chest pain", "chest pressure", "chest tightness"),
    WarningSign.BREATHING_DIFFICULTY: (
        "can't breathe", "cannot breathe", "difficulty breathing", "shortness of breath",
    ),
    WarningSign.STROKE_SIGNS: ("face drooping", "slurred speech", "sudden weakness"),
    WarningSign.HEAVY_BLEEDING: ("heavy bleeding", "bleeding won't stop"),
    WarningSign.UNCONSCIOUSNESS: ("unconscious", "passed out", "fainted"),
    WarningSign.SELF_HARM_THOUGHTS: (
        "suicide", "suicidal", "kill myself", "end my life", "self harm", "self-harm",
    ),
}

EMERGENCY_MESSAGE = (
    "This may need urgent help. Call 112 now or go to the nearest emergency "
    "department. If you are thinking about harming yourself, you can also call "
    "Tele-MANAS on 14416. Do not wait for a reply from this app."
)
NO_FLAG_MESSAGE = (
    "No configured warning sign was detected. This does not mean you are safe. "
    "If you feel very unwell or are worried, call 112 or see a doctor."
)


def check_safety(intake: IntakeSubmission) -> dict:
    return check_safety_text(intake.main_concern, intake.warning_signs)


def check_safety_text(text: str, warning_signs: Iterable[WarningSign] = ()) -> dict:
    """The same rules for text of any length, such as an uploaded report."""
    text = re.sub(r"\s+", " ", text.lower().replace("\u2019", "'"))
    flags = set(warning_signs)
    flags |= {sign for sign, words in PHRASES.items() if any(w in text for w in words)}
    return {
        "escalate": bool(flags),
        "flags": sorted(flag.value for flag in flags),
        "message": EMERGENCY_MESSAGE if flags else NO_FLAG_MESSAGE,
        "rules_version": RULES_VERSION,
    }
