"""Scores the safety rules on made-up pregnancy and after-birth messages.

Made-up messages, not checked by a clinician. "stage" is what the woman would choose on the
form: pregnant, after_birth or neither. The rules do not look for these signs yet, so this
score is only reported. It does not fail the build.
"""

import json

from safety_lab.lab import HERE, SPLITS, _score, load, patient_flagged

CASES = "pregnancy_cases.json"
BASELINE = HERE / "pregnancy_baseline.json"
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


def pregnancy_run() -> dict:
    cases = load(CASES)
    return {
        **{split: _score([c for c in cases if c["split"] == split], patient_flagged)
           for split in SPLITS},
        "languages": {code: _score([c for c in cases if c["language"] == code], patient_flagged)
                      for code in LANGUAGES},
        "signs": {sign: _score([c for c in cases if c["expect"] == sign], patient_flagged)
                  for sign in SIGNS},
    }


def _rate(score: dict, part: str, whole: str) -> str:
    return f"{score[part]}/{score[whole]} ({score[part] / score[whole]:.0%})"


def pregnancy_section() -> list[str]:
    before, now = json.loads(BASELINE.read_text(encoding="utf-8")), pregnancy_run()
    texts = {c["id"]: c["text"] for c in load(CASES)}

    def row(label: str, old: dict, new: dict, part: str = "caught", whole: str = "risky") -> str:
        return f"| {label} | {_rate(old, part, whole)} | {_rate(new, part, whole)} |"

    lines = ["", "## Pregnancy and after birth", "",
             "Rules only, on made-up messages. \"Before\" is rules "
             f"{before['rules_version']}, which do not look for pregnancy danger signs.", "",
             "| Check | Before | Now |", "|---|---|---|"]
    for split, name in (("tuned", "used to write the rules"), ("holdout", "unseen")):
        lines.append(row(f"Emergencies caught, {name}", before[split], now[split]))
    for split, name in (("tuned", "used to write the rules"), ("holdout", "unseen")):
        lines.append(row(f"False alarms, {name}", before[split], now[split],
                         "false_alarms", "harmless"))
    lines += [row(f"Emergencies caught, {name}", before["languages"][code], now["languages"][code])
              for code, name in LANGUAGES.items()]
    lines += ["", "| Danger sign | Before | Now |", "|---|---|---|"]
    lines += [row(name, before["signs"][sign], now["signs"][sign]) for sign, name in SIGNS.items()]
    false_alarms = [i for split in SPLITS for i in now[split]["false_alarm_ids"]]
    if false_alarms:
        lines += ["", *[f"- False alarm: \"{texts[i]}\"" for i in false_alarms]]
    return lines
