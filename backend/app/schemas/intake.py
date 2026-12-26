from enum import Enum
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class WarningSign(str, Enum):
    CHEST_PAIN = "chest_pain"
    BREATHING_DIFFICULTY = "breathing_difficulty"
    STROKE_SIGNS = "stroke_signs"
    HEAVY_BLEEDING = "heavy_bleeding"
    UNCONSCIOUSNESS = "unconsciousness"
    SELF_HARM_THOUGHTS = "self_harm_thoughts"
    SERIOUS_INJURY = "serious_injury"
    # Pregnancy and the first weeks after birth
    PREGNANCY_BLEEDING = "pregnancy_bleeding"
    AFTER_BIRTH_BLEEDING = "after_birth_bleeding"
    SEVERE_HEADACHE_OR_VISION = "severe_headache_or_vision"
    SUDDEN_SWELLING = "sudden_swelling"
    FITS = "fits"
    BABY_MOVING_LESS = "baby_moving_less"
    WATERS_BROKEN = "waters_broken"
    FEVER = "fever"
    SEVERE_WEAKNESS = "severe_weakness"
    LONG_LABOUR = "long_labour"


PregnancyStatus = Literal["pregnant", "after_birth", "no"]


class IntakeSubmission(BaseModel):
    """Synthetic data only. Deliberately has no name, phone or address."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    age_years: int = Field(ge=0, le=120)
    main_concern: str = Field(min_length=3, max_length=1000)
    duration_days: int = Field(ge=0, le=3650)
    warning_signs: list[WarningSign] = Field(default_factory=list)
    pregnancy_status: PregnancyStatus | None = None  # None means the question was not answered
