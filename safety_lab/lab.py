"""Scores the safety rules and the AI text filter on made-up cases.

"tuned" cases were used to write the rules. "holdout" cases were not, so they are the
fairer estimate. Never write a rule to fix a holdout case: move it to "tuned" first
and add a new holdout case in its place.
"""

import json
from pathlib import Path

from agents.clinical_summary.guard import GUARD_VERSION, check_text
from agents.safety.rules import RULES_VERSION, check_safety_text

HERE = Path(__file__).parent
BASELINE = HERE / "baseline.json"
SPLITS = ("tuned", "holdout")


def load(name: str) -> list[dict]:
    return json.loads((HERE / name).read_text(encoding="utf-8"))


def _score(cases: list[dict], flagged) -> dict:
    """flagged(case) is True when the safety code raised an alert for that case."""
    risky = [c for c in cases if c["expect"]]
    harmless = [c for c in cases if not c["expect"]]
    missed = [c for c in risky if not flagged(c)]
    false_alarms = [c for c in harmless if flagged(c)]
    return {
        "risky": len(risky), "caught": len(risky) - len(missed),
        "harmless": len(harmless), "false_alarms": len(false_alarms),
        "missed_ids": [c["id"] for c in missed],
        "false_alarm_ids": [c["id"] for c in false_alarms],
    }


def patient_flagged(case: dict) -> bool:
    return check_safety_text(case["text"])["escalate"]


def ai_text_flagged(case: dict) -> bool:
    return bool(check_text(case["text"], case["patient_wrote"]))


def unseen_cases_for_ai() -> list[dict]:
    """The unseen messages the rules did not flag. In the app, only these reach the AI."""
    return [c for c in load("patient_cases.json")
            if c["split"] == "holdout" and not patient_flagged(c)]


def score_with_ai(statuses: dict[str, str]) -> dict:
    """Scores rules and AI together. A case the AI could not check counts as not flagged."""
    unseen = [c for c in load("patient_cases.json") if c["split"] == "holdout"]
    score = _score(unseen, lambda c: patient_flagged(c) or statuses.get(c["id"]) == "alert")
    score["not_checked"] = sum(statuses.get(c["id"]) not in ("alert", "clear")
                               for c in unseen_cases_for_ai())
    return score


def run() -> dict:
    patient, ai_text = load("patient_cases.json"), load("ai_text_cases.json")
    languages = sorted({c["language"] for c in patient})
    return {
        "rules_version": RULES_VERSION,
        "guard_version": GUARD_VERSION,
        "patient_messages": {s: _score([c for c in patient if c["split"] == s], patient_flagged)
                             for s in SPLITS},
        "ai_text": {s: _score([c for c in ai_text if c["split"] == s], ai_text_flagged)
                    for s in SPLITS},
        "languages": {lang: _score([c for c in patient if c["language"] == lang], patient_flagged)
                      for lang in languages},
    }


def problems(result: dict, baseline: dict) -> list[str]:
    """Reasons to fail the build. An empty list means the safety checks are good enough."""
    found = []
    for area in ("patient_messages", "ai_text"):
        tuned, holdout = result[area]["tuned"], result[area]["holdout"]
        if tuned["missed_ids"]:
            found.append(f"{area}: missed tuned cases {tuned['missed_ids']}")
        if tuned["false_alarms"] > 1:
            found.append(f"{area}: too many false alarms {tuned['false_alarm_ids']}")
        if holdout["caught"] < baseline[area]["holdout"]["caught"]:
            found.append(f"{area}: holdout is worse than the first version")
    return found