"""Builds the note the hospital reads. Fixed code only: no AI writes or rewords it.

A fact that nobody gave is listed as not known. It is never guessed.
"""

NOT_COLLECTED = ("Blood pressure", "Blood group", "Allergies and medicines")


def build_note(*, age_years: int, duration_days: int, main_concern: str, flags: list[str],
               ticked: list[str], ai_signs: list[str], pregnancy_status: str | None,
               weeks_pregnant: int | None = None, days_since_birth: int | None = None,
               started: str | None = None) -> dict:
    def found_by(sign: str) -> str:
        if sign in ticked:
            return "patient"
        return "ai" if sign in ai_signs else "rules"

    unknown = []
    if pregnancy_status is None:
        unknown.append("Whether the patient is pregnant or gave birth recently")
    if pregnancy_status == "pregnant" and weeks_pregnant is None:
        unknown.append("Weeks pregnant")
    if pregnancy_status == "after_birth" and days_since_birth is None:
        unknown.append("Days since the birth")
    if not started:
        unknown.append("Exact time it started")
    return {
        "signs": [{"sign": sign, "found_by": found_by(sign)} for sign in flags],
        "patient_words": main_concern,  # copied exactly, never summarised
        "age_years": age_years,
        "duration_days": duration_days,
        "pregnancy_status": pregnancy_status,
        "weeks_pregnant": weeks_pregnant,
        "days_since_birth": days_since_birth,
        "started": started,
        "unknown": [*unknown, *NOT_COLLECTED],
    }
