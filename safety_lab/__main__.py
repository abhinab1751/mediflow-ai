"""Score the safety checks.

  python -m safety_lab            prints the scores, and fails if safety got worse
  python -m safety_lab --write    also updates docs/safety-report.md
  python -m safety_lab --ai       first asks your real AI model about the unseen cases the
                                  rules missed (about 24 requests, a few minutes)
  python -m safety_lab --ai-pregnancy
                                  the same for the unseen pregnancy messages
  python -m safety_lab --ai-injuries
                                  the same for the unseen injury messages (about 18 requests,
                                  so run it on another day than the two above)
  python -m safety_lab --try "I keep gasping for air"
                                  sends one message to your real AI model and times it

Add --service groq to any of the AI commands to test the backup service by itself. Its scores are
shown next to the saved ones of OpenRouter, and docs/safety-report.md stays as it is.
"""

import argparse
import json
import sys
import time
from functools import lru_cache
from pathlib import Path

from agents.safety.ai_check import PROMPT_VERSION
from agents.safety.rules import RULES_VERSION
from safety_lab.injuries import (
    AI_RESULTS as INJURY_AI_RESULTS, injury_problems, injury_section, unseen_injury_cases_for_ai)
from safety_lab.lab import BASELINE, load, problems, run, score_with_ai, unseen_cases_for_ai
from safety_lab.pregnancy import (
    AI_RESULTS as PREGNANCY_AI_RESULTS, pregnancy_problems, pregnancy_section,
    unseen_pregnancy_cases_for_ai)
from safety_lab.summaries import summary_problems, summary_section

REPORT = Path(__file__).parent.parent / "docs" / "safety-report.md"
AI_RESULTS = Path(__file__).parent / "ai_results.json"
# Free OpenRouter models allow 20 requests a minute. Groq allows 10, and 8,000 tokens.
SECONDS_BETWEEN_REQUESTS = {"openrouter": 4, "groq": 10}
RETRIES_PER_RUN = 3  # keeps --ai (24) and --ai-pregnancy (20) within 50 free requests a day
AREAS = {"patient_messages": "Emergencies caught in patient messages",
         "ai_text": "Unsafe AI text blocked"}
LANGUAGES = {"en": "English", "hi": "Hindi", "hinglish": "Hinglish"}


def rate(part: int, whole: int) -> str:
    return f"{part}/{whole} ({part / whole:.0%})" if whole else "n/a"


def one_service(service: str):
    """Only this service answers, never its backup, so that a score belongs to one model."""
    from backend.app.core.config import get_settings
    from backend.app.services.safety_service import make_safety_gateway

    return lru_cache(lambda: make_safety_gateway(get_settings(), only=service))


def results_for(service: str, results: Path) -> Path:
    return results if service == "openrouter" else results.with_stem(f"{results.stem}_{service}")


def compare(cases: list[dict], results: Path) -> list[str]:
    """The saved answers of each service for the messages that the rules did not flag."""
    risky = [c["id"] for c in cases if c["expect"]]
    harmless = [c["id"] for c in cases if not c["expect"]]
    texts = {c["id"]: c["text"] for c in cases}
    lines = []
    for service in SECONDS_BETWEEN_REQUESTS:
        path = results_for(service, results)
        if not path.exists():
            continue
        saved = json.loads(path.read_text(encoding="utf-8"))
        statuses = saved["statuses"]
        missed = [i for i in risky if statuses.get(i) != "alert"]
        false_alarms = [i for i in harmless if statuses.get(i) == "alert"]
        unchecked = [i for i in texts if statuses.get(i) not in ("alert", "clear")]
        lines += [f"{service} ({saved['model_id']}, prompt {saved['prompt_version']})",
                  f"  Emergencies caught: {rate(len(risky) - len(missed), len(risky))}",
                  f"  False alarms:       {rate(len(false_alarms), len(harmless))}",
                  f"  Not checked:        {len(unchecked)}",
                  *(f"  Missed: \"{texts[i]}\"" for i in missed)]
    return lines


