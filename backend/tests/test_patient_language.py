"""The fixed wording that patients read in English, Hindi and Hinglish, and saving the choice."""

import json
import re
from pathlib import Path
from typing import get_args

import pytest
from fastapi.testclient import TestClient

from agents.safety.rules import EMERGENCY_MESSAGE, INJURY_MESSAGE
from backend.app.main import app
from backend.app.models import PatientProfile
from backend.app.schemas.prescription import Frequency
from backend.tests.test_prescriptions import seen
from backend.tests.test_profiles import save
from backend.tests.test_workflow import doctor
from backend.tests.tokens import auth

client = TestClient(app)
WORDS = json.loads((Path(__file__).parents[2] / "frontend/src/lib/patientWords.json")
                   .read_text(encoding="utf-8"))
LANGUAGES = ("en", "hi", "hinglish")
PHRASES = [(kind, phrase) for kind in ("dose", "prep", "note")
           for phrase in WORDS["phrases"][kind]]


def numbers(text):
    return sorted(re.findall(r"\d+(?:\.\d+)?", text))


def gaps(text):
    return set(re.findall(r"\{(\w+)\}", text))


def known(kind, text):
    """The Hindi of a phrase, found in the same way as in patientText.js."""
    for phrase in WORDS["phrases"][kind]:
        if match := re.fullmatch(phrase["pattern"], text, re.I):
            return re.sub(r"\{(\d)\}", lambda gap: match[int(gap[1])], phrase["hi"])
    return None


def test_every_sentence_has_three_languages_and_loses_no_fact():
    for key, entry in WORDS["words"].items():
        assert set(entry) == set(LANGUAGES), key
        for lang in LANGUAGES:
            assert entry[lang].strip(), key
            assert gaps(entry["en"]) <= gaps(entry[lang]), key
            assert numbers(entry[lang]) == numbers(entry["en"]), key


def test_hindi_is_in_hindi_letters_and_hinglish_is_not():
    entries = [*WORDS["words"].items(), *PHRASES, *(("urgent", u) for u in WORDS["phrases"]["urgent"])]
    for key, entry in entries:
        assert not re.search(r"[\u0900-\u097f]", entry["hinglish"]), key
        if gaps(entry["hi"]) and not re.sub(r"\{\w+\}|\W|ml", "", entry["hi"]):
            continue  # only names, dates or units
        assert re.search(r"[\u0900-\u097f]", entry["hi"]), key


def test_every_time_a_doctor_can_choose_has_words():
    for frequency in get_args(Frequency):
        assert f"when_{frequency}" in WORDS["words"]


def test_tomorrow_always_comes_with_the_date():
    # The Hindi word for tomorrow is also the word for yesterday.
    for entry in WORDS["words"].values():
        for lang, word in (("hi", "कल"), ("hinglish", "kal")):
            if word in re.findall(r"[\w\u0900-\u097f]+", entry[lang]):
                assert "day" in gaps(entry[lang])


@pytest.mark.parametrize(("kind", "phrase"), PHRASES)
def test_a_known_phrase_keeps_its_numbers(kind, phrase):
    match = re.fullmatch(phrase["pattern"], phrase["example"], re.I)
    assert match
    for lang in ("hi", "hinglish"):
        shown = re.sub(r"\{(\d)\}", lambda gap: match[int(gap[1])], phrase[lang])
        assert numbers(shown) == numbers(phrase["example"])


@pytest.mark.parametrize(("kind", "text", "hindi"), [
    ("dose", "1 tablet", "1 गोली"), ("dose", "10 tablets", "10 गोली"),
    ("dose", "2.5 ml", "2.5 ml"), ("dose", "half tablet", "आधी (1/2) गोली"),
    # Anything else is never guessed. The patient sees the doctor's own words.
    ("dose", "1-2 tablets", None), ("dose", "1.5 tablets", None), ("dose", "11/2 tablet", None),
    ("dose", "1 tablet or 2", None), ("dose", "0 tablets", None), ("dose", "5 mg", None),
    ("dose", "2 tablets every 6 hours", None), ("dose", "1 tablespoon", None),
    ("note", "At most 3 in one day", None), ("note", "not for fever", None),
    ("prep", "Only water for 8 hours, except your medicines", None),
    ("prep", "Fasting", None)])
def test_only_a_whole_phrase_is_translated(kind, text, hindi):
    assert known(kind, text) == hindi


def test_the_emergency_advice_is_the_one_from_the_safety_rules():
    """After a change in rules.py, its Hindi and Hinglish must be changed too."""
    advice = {entry["en"]: entry for entry in WORDS["phrases"]["urgent"]}
    assert set(advice) == {EMERGENCY_MESSAGE, INJURY_MESSAGE}
    for english, entry in advice.items():
        for lang in ("hi", "hinglish"):
            assert numbers(entry[lang]) == numbers(english)


def test_a_patient_changes_only_the_language():
    headers, _ = seen()
    before = save(headers, language="English").json()
    after = client.put("/profile/language", json={"language": "Hindi"}, headers=headers)
    assert after.status_code == 200
    assert after.json() == before | {"language": "Hindi"}
    assert client.get("/profile", headers=headers).json() == after.json()


def test_saving_the_language_needs_a_profile_and_consent():
    def choose(headers, language="Hindi"):
        return client.put("/profile/language", json={"language": language},
                          headers=headers).status_code

    headers, _ = seen()
    assert choose(headers) == 404
    save(headers)
    assert choose(headers, "Bengali") == 422
    assert choose(doctor()) == 403
    assert choose(auth("patient_new")) == 403
    client.post("/consent", json={"granted": False}, headers=headers)
    assert choose(headers) == 403


def test_a_profile_takes_only_the_three_languages_but_still_shows_an_older_one(db):
    headers, _ = seen()
    assert save(headers, language="Bengali").status_code == 422
    save(headers, language="Hinglish")
    with db.begin() as session:
        session.query(PatientProfile).one().language = "Bengali"
    assert client.get("/profile", headers=headers).json()["language"] == "Bengali"
