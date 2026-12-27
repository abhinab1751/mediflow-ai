from datetime import date
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

from backend.app.schemas.prescription import Line

Phone = Annotated[str, StringConstraints(
    strip_whitespace=True, pattern=r"^$|^\+?[0-9][0-9 ()-]{5,18}$")]
Lines = Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)]
NONE_WORDS = {"none", "no", "nil", "na", "n/a", "nothing", "no known allergies", "nka", "nkda"}


class LanguageIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    language: Literal["English", "Hindi", "Hinglish"]


class ProfileIn(BaseModel):
    """Written by the patient."""

    model_config = ConfigDict(extra="forbid")

    full_name: Line(2, 80)
    date_of_birth: date = Field(ge=date(1900, 1, 1))
    sex: Literal["female", "male", "other"]
    phone: Phone = ""
    address: Line(0, 200) = ""
    language: Literal["", "English", "Hindi", "Hinglish"] = ""  # what their pages are shown in
    blood_group: Literal["", "A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] = ""
    allergies: Line(0, 200) = ""
    no_allergies: bool = False
    medicines: Lines = ""
    conditions: Lines = ""
    emergency_name: Line(0, 80) = ""
    emergency_relation: Line(0, 40) = ""
    emergency_phone: Phone = ""

    @model_validator(mode="after")
    def allergies_make_sense(self):
        # "None" typed as text must not look like the name of an allergy.
        if self.allergies.casefold().strip(" .") in NONE_WORDS:
            self.allergies, self.no_allergies = "", True
        if self.allergies and self.no_allergies:
            raise ValueError("Write your allergies, or tick that you have none. Not both.")
        return self
