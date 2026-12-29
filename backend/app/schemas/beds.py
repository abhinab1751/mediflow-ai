import uuid

from pydantic import BaseModel, ConfigDict, Field


class BedIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    bed: str = Field(max_length=10)


class AdmitIn(BedIn):
    patient_id: uuid.UUID
    doctor_id: uuid.UUID  # the doctor who looks after the patient during the stay