def ask_real_ai(cases: list[dict], results: Path, service: str = "openrouter") -> None:
    from backend.app.core.config import get_settings
    from backend.app.services.safety_service import ask_ai

    provider, results = one_service(service), results_for(service, results)
    timeout = get_settings().safety_ai_timeout_seconds
    statuses, model, version, retries_left = {}, None, None, RETRIES_PER_RUN
    unusable: dict[str, str] = {}
    for number, case in enumerate(cases, start=1):
        raw_answers: list[str] = []  # safe to keep here: every message is made up
        outcome = ask_ai(provider, case["text"], timeout,
                         attempts=2 if retries_left else 1, on_raw_answer=raw_answers.append)
        retries_left -= max(outcome["attempts"] - 1, 0)
        if raw_answers and (outcome["attempts"] > 1 or outcome["status"] == "unavailable"):
            unusable[case["id"]] = raw_answers[0]
        if outcome["reason"] in ("config", "budget", "rate_limit"):
            sys.exit(f"Stopped, nothing was saved. The AI service said: {outcome['reason']}")
        statuses[case["id"]] = outcome["status"]
        model, version = outcome["model_id"], outcome["prompt_version"]
        print(f"{number}/{len(cases)} {outcome['status']}"
              + (" after a second try" if outcome["attempts"] > 1 else "")
              + (f" ({outcome['reason']})" if outcome["reason"] else ""), flush=True)
        if number < len(cases):
            time.sleep(SECONDS_BETWEEN_REQUESTS[service])
    results.write_text(json.dumps(
        {"model_id": model, "prompt_version": version, "rules_version": RULES_VERSION,
         "statuses": statuses, "unusable_answers": unusable}, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def try_one(text: str, service: str = "openrouter") -> None:
    from backend.app.core.config import get_settings
    from backend.app.services.safety_service import ask_ai

    limit = get_settings().safety_ai_timeout_seconds
    started = time.monotonic()
    outcome = ask_ai(one_service(service), text, limit)
    print(f"Model:  {outcome['model_id']}")
    print(f"Time:   {time.monotonic() - started:.1f} seconds (limit {limit:g})")
    print(f"Result: {outcome['status']}" + (f" ({outcome['reason']})" if outcome["reason"] else ""))
    for sign in outcome["signs"]:
        print(f"Found:  {sign['sign']}")


def ai_section(texts: dict, after: dict) -> list[str]:
    if not AI_RESULTS.exists():
        return []
    saved = json.loads(AI_RESULTS.read_text(encoding="utf-8"))
    if (saved["rules_version"], saved["prompt_version"]) != (RULES_VERSION, PROMPT_VERSION):
        return ["", "## With the AI second check", "",
                "The checks changed since the last AI run. Run `python -m safety_lab --ai` again."]
    rules, both = after["patient_messages"]["holdout"], score_with_ai(saved["statuses"])
    lines = ["", "## With the AI second check", "",
             f"Unseen cases only. Model {saved['model_id']}, prompt {saved['prompt_version']}. "
             "One run: AI answers can change between runs.", "",
             "| Check | Rules only | Rules and AI |", "|---|---|---|",
             f"| Emergencies caught | {rate(rules['caught'], rules['risky'])} "
             f"| {rate(both['caught'], both['risky'])} |",
             f"| False alarms | {rate(rules['false_alarms'], rules['harmless'])} "
             f"| {rate(both['false_alarms'], both['harmless'])} |",
             "", f"Cases the AI could not check: {both['not_checked']}.", ""]
    lines += [f"- Still missed: \"{texts[i]}\"" for i in both["missed_ids"]]
    lines += [f"- False alarm: \"{texts[i]}\"" for i in both["false_alarm_ids"]]
    return lines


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
    lines += ["", "## Still wrong with the rules alone", ""]
    for area in AREAS:
        for split in ("tuned", "holdout"):
            score = after[area][split]
            lines += [f"- Missed: \"{texts[i]}\"" for i in score["missed_ids"]]
            lines += [f"- False alarm: \"{texts[i]}\"" for i in score["false_alarm_ids"]]
    lines += ["", "A warning sign after \"no\" still raises an alert on purpose: a false alarm is "
              "safer than a missed emergency. The AI text filter only understands English."]
    lines += [*ai_section(texts, after), *pregnancy_section(), *injury_section(),
              *summary_section(), ""]
    return "\n".join(lines)


def main() -> None:
    parser = argparse.ArgumentParser(prog="safety_lab")
    parser.add_argument("--write", action="store_true", help="update docs/safety-report.md")
    parser.add_argument("--ai", action="store_true", help="also test the real AI second check")
    parser.add_argument("--ai-pregnancy", action="store_true",
                        help="also test the real AI on the pregnancy messages")
    parser.add_argument("--ai-injuries", action="store_true",
                        help="also test the real AI on the injury messages")
    parser.add_argument("--try", dest="text", metavar="MESSAGE", help="time one real AI request")
    parser.add_argument("--service", choices=list(SECONDS_BETWEEN_REQUESTS), default="openrouter",
                        help="the AI service to test (default: openrouter)")
    args = parser.parse_args()
    if args.text:
        try_one(args.text, args.service)
        return
    sets = [(unseen, results) for wanted, unseen, results in (
        (args.ai, unseen_cases_for_ai, AI_RESULTS),
        (args.ai_pregnancy, unseen_pregnancy_cases_for_ai, PREGNANCY_AI_RESULTS),
        (args.ai_injuries, unseen_injury_cases_for_ai, INJURY_AI_RESULTS)) if wanted]
    if args.service != "openrouter" and not sets:
        parser.error("--service needs --ai, --ai-pregnancy, --ai-injuries or --try")
    for unseen, results in sets:
        ask_real_ai(unseen(), results, args.service)
        if args.service != "openrouter":
            print("\nOnly the messages that the fixed rules did not flag:")
            print("\n".join(compare(unseen(), results)))
    if args.service != "openrouter":
        return
    before, after = json.loads(BASELINE.read_text(encoding="utf-8")), run()
    report = render(before, after)
    print(report)
    if args.write:
        REPORT.write_text(report, encoding="utf-8")
        print(f"Saved {REPORT}")
    found = (problems(after, before) + pregnancy_problems() + injury_problems()
             + summary_problems())
    if found:
        sys.exit("SAFETY CHECK FAILED\n" + "\n".join(found))
    print("SAFETY CHECK PASSED")


if __name__ == "__main__":
    main()