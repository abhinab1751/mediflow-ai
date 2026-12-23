from pydantic import BaseModel, ConfigDict, Field


class Finding(BaseModel):
    model_config = ConfigDict(extra="forbid")

    statement: str = Field(min_length=1, max_length=400)
    cited: list[str] = Field(min_length=1, max_length=4)  # passage labels such as "P1"


class ResearchOutput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    summary: str = Field(min_length=1, max_length=800)
    findings: list[Finding] = Field(min_length=1, max_length=6)
    uncertainties: list[str] = Field(default_factory=list, max_length=6)
