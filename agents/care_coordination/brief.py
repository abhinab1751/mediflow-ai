"""Questions worth asking, for the doctor's one-page brief. Fixed code only: no AI writes them.

They come from facts the form did not give. A clinician must review this list before real use.
"""


def questions_to_ask(*, pregnancy_status: str | None, weeks_pregnant: int | None,
                     days_since_birth: int | None, started: str | None, has_medicines: bool,
                     has_past_visits: bool, asked: bool = False) -> list[str]:
    """asked: a doctor already asked about medicines, allergies and illnesses in this form."""
    questions = []
    if pregnancy_status == "pregnant" and weeks_pregnant is None:
        questions.append("How many weeks pregnant are you?")
    if pregnancy_status == "after_birth" and days_since_birth is None:
        questions.append("How many days ago was the birth?")
    if pregnancy_status is None:
        questions.append("If it applies: are you pregnant, or did you give birth recently?")
    if not started:
        questions.append("When exactly did it start?")
    questions.append("Is it getting better, worse or staying the same?")
    if asked:
        return questions
    questions.append("Are you still taking the medicines in your reports, and anything else?"
                     if has_medicines else "Which medicines are you taking?")
    questions.append("Are you allergic to anything?")
    if not has_past_visits:
        questions.append("Do you have any long-term illness, or past operations?")
    return questions
