"""Fixed checks on every sentence the AI wrote. A sentence that fails is never shown.

Each sentence is compared only with the facts it names. Every word must come from those facts or
from a short list of plain linking words, so a new medicine, illness or opinion cannot get in.
This can also drop a harmless sentence. That is on purpose: the facts are always shown as well.
It cannot find every mistake, so the doctor must still compare the summary with the record.

PLACEHOLDER word lists: a qualified clinician must review them.
"""

import re

from agents.clinical_summary.guard import check_text

CHECKS_VERSION = "0.1-unreviewed"
MAX_FACTS = 3
MAY_JOIN = {"form", "pregnancy"}  # other sentences keep to one kind of fact

LINKING = """
a an the and or of for with on in at by to from since is was are were has have had been be this
that these it its their they he she his her patient doctor clinic today current currently now also
then who whose which as but while both including there report say said describe complain complaint
present problem symptom concern seen saw visit visited last next previous recent recently medicine
prescription order ordered test mark marked show appointment follow up back come asked write
written wrote note form year old name scheduled
""".split()
# Only allowed in the text for the patient.
TO_PATIENT = "you your please take need remember".split()
NEGATIONS = {"no", "not", "never", "without", "none", "cannot", "nahi", "nahin", "nahee", "mat",
             "नहीं", "नही", "ना", "मत"}
AMOUNT_WORDS = {"one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
                "once", "twice", "daily", "week", "morning", "afternoon", "night", "before", "after",
                "food", "needed", "half"}
MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split()
LONG_MONTH = re.compile(r"\b(jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec)[a-z]+\b")
WORD = re.compile(r"[^\W\d_]+(?:['’][^\W\d_]+)?")
NUMBER = re.compile(r"\d+(?:[.,:/]\d+)*")
# A number together with what it counts: "10 mg", "5 days", "30 dec".
PAIR = re.compile(r"(\d+(?:[.,:/]\d+)*)\s*-?\s*([^\W\d_]+)")


def _plain(text: str) -> str:
    text = re.sub(r"\s+", " ", text.lower().replace("’", "'"))
    text = LONG_MONTH.sub(r"\1", text)
    return re.sub(rf"\b({'|'.join(MONTHS)}) (\d{{1,2}})\b", r"\2 \1", text)  # Dec 26 -> 26 Dec


def _stem(word: str) -> str:
    word = word.removesuffix("'s")
    for ending in ("ing", "ed", "es", "s"):
        if word.endswith(ending) and len(word) - len(ending) >= 3:
            return word.removesuffix(ending).removesuffix("e")
    return word.removesuffix("e") if len(word) > 3 else word


def _words(plain: str) -> list[str]:
    return WORD.findall(plain)


def _pairs(plain: str) -> set[tuple[str, str]]:
    return {(number, _stem(word)) for number, word in PAIR.findall(plain)}


LINKING_STEMS = {_stem(word) for word in LINKING}
NO_AFTER = {"nahi", "nahin", "nahee", "नहीं", "नही"}  # Hindi says "bukhar nahi": the word is before


def _denied(plain: str) -> set[str]:
    """What the text says "no" or "not" about, such as "fever" in "no fever"."""
    words, found = _words(plain), set()
    for at, word in enumerate(words):
        if word in NEGATIONS or word.endswith("n't"):
            near = reversed(words[:at]) if word in NO_AFTER else words[at + 1:]
            found.add(next((s for s in map(_stem, near) if s not in LINKING_STEMS), ""))
    return found


def _must_word(word: str, plain: str) -> bool:
    return re.search(rf"(?<![\w.]){re.escape(word.lower())}", plain) is not None


