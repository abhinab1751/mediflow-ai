"""Fixed checks on a prescription before the doctor signs it. No AI is used here.

PLACEHOLDER list: it is short, and a qualified clinician or pharmacist must review it.
No warning never means that a prescription is safe.
"""

import json
import re
from pathlib import Path

# The web app's demo mode reads this same file.
RULES = json.loads(Path(__file__).with_name("medicine_rules.json").read_text(encoding="utf-8"))
RULES_VERSION = RULES["version"]


def _plain(text: str) -> str:
    return re.sub(r"\s+", " ", text.lower()).strip()


def _has(text: str, word: str) -> bool:
    return re.search(rf"(?<![a-z]){re.escape(word)}s?(?![a-z])", text) is not None


def _groups(text: str) -> set[str]:
    return {group for group, words in RULES["groups"].items()
            if any(_has(text, word) for word in words)}


def _text(medicine: dict) -> str:
    return _plain(f"{medicine['name']} {medicine.get('brand') or ''}")


def check_medicines(medicines: list[dict], *, allergies: str | None, age_years: int,
                    pregnancy_status: str | None, current: list[dict] = ()) -> dict:
    """current: medicines that the patient may still be taking. "where" says who wrote them down.

    Returns the medicines that must not be signed here, and the warnings a doctor must read.
    """
    blocked, warnings = [], []

    def warn(kind: str, message: str) -> None:
        if message not in [w["message"] for w in warnings]:
            warnings.append({"id": f"{kind}:{_plain(message)}", "kind": kind, "message": message})

    found = [(m, _text(m), _groups(_text(m))) for m in medicines]
    earlier = [(m, _text(m), _groups(_text(m))) for m in current]
    allergy = _plain(allergies or "")
    allergy_groups = _groups(allergy) & set(RULES["allergy"])
    pregnancy, weekly = RULES["pregnancy"], RULES["weekly"]

    for medicine, text, groups in found:
        name = medicine["name"].upper()
        if RULES["paper_only"]["group"] in groups:
            blocked.append(f"{name} {RULES['paper_only']['message']}")
        words = [w for w in re.findall(r"[a-z]{4,}", allergy) if _has(text, w)]
        if allergy and (words or allergy_groups & groups):
            warn("allergy", f"{name}: the patient's allergies say \"{allergies.strip()}\".")
        if pregnancy_status == "pregnant" and groups & set(pregnancy["groups"]):
            warn("pregnancy", f"{name} {pregnancy['message']}")
        for rule in RULES["age"]:
            if rule["group"] in groups and age_years < rule["under"]:
                warn("age", f"{name} {rule['message']}")
        if weekly["group"] in groups and medicine["frequency"] != "weekly":
            warn("weekly", f"{name} {weekly['message']}")

    for index, (medicine, _text_, groups) in enumerate(found):
        name = medicine["name"].upper()
        others = [(m, g, "") for m, _, g in found[index + 1:]]
        others += [(m, g, m.get("where", " (from an earlier prescription)"))
                   for m, _, g in earlier]
        for other, other_groups, where in others:
            other_name = f"{other['name'].upper()}{where}"
            if _plain(other["name"]) == _plain(medicine["name"]):
                warn("same", f"{name} is given twice: also {other_name}." if where
                     else f"{name} is written twice.")
                continue
            for rule in RULES["together"]:
                if (rule["a"] in groups and rule["b"] in other_groups
                        or rule["b"] in groups and rule["a"] in other_groups):
                    warn("together", f"{name} and {other_name} {rule['message']}")
    return {"blocked": blocked, "warnings": warnings, "rules_version": RULES_VERSION}
