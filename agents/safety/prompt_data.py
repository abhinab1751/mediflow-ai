"""Keeps what a person typed apart from our own instructions in every AI prompt."""

import re

# Every tag that a prompt uses around someone's text.
TAGS = ("patient_data", "patient_message", "earlier_messages", "patient_concern", "evidence",
        "facts", "patient_facts", "doctor_notes", "report")
# Also catches "< /report>", "</report x>", a tag without its end, and other signs for < and >.
_TAG = re.compile(rf"[<＜﹤‹〈][\s/／]*(?:{'|'.join(TAGS)})\b(?:[^<>＞﹥›〉\n]{{0,40}}[>＞﹥›〉])?",
                  re.IGNORECASE)


def clean(text: str) -> str:
    """Stops the text from closing its own block early and going on as an instruction."""
    return _TAG.sub("[removed]", text)
