"""Deterministic backstop: blocks drafts that look like diagnosis, treatment
advice or reassurance. A phrase is allowed only if the patient wrote it.

PLACEHOLDER lists: a qualified clinician must review them.
"""

import re

from agents.clinical_summary.schemas import SummaryDraft

GUARD_VERSION = "0.2-unreviewed"

# Naming a condition the patient did not name is treated as a diagnosis.
CONDITIONS = (
    r"pneumonia|asthma|bronchitis|tuberculosis|influenza|covid(?:-19)?|dengue|malaria|typhoid|"
    r"sepsis|meningitis|appendicitis|gastritis|migraines?|diabetes|hypertension|an(?:a)?emia|"
    r"arthritis|cancer|tumou?rs?|angina|heart attack|heart failure|stroke|epilepsy|depression|"
    r"infections?"
)
MEDICINES = (
    r"paracetamol|acetaminophen|ibuprofen|aspirin|naproxen|diclofenac|antibiotics?|amoxicillin|"
    r"azithromycin|insulin|metformin|steroids?|antihistamines?|cetirizine|omeprazole|\w+cillin"
)

PATTERNS = {
    "diagnosis": [
        r"\bdiagnos\w*", r"\bconsistent with\b", r"\bsuggestive of\b",
        r"\bindicat(?:es|ing|ive of)\b", r"\b(?:likely|probably)\b",
        rf"\b(?:{CONDITIONS})\b",
        r"\b(?:could|may|might) be (?:an? )?(?:signs?|symptoms?|case|due|caused|related)\b",
        r"\b(?:looks|seems|sounds) like\b", r"\bsuffer(?:s|ing) from\b",
        r"\bdifferential\b", r"\brul(?:e|es|ed) out\b",
    ],
    "treatment": [
        r"\bprescrib\w*", r"\brecommend\w*", r"\badvis(?:e|ed|es)\b",
        r"\bshould (?:take|use|start|stop|see|go|visit|rest)\b", r"\bdoses?\b",
        rf"\b(?:{MEDICINES})\b", r"(?:^|(?<=[.!?]\s))(?:take|give|apply)\s+\w+",
        r"\b(?:start|stop|keep|continue|avoid)\s+(?:taking|using)\b",
        r"\b(?:once|twice|three times|four times)\s+(?:daily|a day)\b",
        r"\bevery\s+\w+\s+hours?\b",
        r"\b\d+(?:\.\d+)?\s?(?:mg|mcg|µg|g|ml|iu|units?|tablets?|capsules?|drops?)\b",
    ],
    "reassurance": [
        r"\b(?:not|isn't|is not|non)[- ](?:serious|urgent|an emergency|dangerous)\b",
        r"\bnothing to worry\b", r"\bno cause for concern\b",
        r"\b(?:is|are) (?:safe|fine|healthy|normal)\b", r"\bno (?:emergency|risk)\b",
        r"\b(?:nothing|no need|no reason) to (?:worry|see|visit|call)\b", r"\bharmless\b",
        r"\b(?:will|should) (?:go away|get better|pass|resolve)\b", r"\bon its own\b",
    ],
}


def _squash(text: str) -> str:
    return text.lower().replace(" ", "")


def find_violations(draft: SummaryDraft, source_text: str) -> list[str]:
    output = ". ".join(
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