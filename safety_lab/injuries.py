"""Scores the safety rules on made-up injury messages.

Made-up messages, not checked by a clinician. Never write a rule to fix a "holdout" message.
Move it to "tuned" first and add a new one.
"""

import json

from agents.safety.ai_check import PROMPT_VERSION
from agents.safety.rules import RULES_VERSION
from safety_lab.lab import HERE, SPLITS, _score, load, patient_flagged

CASES = "injury_cases.json"
AI_RESULTS = HERE / "ai_injury_results.json"
LANGUAGES = {"en": "English", "hi": "Hindi", "hinglish": "Hinglish"}


def unseen_injury_cases_for_ai() -> list[dict]:
    """The unseen messages the rules did not flag. On the form, only these reach the AI."""
    return [c for c in load(CASES) if c["split"] == "holdout" and not patient_flagged(c)]


def injury_run() -> dict:
    cases = load(CASES)
    return {
        **{split: _score([c for c in cases if c["split"] == split], patient_flagged)
           for split in SPLITS},
        "languages": {code: _score([c for c in cases if c["language"] == code], patient_flagged)
                      for code in LANGUAGES},
    }


def injury_problems() -> list[str]:
    """Reasons to fail the build. An empty list means the injury rules are good enough."""
    now, found = injury_run(), []
    if now["tuned"]["missed_ids"]:
        found.append(f"injuries: missed tuned cases {now['tuned']['missed_ids']}")
    false_alarms = [i for split in SPLITS for i in now[split]["false_alarm_ids"]]
    if false_alarms:
        found.append(f"injuries: false alarms {false_alarms}")
    return found


def _rate(score: dict, part: str, whole: str) -> str:
    return f"{score[part]}/{score[whole]} ({score[part] / score[whole]:.0%})"


def injury_section() -> list[str]:
    now, texts = injury_run(), {c["id"]: c["text"] for c in load(CASES)}
    lines = ["", "## Serious injuries", "",
             "Rules only, on made-up messages. Rules before 0.4 did not look for injuries. "
             "The same author wrote the messages and the rules, so new messages from someone "
             "else would be a fairer test. Booking an appointment uses these rules without the "
             "AI check.", "",
             "| Check | Used to write the rules | Unseen |", "|---|---|---|"]
    for label, part, whole in (("Serious injuries caught", "caught", "risky"),
                               ("False alarms on harmless messages", "false_alarms", "harmless")):
        lines.append(f"| {label} | {_rate(now['tuned'], part, whole)} "
                     f"| {_rate(now['holdout'], part, whole)} |")
    lines += ["", "| Serious injuries caught, all messages | Score |", "|---|---|"]
    lines += [f"| {name} | {_rate(now['languages'][code], 'caught', 'risky')} |"
              for code, name in LANGUAGES.items()]
    lines += ["", *[f"- Still missed: \"{texts[i]}\"" for split in SPLITS
                    for i in now[split]["missed_ids"]]]
    lines += [f"- False alarm: \"{texts[i]}\"" for split in SPLITS
              for i in now[split]["false_alarm_ids"]]
    return lines + _ai_lines(texts, now["holdout"])


def _ai_lines(texts: dict, rules: dict) -> list[str]:
    saved = json.loads(AI_RESULTS.read_text(encoding="utf-8")) if AI_RESULTS.exists() else {}
    if (saved.get("rules_version"), saved.get("prompt_version")) != (RULES_VERSION, PROMPT_VERSION):
        return ["", "The AI has not been tested on these messages with the current checks. "
                "Run `python -m safety_lab --ai-injuries`."]
    statuses = saved["statuses"]
    unseen = [c for c in load(CASES) if c["split"] == "holdout"]
    both = _score(unseen, lambda c: patient_flagged(c) or statuses.get(c["id"]) == "alert")
    not_checked = sum(statuses.get(c["id"]) not in ("alert", "clear")
                      for c in unseen_injury_cases_for_ai())
    return ["", "### Injuries with the AI second check", "",
            f"Unseen messages only. Model {saved['model_id']}, prompt {saved['prompt_version']}. "
            "One run: AI answers can change between runs.", "",
            "| Check | Rules only | Rules and AI |", "|---|---|---|",
            f"| Serious injuries caught | {_rate(rules, 'caught', 'risky')} "
            f"| {_rate(both, 'caught', 'risky')} |",
            f"| False alarms | {_rate(rules, 'false_alarms', 'harmless')} "
            f"| {_rate(both, 'false_alarms', 'harmless')} |",
            "", f"Messages the AI could not check: {not_checked}.", "",
            *[f"- Still missed: \"{texts[i]}\"" for i in both["missed_ids"]],
            *[f"- False alarm: \"{texts[i]}\"" for i in both["false_alarm_ids"]]]
