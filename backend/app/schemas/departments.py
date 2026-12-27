"""What patients can choose from. The names shown are in frontend/src/lib/departments.js."""

from typing import Literal, get_args

Department = Literal["general", "cardiology", "oncology", "orthopedics", "pediatrics",
                     "gynaecology", "dermatology", "ent", "neurology"]
DEPARTMENTS: tuple[str, ...] = get_args(Department)
LANGUAGES = ("English", "Hindi", "Hinglish")


def known_languages(text: str) -> str:
    """Only the languages the website works in, always in the same order."""
    spoken = {part.strip().casefold() for part in text.split(",")}
    return ", ".join(name for name in LANGUAGES if name.casefold() in spoken)
