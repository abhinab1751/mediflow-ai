import re
import uuid
from typing import Annotated, Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StringConstraints, field_validator

from backend.app.schemas.prescription import Line


class DeskPatientIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    full_name: Line(2, 80)
    phone: Annotated[str, StringConstraints(strip_whitespace=True, max_length=20)]
    # The patient was told what is saved, and said yes. Nothing is saved without it.
    consent: Literal[True]

    @field_validator("phone")
    @classmethod
    def can_be_called(cls, value: str) -> str:
        if not re.fullmatch(r"\+?[0-9][0-9 ()-]*", value) or len(re.sub(r"\D", "", value)) < 8:
            raise ValueError("This is not a complete phone number.")
        return value


class DeskBooking(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    patient_id: uuid.UUID
    doctor_id: uuid.UUID
    starts_at: AwareDatetime
    reason: str = Field(min_length=3, max_length=300)
    via: Literal["walk_in", "phone"]
    video: bool = False  # only for a patient with an account, who joins from there
