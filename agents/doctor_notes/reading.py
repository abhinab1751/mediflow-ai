"""Turns the notes, sorted by the AI, into a draft for the doctor. No AI is used here.

Every name must stand in the doctor's own notes, or it is left out. Strength, dose, how often and
how many days are read from the notes by the fixed rules below. When the notes are not clear, the
place stays empty, and the doctor fills it in.

PLACEHOLDER rules: a qualified clinician must review them.
"""

import re

from agents.doctor_notes.sorting import SortedNotes
from agents.safety.medicines import RULES as MEDICINE_RULES

WORDS = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7,
         "eight": 8, "nine": 9, "ten": 10}
NUMBER = r"\d+(?:,\d{3})*(?:\.\d+)?"
COUNT = rf"(?:{NUMBER}|{'|'.join(WORDS)})"
UNIT = r"(?:mg|mcg|µg|μg|gm|g|iu|%)(?![a-z])"
STRENGTH = re.compile(
    rf"{NUMBER}(?:\s*/\s*{NUMBER})?\s*{UNIT}(?:\s*/\s*(?:{NUMBER}\s*)?(?:ml|g|puff|dose)\b)?", re.I)
DOSE = re.compile(
    rf"\b(?:{NUMBER}|half|one|two|three)\s*"
    r"(tab(?:let)?s?|cap(?:sule)?s?|ml|puffs?|drops?|tsp|teaspoons?|sachets?|units?)\b", re.I)
PATTERN = re.compile(r"(?<![\d-])([0-4])\s?-\s?([0-4])\s?-\s?([0-4])(?![\d-])")  # such as 1-0-1
DAYS = re.compile(
    rf"(?:\b|(?<=x)|(?<=×))({COUNT})\s*(days?|d|weeks?|wks?|months?)\b|\b(\d+)/7\b"
    r"|\b(tomorrow|today)\b|\b(?:for|after|in|within|x)\s+a\s+(week|month)\b", re.I)
NOT_A_LENGTH = re.compile(  # "since 3 days", "review after 5 days"
    r"\b(?:since|after|in|within|by|review|follow[- ]?up|f/?u|last|past)\s*$", re.I)
MOST = re.compile(
    rf"\bmax(?:imum)?\.?\s*(?:of\s*)?{COUNT}(?:\s*[a-z]+)?\s*(?:a|per|in a|/)\s*(?:day|24\s?h(?:ou)?rs?)\b",
    re.I)
RANGE_BEFORE = re.compile(r"\d\s*(?:-|–|—|/|to|or)\s*$|\.$", re.I)

HOW_OFTEN = {
    "weekly": r"\bweekly\b|\bonce a week\b|\bevery week\b",
    "three": r"\btds\b|\btid\b|\bthrice\b|\b(?:3|three) times\b",
    "twice": r"\bbd\b|\bbid\b|\btwice\b|\b(?:2|two) times\b",
    "four": r"\bqid\b|\bqds\b|\b(?:4|four) times\b",
    "morning": r"\bmornings?\b|\bsubah\b",
    "noon": r"\b(?:after)?noons?\b|\bdopahar\b",
    "night": r"\bhs\b|\bnights?\b|\bbed ?time\b|\braat\b",
    "once": r"\bstat\b|\bsingle dose\b|\bone time only\b",
    "needed": r"\bsos\b|\bprn\b|\b(?:as|when|if|only when) (?:needed|required)\b",
}
FOOD = {"after": r"\bafter (?:food|meals?|eating)\b|\bpc\b",
        "before": r"\bbefore (?:food|meals?|eating)\b|\bempty stomach\b|\bac\b"}
FORMS = {"tablet": r"tab(?:let)?s?", "capsule": r"cap(?:sule)?s?", "syrup": r"sy[rp]up|syp|syr",
         "drops": r"drops?|gtt", "cream": r"cream|ointment|oint", "inhaler": r"inhaler|puffs?|mdi",
         "injection": r"inj(?:ection)?"}
FORM_WORD = "|".join(FORMS.values())
# A dose that changes over time does not fit in one line of the form.
CHANGING = re.compile(
    r"\b(?:then|taper\w*|alternate|every other|reduce|increase|except|skip)\b"
    r"|(?:times|twice|thrice|days?)\s+(?:a|per|/)\s*week\b", re.I)

