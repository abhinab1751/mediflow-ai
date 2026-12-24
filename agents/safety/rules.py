"""Deterministic red-flag rules. No LLM is used here.

PLACEHOLDER rules and wording: a qualified clinician must review them
before any real-world use.
"""

import json
import re
import unicodedata
from collections.abc import Iterable
from pathlib import Path

from backend.app.schemas.intake import IntakeSubmission, WarningSign

# The web app reads this same file, so the browser and the server can never disagree.
_RED_FLAGS = json.loads(Path(__file__).with_name("red_flags.json").read_text(encoding="utf-8"))
RULES_VERSION = _RED_FLAGS["version"]
RULES_REVIEW_STATUS = "pending_clinician_review"

CLINICAL_REVIEW_CHECKLIST: tuple[str, ...] = (
    "Verify every pattern in red_flags.json for regional language and phrasing gaps.",
    "Confirm escalation wording matches local emergency numbers (112, Tele-MANAS 14416).",
    "Approve false-positive policy (over-escalating negated phrases vs missing urgent cases).",
    "Sign off and bump RULES_VERSION before any real-world or non-synthetic use.",
)


def _normalize(text: str) -> str:
    text = unicodedata.normalize("NFC", text.lower().replace("\u2019", "'"))
    return re.sub(r"\s+", " ", text)


# Matched even after words like "no": over-escalating is preferred to missing one.
PATTERNS: dict[WarningSign, tuple[re.Pattern, ...]] = {
    WarningSign(sign): tuple(re.compile(unicodedata.normalize("NFC", p)) for p in patterns)
    for sign, patterns in _RED_FLAGS["patterns"].items()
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
    text = _normalize(text)
    flags = set(warning_signs)
    flags |= {sign for sign, patterns in PATTERNS.items()
              if any(p.search(text) for p in patterns)}
    return {
        "escalate": bool(flags),
        "flags": sorted(flag.value for flag in flags),
        "message": EMERGENCY_MESSAGE if flags else NO_FLAG_MESSAGE,
        "rules_version": RULES_VERSION,
    }