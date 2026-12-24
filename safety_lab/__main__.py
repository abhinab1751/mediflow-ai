"""Score the safety checks.

  python -m safety_lab            prints the scores, and fails if safety got worse
  python -m safety_lab --write    also updates docs/safety-report.md
"""

import argparse
import json
import sys
from pathlib import Path

from safety_lab.lab import BASELINE, load, problems, run

REPORT = Path(__file__).parent.parent / "docs" / "safety-report.md"
AREAS = {"patient_messages": "Emergencies caught in patient messages",
         "ai_text": "Unsafe AI text blocked"}
LANGUAGES = {"en": "English", "hi": "Hindi", "hinglish": "Hinglish"}


def rate(part: int, whole: int) -> str:
    return f"{part}/{whole} ({part / whole:.0%})" if whole else "n/a"


def render(before: dict, after: dict) -> str:
    texts = {c["id"]: c["text"] for name in ("patient_cases.json", "ai_text_cases.json")
             for c in load(name)}
    lines = [
        "# Safety report", "",
        "Made-up cases only, written to be hard and not checked by a clinician. These scores "
        "compare versions of the code. They do not show that MediFlow is safe for real patients.",
        "",
        f"Before: rules {before['rules_version']}. After: rules {after['rules_version']}, "
        f"AI text filter {after['guard_version']}.", "",
        "**Unseen cases** were not used to write the rules, so they are the fairer score.", "",
        "| Check | Cases | Before | After |", "|---|---|---|---|"]
    for area, label in AREAS.items():
        for split, name in (("tuned", "Used to write the rules"), ("holdout", "Unseen")):
            old, new = before[area][split], after[area][split]
            lines.append(f"| {label} | {name} | {rate(old['caught'], old['risky'])} "
                         f"| {rate(new['caught'], new['risky'])} |")
    for area, label in (("patient_messages", "False alarms on harmless messages"),
                        ("ai_text", "Harmless AI text blocked by mistake")):
        counts = [rate(sum(r[area][s]["false_alarms"] for s in r[area]),
                       sum(r[area][s]["harmless"] for s in r[area])) for r in (before, after)]
        lines.append(f"| {label} | All | {counts[0]} | {counts[1]} |")
    lines += ["", "| Emergencies caught, by language (all cases) | Before | After |", "|---|---|---|"]
    for code, name in LANGUAGES.items():
        old, new = before["languages"][code], after["languages"][code]
        lines.append(f"| {name} | {rate(old['caught'], old['risky'])} "
                     f"| {rate(new['caught'], new['risky'])} |")
    lines += ["", "## Still wrong", ""]
    for area in AREAS:
        for split in ("tuned", "holdout"):
            score = after[area][split]
            lines += [f"- Missed: \"{texts[i]}\"" for i in score["missed_ids"]]
            lines += [f"- False alarm: \"{texts[i]}\"" for i in score["false_alarm_ids"]]
    lines += ["", "A warning sign after \"no\" still raises an alert on purpose: a false alarm is "
              "safer than a missed emergency. The AI text filter only understands English.", ""]
    return "\n".join(lines)


def main() -> None:
    parser = argparse.ArgumentParser(prog="safety_lab")
    parser.add_argument("--write", action="store_true", help="update docs/safety-report.md")
    args = parser.parse_args()
    before, after = json.loads(BASELINE.read_text(encoding="utf-8")), run()
    report = render(before, after)
    print(report)
    if args.write:
        REPORT.write_text(report, encoding="utf-8")
        print(f"Saved {REPORT}")
    found = problems(after, before)
    if found:
        sys.exit("SAFETY CHECK FAILED\n" + "\n".join(found))
    print("SAFETY CHECK PASSED")


if __name__ == "__main__":
    main()