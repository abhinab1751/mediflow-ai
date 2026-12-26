from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

DocumentType = Literal["prescription", "lab_report", "imaging_report", "discharge_summary", "other"]


class ReportSummary(BaseModel):
    """Structured non-diagnostic summary of a patient-provided report or prescription."""

    model_config = ConfigDict(extra="forbid")

    overview: str = Field(min_length=1, max_length=600)
    key_findings: list[str] = Field(default_factory=list, max_length=8)
    medications: list[str] = Field(default_factory=list, max_length=30)
    flagged_values: list[str] = Field(default_factory=list, max_length=30)
    # Sentences that use a word such as "low". Kept apart, so they never crowd out the results.
    flagged_text: list[str] = Field(default_factory=list, max_length=20)
    questions_for_clinic: list[str] = Field(default_factory=list, max_length=6)
    uncertainties: list[str] = Field(default_factory=list, max_length=6)
