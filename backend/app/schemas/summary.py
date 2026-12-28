from typing import Annotated

from pydantic import BaseModel, ConfigDict, StringConstraints


class ApproveIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    summary_id: int
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=3000)]


class TakeBackIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    message_id: int