def why_not(sentence: dict, facts: list[dict], extra: list[str] = ()) -> str | None:
    """The reason to drop this sentence, or None when every check passes."""
    by_id = {fact["id"]: fact for fact in facts}
    ids = list(dict.fromkeys(sentence["facts"]))
    if not ids or len(ids) > MAX_FACTS or any(i not in by_id for i in ids):
        return "facts"
    named = [by_id[i] for i in ids]
    text, sources = _plain(sentence["text"]), [_plain(fact["text"]) for fact in named]
    source = " ".join(sources)

    known = LINKING_STEMS | {_stem(word) for word in [*_words(source), *extra]}
    if any(_stem(word) not in known and word not in NEGATIONS for word in _words(text)):
        return "new_word"
    numbers = set(NUMBER.findall(text))
    if not numbers <= set(NUMBER.findall(source)):
        return "number"
    # The unit counts too: "5 mg for 10 days" is wrong when the record says 10 mg for 5 days.
    fact_pairs = set().union(*map(_pairs, sources))
    counted = {word for _, word in fact_pairs}
    if any(pair not in fact_pairs for pair in _pairs(text) if pair[1] in counted):
        return "number"
    # "Fever and no rash" is wrong when the record says "rash and no fever".
    denied, said = _denied(source), {_stem(word) for word in _words(text)}
    if bool(denied) != bool(_denied(text)) or _denied(text) != denied & (said | {""}):
        return "no_or_not"
    if any(not _must_word(word, text) for fact in named for word in fact["must"]):
        return "status"

    if len(named) > 1 and not {fact["kind"] for fact in named} <= MAY_JOIN:
        if len({(fact["kind"], *fact["must"]) for fact in named}) > 1:
            return "mixed"
        amounts = numbers | (AMOUNT_WORDS & set(_words(text)))
        if any(not amounts <= set(NUMBER.findall(plain)) | set(_words(plain)) for plain in sources):
            return "mixed"
    if found := check_text(text, source):
        return found[0]
    return None


def _join_pieces(kept: list[dict], facts: list[dict]) -> list[dict]:
    """Some models split one fact into pieces, such as "21-year-old." and "For 4 days."

    Others write the patient's words without quotation marks, as if a doctor had said them.
    The fact's own words then replace the sentence, so nothing new is written here.
    """
    text_of = {fact["id"]: fact["text"] for fact in facts}
    quoted = {fact["id"] for fact in facts if fact["kind"] == "form"}
    named = [sentence["facts"] for sentence in kept]
    joined = []
    for sentence in kept:
        ids = sentence["facts"]
        pieces = named.count(ids) > 1 or len(_words(sentence["text"])) < 4
        unquoted = ids[0] in quoted and not re.search('["“]', sentence["text"])
        if len(ids) == 1 and (pieces or unquoted):
            sentence = {"text": text_of[ids[0]], "facts": ids}
        if sentence not in joined:
            joined.append(sentence)
    return joined


def check_sentences(sentences: list[dict], facts: list[dict],
                    extra: list[str] = ()) -> tuple[list[dict], list[str]]:
    """Returns the sentences that may be shown, and why each of the others was dropped."""
    kept, dropped = [], []
    for sentence in sentences:
        reason = why_not(sentence, facts, extra)
        if reason:
            dropped.append(reason)
        elif sentence["text"] not in [k["text"] for k in kept]:
            kept.append({"text": sentence["text"].strip(),
                         "facts": list(dict.fromkeys(sentence["facts"]))})
    return _join_pieces(kept, facts), dropped


def patient_text(sentences: list[dict], facts: list[dict],
                 extra: list[str] = TO_PATIENT) -> tuple[str, list[str]]:
    """The draft for the patient, one sentence on each line, and why sentences were dropped.

    No fact may be missing here: the patient could forget a medicine that is not named. A fact
    that the AI left out, or got wrong, is added in the fixed words of facts.py.
    """
    kept, dropped = check_sentences(sentences, facts, extra)
    named = {fact_id for sentence in kept for fact_id in sentence["facts"]}
    kept += [{"text": fact["text"], "facts": [fact["id"]]}
             for fact in facts if fact["id"] not in named]
    order = [fact["id"] for fact in facts]
    kept.sort(key=lambda sentence: min(order.index(i) for i in sentence["facts"]))
    return "\n".join(sentence["text"] for sentence in kept), dropped
