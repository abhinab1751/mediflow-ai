from enum import Enum

from pydantic import BaseModel, ConfigDict, Field


class WarningSign(str, Enum):
    CHEST_PAIN = "chest_pain"
    BREATHING_DIFFICULTY = "breathing_difficulty"
    STROKE_SIGNS = "stroke_signs"
    HEAVY_BLEEDING = "heavy_bleeding"
    UNCONSCIOUSNESS = "unconsciousness"
    SELF_HARM_THOUGHTS = "self_harm_thoughts"


class IntakeSubmission(BaseModel):
    """Synthetic data only. Deliberately has no name, phone or address."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    age_years: int = Field(ge=0, le=120)
    main_concern: str = Field(min_length=3, max_length=1000)
    duration_days: int = Field(ge=0, le=3650)
    warning_signs: list[WarningSign] = Field(default_factory=list)
    consent_given: bool
