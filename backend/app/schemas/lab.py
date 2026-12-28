import uuid
from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from backend.app.schemas.prescription import Line


class OrderedTest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Line(2, 80)
    prep: Line(0, 200) = ""  # how to prepare, such as "nothing to eat for 8 hours"


class LabTest(OrderedTest):
    price: int | None = Field(default=None, ge=0, le=500_000)  # rupees


def _no_test_twice(tests: list) -> list:
    if len({test.name.casefold() for test in tests}) != len(tests):
        raise ValueError("The same test is on the list twice.")
    return tests


class LabIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Line(2, 100)
    address: Line(5, 200)
    phone: Line(0, 30) = ""
    hours: Line(0, 100) = ""
    tests: list[LabTest] = Field(min_length=1, max_length=100)
    active: bool = True

    _tests = field_validator("tests")(_no_test_twice)


class OrderIn(BaseModel):
    """Written by the doctor. The patient's age and pregnancy answer come from the form."""

    model_config = ConfigDict(extra="forbid")

    order_id: uuid.UUID  # the same id sent twice never makes two orders
    patient_name: Line(2, 80)
    sex: Literal["female", "male", "other"]
    tests: list[OrderedTest] = Field(min_length=1, max_length=20)
    lab_id: uuid.UUID | None = None  # None: any lab the patient likes
    within_days: int = Field(ge=0, le=90)  # 0 is today
    note: str = Field(default="", max_length=300)
    accepted: list[str] = Field(default_factory=list, max_length=20)  # the warnings read

    _tests = field_validator("tests")(_no_test_twice)


class RemindIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: Line(5, 400)


class RemindMeIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    day: date


class StepIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reason: Line(0, 200) = ""
