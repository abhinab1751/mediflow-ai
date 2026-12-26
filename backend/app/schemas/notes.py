from typing import Annotated

from pydantic import BaseModel, ConfigDict, StringConstraints

from agents.doctor_notes.sorting import MAX_NOTES


class NotesIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    notes: Annotated[str, StringConstraints(
        strip_whitespace=True, min_length=5, max_length=MAX_NOTES)]
