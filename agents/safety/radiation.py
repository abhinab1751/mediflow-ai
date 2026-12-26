"""Fixed check on ordered tests: radiation in pregnancy. No AI is used here.

PLACEHOLDER rules: a qualified clinician must review them. No warning never means a test is safe.
"""

import json
import re
from pathlib import Path

# The web app reads this same file.
RULES = json.loads(Path(__file__).with_name("radiation_rules.json").read_text(encoding="utf-8"))
RADIATION = RULES["radiation"]


def check_tests(names: list[str], *, age_years: int, pregnancy_status: str | None) -> list[str]:
    """The warnings a doctor must read before ordering."""
    if pregnancy_status == "pregnant":
        message = RADIATION["pregnant"]
    elif pregnancy_status is None and (
            RADIATION["ask_from_age"] <= age_years <= RADIATION["ask_to_age"]):
        message = RADIATION["not_answered"]
    else:
        return []
    return [f"{name} {message}" for name in names
            if any(re.search(p, name.lower()) for p in RADIATION["patterns"])]
