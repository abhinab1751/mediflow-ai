import uuid
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

from backend.app.schemas.prescription import Line


def Lines(low: int, high: int):
    return Annotated[str, StringConstraints(
        strip_whitespace=True, min_length=low, max_length=high)]


class NoteIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    note_id: uuid.UUID  # the same id sent twice never makes two notes
    text: Lines(3, 1000)


class PaperIn(BaseModel):
    """What the doctor writes or checks. Tests, medicines and visits come from the record."""

    model_config = ConfigDict(extra="forbid")

    paper_id: uuid.UUID  # the same id sent twice never makes two papers
    version: str = Field(max_length=20)  # of the record that the doctor had open
    draft_id: int | None = None
    patient_name: Line(2, 80)
    age_years: int = Field(ge=0, le=120)
    sex: Literal["female", "male", "other"]
    no_allergies: bool  # true only when the doctor asked and the patient has none
    allergies: Line(0, 200) = ""
    diagnosis: Line(2, 300)
    course: Lines(10, 8000)  # what happened in the hospital
    condition: Line(3, 200)  # how the patient is on going home
    advice: Lines(0, 1000) = ""

    @model_validator(mode="after")
    def allergies_were_asked(self):
        if self.no_allergies == bool(self.allergies):
            raise ValueError("Ask about allergies: write them, or tick that there are none.")
        return self