# Words that turn a name into something not to give or not to do.
NOT_THIS = r"no|not|don'?t|avoid|stop|stopped|hold|without|allergic to|allerg(?:y|ies)|instead of|previous(?:ly)?|earlier|old|last"
BEFORE_NAME = re.compile(rf"\b(?:{NOT_THIS})\b[^,.;\n]*$", re.I)
TAKING_NOW = re.compile(
    r"(?:^\s*on|,\s*on|\balready\s+on|\balready\s+taking|\bis\s+on|\bwas\s+on|\bpatient\s+on|\bpt\s+on|\btaking|\btakes|\btook)\s+"
    rf"(?:(?:{FORM_WORD})\.?\s+)?$", re.I)
AFTER_NAME = re.compile(
    r"^\s*[-:]?\s*(?:is\s+|was\s+)?(?:stopp?e?d?|allerg(?:y|ies)|avoid|not\s+needed|done|normal)\b", re.I)
ALLERGY = re.compile(r"\ballergic to\b|\ballerg(?:y|ies)\b", re.I)
NO_ALLERGY = re.compile(r"\bnkd?a\b|\bno\s+(?:known\s+)?(?:drug\s+)?allerg\w+|\ballerg\w+\s*[-:]?\s*(?:none|nil|no)\b", re.I)
NEGATIVE = re.compile(r"\b(?:no|not|nil|never|without|avoid|stop|don'?t|nahi|mat)\b", re.I)
COME_BACK = re.compile(
    r"\b(?:review|follow|f/?u|come|back|visit|see|again|recheck|return|after|phir)\b", re.I)
BY_WHEN = re.compile(r"\b(?:today|tomorrow|within|in|by|before)\b", re.I)
UNSURE = re.compile(r"(?:\?|\b(?:likely|probabl[ey]|suspected|possibl[ey]|r/o|rule out))\s*$", re.I)
# "Tab X", but not "1 tab at night"
NEW_LINE = re.compile(
    r"(?<!\d)(?<!\d )(?<!half )(?<!one )(?<!two )(?<!\w)(?:tabs?|tablet|caps?|capsule|sy[rp]up|syp|syr"
    r"|inj(?:ection)?|cream|ointment)\.?\s+(?!(?:at|for|after|before|once|twice|thrice|daily|hs|od|bd|bid|tds|tid|qid|sos|prn|stat)\b)"
    r"([a-z][\w-]+)", re.I)
SENTENCE = re.compile(r"[\n;]|(?<=\w{4})\.(?=\s|$)")
PART = re.compile(r"[\n;,]|\.(?=\s|$)")
MEDICINE_WORDS = re.compile(
    r"(?<![a-z])(?:" + "|".join(sorted({re.escape(w) for g in MEDICINE_RULES["groups"].values()
                                        for w in g})) + r")(?![a-z])", re.I)
SHORT_TESTS = {"fbs": "fasting blood sugar", "cxr": "x-ray chest"}  # as written on Indian notes


def _find(words: str, notes: str) -> list[re.Match]:
    """Every place where exactly these words stand in the notes."""
    parts = words.split()
    if not parts or not re.search(r"\w", words):
        return []
    text = r"\s+".join(re.escape(part) for part in parts)
    return list(re.finditer(rf"(?<!\w){text}(?!\w)", notes, re.I))


def _sentence_start(notes: str, position: int) -> int:
    ends = [m.end() for m in SENTENCE.finditer(notes, 0, position)]
    return ends[-1] if ends else 0


def _is_ruled_out(notes: str, start: int, end: int) -> bool:
    before, after = notes[_sentence_start(notes, start):start], notes[end:]
    if BEFORE_NAME.search(before) or TAKING_NOW.search(before) or AFTER_NAME.search(after):
        return True
    # "allergic to penicillin, sulfa": a later name in the list has no number after it.
    rest = SENTENCE.split(after, maxsplit=1)[0].split(",")[0]
    return bool(ALLERGY.search(before)) and not re.search(r"\d", rest)


