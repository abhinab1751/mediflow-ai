from pydantic import Field, model_validator

from backend.app.schemas.intake import IntakeSubmission


class DeskVisitIn(IntakeSubmission):
    """What the doctor asks a patient who has no account, at the start of the visit."""

    no_allergies: bool  # true only when the doctor asked and the patient has none
    allergies: str = Field(default="", max_length=200)
    medicines: str = Field(default="", max_length=500)
    conditions: str = Field(default="", max_length=500)

    @model_validator(mode="after")
    def allergies_were_asked(self):
        if self.no_allergies == bool(self.allergies):
            raise ValueError("Ask about allergies: write them, or tick that there are none.")
        return self
