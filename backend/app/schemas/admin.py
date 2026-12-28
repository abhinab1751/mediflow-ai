from pydantic import BaseModel, ConfigDict, Field, field_validator

from backend.app.schemas.prescription import Line


class DoctorIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: Line(5, 100)
    full_name: Line(2, 80)  # used only when the person has no account yet
    # True after the admin saw whose account it is. An account that exists is never changed without.
    confirmed: bool = False

    @field_validator("email")
    @classmethod
    def looks_like_an_email(cls, value: str) -> str:
        name, _, domain = value.partition("@")
        if not name or "." not in domain or "@" in domain or " " in value:
            raise ValueError("This is not a complete email address.")
        return value.lower()


class PriceIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    price: int = Field(ge=1, le=1_000_000)  # in rupees