def _name(text: str) -> str:
    """Without the form in front and the strength behind."""
    text = re.sub(rf"^\s*(?:{FORM_WORD})\b\.?\s*", "", text, flags=re.I)
    return re.sub(rf"\s*{STRENGTH.pattern}.*$", "", text, flags=re.I).strip(" .,:-")


def _names(items: list[str], notes: str, kind: str, notices: list[str]) -> list[tuple[int, int]]:
    """The places of the names that may be used, in the order of the notes."""
    places, invented = {}, 0
    for item in items:
        name = _name(item) if kind == "medicine" else item.strip(" .,:")
        found = _find(name, notes) if 2 <= len(name) <= 80 and re.search(r"[^\W\d]{2}", name) else []
        if not found:
            invented += bool(item.strip())
            continue
        usable = [m for m in found if not _is_ruled_out(notes, *m.span())]
        shown = " ".join(found[0].group().split())
        if not usable:
            notices.append(f"“{shown}” was not put in as a {kind}, because of the words next to "
                           "it in your notes.")
            continue
        if len(usable) > 1 and kind == "medicine":
            notices.append(f"“{shown}” is in your notes more than once. Check its line.")
        places.setdefault(shown.casefold(), usable[0].span())
    if invented:  # the name itself is not shown, so it can never be a suggestion
        notices.append(f"The AI gave a {kind} that is not in your notes. It was left out.")
    spans = sorted(places.values())
    # "paracetamol" inside a longer name that is also on the list
    return [s for s in spans if not any(o != s and o[0] <= s[0] and s[1] <= o[1] for o in spans)]


def _only(matches: list[re.Match], text: str) -> re.Match | None:
    """The one clear match. None when there are several, or a range such as 1-2."""
    if len(matches) != 1 or RANGE_BEFORE.search(text[:matches[0].start()]):
        return None
    return matches[0]


def _days(match: re.Match) -> int:
    if match[3]:
        return int(match[3])
    if match[4]:
        return int(match[4].lower() == "tomorrow")
    if match[5]:
        return 7 if match[5].lower() == "week" else 30
    if match[1].lower() not in WORDS and not match[1].isdigit():
        return 0
    count = WORDS.get(match[1].lower()) or int(match[1])
    unit = match[2].lower()
    return count * (7 if unit.startswith("w") else 30 if unit.startswith("m") else 1)


def _read_medicine(name: str, before: str, text: str) -> tuple[dict, list[tuple[int, int]]]:
    """text: the notes after the name. Returns the line, and which parts of text were used."""
    line = {"name": name, "brand": "", "form": "", "strength": "", "dose": "", "frequency": "",
            "food": "", "days": "", "quantity": "", "note": ""}
    used = []

    def blank(match: re.Match, source: str) -> str:
        used.append(match.span())
        return source[:match.start()] + " " * len(match.group()) + source[match.end():]

    forms = {form for form, words in FORMS.items()
             if re.search(rf"\b(?:{words})\.?\s*$", before, re.I)
             or re.search(rf"^\s*(?:{words})\b", text, re.I)}
    if not forms:
        forms = {form for form, words in FORMS.items() if re.search(rf"\b(?:{words})\b", text, re.I)}
    if len(forms) == 1:
        line["form"] = forms.pop()
    if CHANGING.search(text):
        return line, used  # the doctor writes this one

    if most := _only(list(MOST.finditer(text)), text):
        line["note"] = " ".join(most.group().split())
        text = blank(most, text)
    strengths = list(STRENGTH.finditer(text))
    if found := _only(strengths, text):
        line["strength"] = " ".join(found.group().split())
    for match in strengths:
        text = blank(match, text)

    hits = {key for key, words in HOW_OFTEN.items() if re.search(words, text, re.I)}
    for words in HOW_OFTEN.values():
        used += [m.span() for m in re.finditer(words, text, re.I)]
    pattern = _only(list(PATTERN.finditer(text)), text)
    each = None
    if pattern:
        counts = [int(n) for n in pattern.groups()]
        each = {n for n in counts if n}
        times = tuple(bool(n) for n in counts)
        hits.add({(True, False, True): "twice", (True, True, True): "three",
                  (True, False, False): "morning", (False, False, True): "night"}.get(times, "?"))
        text = blank(pattern, text)
    if hits == {"morning", "night"}:
        hits = {"twice"}
    elif hits == {"morning", "noon", "night"}:
        hits = {"three"}
    if len(hits) == 1 and not hits & {"noon", "?"}:
        line["frequency"] = hits.pop()

    doses = list(DOSE.finditer(text))
    if found := _only(doses, text):
        unit = found[1].lower()
        unit = {"tab": "tablet", "cap": "capsule", "tsp": "teaspoon"}.get(unit.rstrip("s"), unit)
        count = found.group()[:found.start(1) - found.start()].strip().lower()
        count = str(WORDS.get(count, count))
        line["dose"] = f"{count} {unit.rstrip('s') if count in ('1', 'half') else unit}"
        if unit in ("tablet", "capsule") and count not in ("1", "half"):
            line["dose"] = f"{count} {unit}s"
    elif not doses and each and len(each) == 1 and line["form"] in ("tablet", "capsule"):
        count = each.pop()
        line["dose"] = f"{count} {line['form']}{'' if count == 1 else 's'}"
    for match in doses:
        text = blank(match, text)

    lengths = [m for m in DAYS.finditer(text)
               if (m[2] or m[3] or m[5]) and not NOT_A_LENGTH.search(text[:m.start()])
               and not re.match(r"after|in\b|within", m.group(), re.I)]
    if (found := _only(lengths, text)) and 1 <= _days(found) <= 90:
        line["days"] = _days(found)
    used += [m.span() for m in lengths]
    if line["frequency"] == "once":
        line["days"] = 1
    foods = {key for key, words in FOOD.items() if re.search(words, text, re.I)}
    if len(foods) == 1:
        line["food"] = foods.pop()
    for words in FOOD.values():
        used += [m.span() for m in re.finditer(words, text, re.I)]
    return line, used


