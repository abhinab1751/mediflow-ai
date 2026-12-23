"""Deterministic backstop: blocks drafts that look like diagnosis, treatment
advice or reassurance. A phrase is allowed only if the patient wrote it.

PLACEHOLDER lists: a qualified clinician must review them.
"""

import re

from agents.clinical_summary.schemas import SummaryDraft

PATTERNS = {
    "diagnosis": [
        r"\bdiagnos\w*", r"\bconsistent with\b", r"\bsuggestive of\b",
        r"\bindicat(?:es|ing|ive of)\b", r"\b(?:likely|probably)\b",
        r"\bdifferential\b", r"\brul(?:e|es|ed) out\b",
    ],
    "treatment": [
        r"\bprescrib\w*", r"\brecommend\w*", r"\badvis(?:e|ed|es)\b",
        r"\bshould (?:take|use|start|stop|see|go|visit|rest)\b", r"\bdoses?\b",
        r"\b\d+(?:\.\d+)?\s?(?:mg|mcg|µg|g|ml|iu|units?|tablets?|capsules?|drops?)\b",
    ],
    "reassurance": [
        r"\b(?:not|isn't|is not|non)[- ](?:serious|urgent|an emergency|dangerous)\b",
        r"\bnothing to worry\b", r"\bno cause for concern\b",
        r"\b(?:is|are) (?:safe|fine|healthy|normal)\b", r"\bno (?:emergency|risk)\b",
    ],
}


def _squash(text: str) -> str:
    return text.lower().replace(" ", "")


def find_violations(draft: SummaryDraft, source_text: str) -> list[str]:
    output = " ".join(
        [draft.summary, *(p.statement for p in draft.points), *draft.uncertainties]
    )
    return check_text(output, source_text)


def check_text(output: str, source_text: str) -> list[str]:
    output = output.lower()
    allowed = _squash(source_text)
    found = set()
    for category, patterns in PATTERNS.items():
        for pattern in patterns:
            for match in re.finditer(pattern, output):
                if _squash(match.group()) not in allowed:
                    found.add(category)
    return sorted(found)
