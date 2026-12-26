"""Scores the safety rules on made-up pregnancy and after-birth messages.

Made-up messages, not checked by a clinician. "stage" is what the woman would choose on the
form: pregnant, after_birth or neither.

Never write a rule to fix a "holdout" message. Move it to "tuned" first and add a new one.
"""

import json

from agents.safety.ai_check import PROMPT_VERSION
from agents.safety.rules import RULES_VERSION, check_safety_text
from safety_lab.lab import HERE, SPLITS, _score, load, patient_flagged

CASES = "pregnancy_cases.json"
BASELINE = HERE / "pregnancy_baseline.json"
AI_RESULTS = HERE / "ai_pregnancy_results.json"
FORM_ANSWER = {"pregnant": "pregnant", "after_birth": "after_birth", "neither": "no"}
LANGUAGES = {"en": "English", "hi": "Hindi", "hinglish": "Hinglish"}
SIGNS = {
    "pregnancy_bleeding": "Bleeding in pregnancy",
    "after_birth_bleeding": "Heavy bleeding after birth",
    "severe_headache_or_vision": "Severe headache or vision changes",
    "sudden_swelling": "Sudden swelling of the face or hands",
    "fits": "Fits",
    "baby_moving_less": "Baby moving less",
    "waters_broken": "Waters broken early or without labour pains",
    "fever": "High fever",
    "severe_weakness": "Severe weakness or paleness",
    "long_labour": "Labour longer than 12 hours",
}


def flagged_with_form(case: dict) -> bool:
    """The same check when the pregnancy question on the form was answered too."""
    status = FORM_ANSWER[case["stage"]]
    return check_safety_text(case["text"], pregnancy_status=status)["escalate"]


def unseen_pregnancy_cases_for_ai() -> list[dict]:
    """The unseen messages the rules did not flag. In the app, only these reach the AI."""
    return [c for c in load(CASES) if c["split"] == "holdout" and not patient_flagged(c)]


def pregnancy_run() -> dict:
    cases = load(CASES)
    return {
        **{split: _score([c for c in cases if c["split"] == split], patient_flagged)
           for split in SPLITS},
        "with_form": _score([c for c in cases if c["split"] == "holdout"], flagged_with_form),
        "languages": {code: _score([c for c in cases if c["language"] == code], patient_flagged)
                      for code in LANGUAGES},
        "signs": {sign: _score([c for c in cases if c["expect"] == sign], patient_flagged)
                  for sign in SIGNS},
    }


def pregnancy_problems() -> list[str]:
    """Reasons to fail the build. An empty list means the pregnancy rules are good enough."""
    before, now, found = json.loads(BASELINE.read_text(encoding="utf-8")), pregnancy_run(), []
    if now["tuned"]["missed_ids"]:
        found.append(f"pregnancy: missed tuned cases {now['tuned']['missed_ids']}")
    if now["tuned"]["false_alarms"] > 1:
        found.append(f"pregnancy: too many false alarms {now['tuned']['false_alarm_ids']}")
    if now["holdout"]["caught"] < before["holdout"]["caught"]:
        found.append("pregnancy: holdout is worse than the first version")
    return found


def _rate(score: dict, part: str, whole: str) -> str:
    return f"{score[part]}/{score[whole]} ({score[part] / score[whole]:.0%})"


def pregnancy_section() -> list[str]:
    before, now = json.loads(BASELINE.read_text(encoding="utf-8")), pregnancy_run()
    texts = {c["id"]: c["text"] for c in load(CASES)}

    def row(label: str, old: dict, new: dict, part: str = "caught", whole: str = "risky") -> str:
        return f"| {label} | {_rate(old, part, whole)} | {_rate(new, part, whole)} |"

    lines = ["", "## Pregnancy and after birth", "",
             "Rules only, on made-up messages. \"Before\" is rules "
             f"{before['rules_version']}, which did not look for pregnancy danger signs. "
             "The same author wrote the messages and the rules, so new messages from someone "
             "else would be a fairer test.", "",
             "| Check | Before | Now |", "|---|---|---|"]
    for split, name in (("tuned", "used to write the rules"), ("holdout", "unseen")):
        lines.append(row(f"Emergencies caught, {name}", before[split], now[split]))
    for split, name in (("tuned", "used to write the rules"), ("holdout", "unseen")):
        lines.append(row(f"False alarms, {name}", before[split], now[split],
                         "false_alarms", "harmless"))
    lines += [row(f"Emergencies caught, {name}", before["languages"][code], now["languages"][code])
              for code, name in LANGUAGES.items()]
    lines += ["", "When the pregnancy question on the form is answered too, the rules catch "
              f"{_rate(now['with_form'], 'caught', 'risky')} of the unseen emergencies."]
    lines += ["", "| Danger sign | Before | Now |", "|---|---|---|"]
    lines += [row(name, before["signs"][sign], now["signs"][sign]) for sign, name in SIGNS.items()]
    lines += ["", *[f"- Still missed: \"{texts[i]}\"" for split in SPLITS
                    for i in now[split]["missed_ids"]]]
    false_alarms = [i for split in SPLITS for i in now[split]["false_alarm_ids"]]
    if false_alarms:
        lines += ["", *[f"- False alarm: \"{texts[i]}\"" for i in false_alarms]]
    return lines + _ai_lines(texts, now["holdout"])


def _ai_lines(texts: dict, rules: dict) -> list[str]:
    if not AI_RESULTS.exists():
        return []
    saved = json.loads(AI_RESULTS.read_text(encoding="utf-8"))
    if (saved["rules_version"], saved["prompt_version"]) != (RULES_VERSION, PROMPT_VERSION):
        return ["", "The checks changed since the last pregnancy AI run. "
                "Run `python -m safety_lab --ai-pregnancy` again."]
    statuses = saved["statuses"]
    unseen = [c for c in load(CASES) if c["split"] == "holdout"]
    both = _score(unseen, lambda c: patient_flagged(c) or statuses.get(c["id"]) == "alert")
    not_checked = sum(statuses.get(c["id"]) not in ("alert", "clear")
                      for c in unseen_pregnancy_cases_for_ai())
    return ["", "### With the AI second check", "",
            f"Unseen messages only. Model {saved['model_id']}, prompt {saved['prompt_version']}. "
            "One run: AI answers can change between runs.", "",
            "| Check | Rules only | Rules and AI |", "|---|---|---|",
            f"| Emergencies caught | {_rate(rules, 'caught', 'risky')} "
            f"| {_rate(both, 'caught', 'risky')} |",
            f"| False alarms | {_rate(rules, 'false_alarms', 'harmless')} "
            f"| {_rate(both, 'false_alarms', 'harmless')} |",
            "", f"Messages the AI could not check: {not_checked}.", "",
            *[f"- Still missed: \"{texts[i]}\"" for i in both["missed_ids"]],
            *[f"- False alarm: \"{texts[i]}\"" for i in both["false_alarm_ids"]]]