def _plain_advice(words: str, plain: str) -> str:
    """The AI's sentence, or the doctor's own words when the sentence may say something else."""
    def numbers(text: str) -> set[str]:
        words = WORDS | {"once": 1, "twice": 2, "thrice": 3}
        found = re.findall(rf"\d+(?:\.\d+)?|\b(?:{'|'.join(words)})\b", text.lower())
        return {str(words.get(n, n)) for n in found}

    def medicines(text: str) -> set[str]:
        return {m.lower() for m in MEDICINE_WORDS.findall(text)}

    plain = " ".join(plain.split())
    same = (plain and len(plain) <= 3 * len(words) + 40
            and numbers(plain) == numbers(words)
            and medicines(plain) <= medicines(words)
            and bool(NEGATIVE.search(plain)) == bool(NEGATIVE.search(words)))
    text = plain if same else " ".join(words.split())
    text = text[0].upper() + text[1:]
    return text if text[-1] in ".!?" else f"{text}."


def _clinic_name(name: str, known: list[str]) -> str:
    """The clinic's own spelling of the same test, so that its labs can be matched."""
    def key(text: str) -> frozenset:
        text = SHORT_TESTS.get(text.strip().lower(), text.lower()).replace("x-ray", "xray")
        return frozenset(re.findall(r"\w+", text.replace("x ray", "xray")))

    for test in known:
        inside = re.findall(r"\(([^)]*)\)", test)
        if key(name) in [key(t) for t in (test, re.sub(r"\([^)]*\)", "", test), *inside) if key(t)]:
            return test
    return name


