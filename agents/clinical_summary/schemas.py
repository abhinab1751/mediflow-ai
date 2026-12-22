from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class SummaryPoint(BaseModel):
    model_config = ConfigDict(extra="forbid")

    statement: str = Field(min_length=1, max_length=300)
    # Provenance: which intake field this statement comes from.
    source: Literal["age_years", "main_concern", "duration_days", "warning_signs"]


class SummaryDraft(BaseModel):
    model_config = ConfigDict(extra="forbid")

    summary: str = Field(min_length=1, max_length=800)
    points: list[SummaryPoint] = Field(min_length=1, max_length=8)
    uncertainties: list[str] = Field(default_factory=list, max_length=6)
