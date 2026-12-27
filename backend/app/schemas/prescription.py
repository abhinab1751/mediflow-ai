import base64
import binascii
import uuid
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator

from backend.app.schemas.departments import known_languages

PNG_PREFIX = "data:image/png;base64,"
JPEG_PREFIX = "data:image/jpeg;base64,"
Frequency = Literal["morning", "night", "twice", "three", "four", "weekly", "once", "needed"]


def Line(low: int, high: int):
    """One line of text."""
    return Annotated[str, StringConstraints(
        strip_whitespace=True, min_length=low, max_length=high, pattern=r"^[^\r\n]*$")]


def _is_picture(value: str, prefix: str, first_bytes: bytes) -> bool:
    try:
        data = base64.b64decode(value.removeprefix(prefix), validate=True)
    except binascii.Error:
        return False
    return value.startswith(prefix) and data.startswith(first_bytes)


class PrescriberIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    full_name: Line(2, 80)
    qualification: Line(2, 80)
    registration_number: Line(2, 40)
    council: Line(2, 80)
    clinic_name: Line(2, 100)
    clinic_address: Line(5, 200)
    signature: str = Field(max_length=60_000)
    speciality: Line(0, 60) = ""
    languages: Line(0, 100) = ""
    photo: str = Field(default="", max_length=40_000)

    @field_validator("signature")
    @classmethod
    def is_png(cls, value: str) -> str:
        if not _is_picture(value, PNG_PREFIX, b"\x89PNG\r\n\x1a\n"):
            raise ValueError("The signature must be a PNG picture.")
        return value

    @field_validator("languages")
    @classmethod
    def is_known(cls, value: str) -> str:
        known = known_languages(value)
        if len(known.split(",")) != len(value.split(",")) or bool(known) != bool(value):
            raise ValueError("Choose from English, Hindi and Hinglish.")
        return known

    @field_validator("photo")
    @classmethod
    def is_jpeg(cls, value: str) -> str:
        if value and not _is_picture(value, JPEG_PREFIX, b"\xff\xd8\xff"):
            raise ValueError("The photo must be a JPEG picture.")
        return value


class Medicine(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Line(2, 80)  # generic name
    brand: Line(0, 60) = ""
    form: Literal["tablet", "capsule", "syrup", "drops", "cream", "inhaler", "injection", "other"]
    strength: Line(1, 40)
    dose: Line(1, 40)  # how much each time, such as "1 tablet"
    frequency: Frequency
    food: Literal["before", "after", "any"] = "any"
    days: int = Field(ge=1, le=90)
    quantity: Line(1, 40)  # the total that the pharmacy gives
    note: Line(0, 150) = ""

    @model_validator(mode="after")
    def needs_a_limit(self):
        if self.frequency == "needed" and not self.note:
            raise ValueError("For a medicine taken only when needed, write the most for one day.")
        return self


class PrescriptionIn(BaseModel):
    """Written by the doctor. The patient's age and pregnancy answer come from the form."""

    model_config = ConfigDict(extra="forbid")

    patient_name: Line(2, 80)
    patient_address: Line(3, 200)
    sex: Literal["female", "male", "other"]
    no_allergies: bool  # true only when the doctor asked and the patient has none
    allergies: Line(0, 200) = ""
    diagnosis: Line(0, 200) = ""
    medicines: list[Medicine] = Field(min_length=1, max_length=12)
    advice: str = Field(default="", max_length=600)
    follow_up_days: int | None = Field(default=None, ge=1, le=180)

    @model_validator(mode="after")
    def allergies_were_asked(self):
        if self.no_allergies == bool(self.allergies):
            raise ValueError("Ask about allergies: write them, or tick that there are none.")
        return self


class SignIn(PrescriptionIn):
    prescription_id: uuid.UUID  # the same id sent twice never makes two prescriptions
    accepted: list[str] = Field(default_factory=list, max_length=100)  # ids of the warnings read


class CancelIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reason: Line(3, 200)