def build_draft(notes: str, answer: SortedNotes, clinic_tests: list[str]) -> dict:
    """The draft for both pages, and what the doctor must look at. Nothing here is saved."""
    notes = re.sub(r"[^\S\n]+", " ", re.sub(r"\s*\n\s*", "\n", notes))  # one space, one new line
    notices: list[str] = []
    used: list[tuple[int, int]] = []

    def copied(words: str, longest: int, may_be_ruled_out: bool = False) -> tuple[str, tuple | None]:
        for match in _find(words.strip(" .,:;"), notes):
            if len(match.group()) <= longest and (
                    may_be_ruled_out or not _is_ruled_out(notes, *match.span())):
                return " ".join(match.group().split()), match.span()
        return "", None

    medicines = _names(answer.medicines, notes, "medicine", notices)[:12]
    tests = [s for s in _names(answer.tests, notes, "test", notices) if s not in medicines][:20]

    diagnosis, place = copied(answer.diagnosis, 200)
    if place:
        if unsure := UNSURE.search(notes, _sentence_start(notes, place[0]), place[0]):
            diagnosis = f"{unsure.group().strip()} {diagnosis}"  # keep the doctor's doubt
        used.append(place)
    allergies = ""
    if NO_ALLERGY.search(notes):
        notices.append("Your notes say that there are no allergies. Please tick that box yourself.")
        used += [m.span() for m in NO_ALLERGY.finditer(notes)]
    else:
        allergies, place = copied(answer.allergies, 200, may_be_ruled_out=True)
        if place and ALLERGY.search(
                notes, _sentence_start(notes, place[0]), min(len(notes), place[1] + 12)):
            used.append(place)
        else:
            allergies = ""
            if ALLERGY.search(notes):
                notices.append("Your notes mention an allergy. Please write it in yourself.")

    def when(words: str, signal: re.Pattern, low: int, high: int) -> tuple[int | None, tuple | None]:
        for match in _find(words.strip(" .,:;"), notes):
            start = max(_sentence_start(notes, match.start()), match.start() - 25)
            found = _only(list(DAYS.finditer(match.group())), match.group())
            if found and low <= _days(found) <= high and signal.search(notes, start, match.end()):
                return _days(found), match.span()
        return None, None

    follow_up_days, follow_place = when(answer.follow_up, COME_BACK, 1, 180)
    within_days, when_place = when(answer.tests_when, BY_WHEN, 0, 90) if tests else (None, None)

    advice, advice_places = [], []
    for item in answer.advice:
        words, place = copied(item.words, 300, may_be_ruled_out=True)
        # A medicine, a test or a visit that already has its own place is not advice as well.
        if not place or any(s[0] < place[1] and place[0] < s[1]
                            for s in [*medicines, *tests, *advice_places, follow_place or (0, 0)]):
            continue
        text = _plain_advice(words, item.plain)
        if len(" ".join([*advice, text])) <= 600:
            advice.append(text)
            advice_places.append(place)
    used += [p for p in [follow_place, when_place, *advice_places, *medicines, *tests] if p]

    lines, starts = [], sorted(start for start, _ in used)
    for match in [*NEW_LINE.finditer(notes), *MEDICINE_WORDS.finditer(notes)]:
        start, end = match.span(1) if match.re is NEW_LINE else match.span()
        if any(a < end and start < b for a, b in used) or _is_ruled_out(notes, start, end):
            continue
        starts.append(match.start())
        notice = f"“{notes[start:end]}” in your notes was not put in. Is it a medicine to add?"
        if notice not in notices:
            notices.append(notice)
    for start, end in medicines:
        stop = min([s for s in starts if s >= end] + [len(notes)])
        cut = SENTENCE.search(notes, end)
        stop = min(stop, cut.start()) if cut else stop
        before = notes[_sentence_start(notes, start):start]
        if CHANGING.search(notes, end, stop):
            notices.append(f"The dose of “{notes[start:end]}” seems to change over time. Please write "
                           "its line yourself.")
        line, parts = _read_medicine(" ".join(notes[start:end].split()), before, notes[end:stop])
        lines.append(line)
        used += [(end + a, end + b) for a, b in parts]

    # What is left over is shown, so nothing in the notes gets lost quietly.
    left, position = [], 0
    for part in [*PART.finditer(notes), None]:
        stop = part.start() if part else len(notes)
        text = " ".join(notes[position:stop].split())
        if re.search(r"\w{2}", text) and not re.fullmatch(FORM_WORD, text, re.I) and not any(a < stop and position < b for a, b in used):
            left.append(text)
        position = part.end() if part else stop
    return {
        "prescription": {"diagnosis": diagnosis, "allergies": allergies, "medicines": lines,
                         "advice": " ".join(advice), "follow_up_days": follow_up_days},
        "tests": {"names": list(dict.fromkeys(
            _clinic_name(" ".join(notes[a:b].split()), clinic_tests) for a, b in tests)),
                  "within_days": within_days},
        "notices": notices,
        "not_used": left,
    }
