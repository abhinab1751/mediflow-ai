from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]


class MessageIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: Text
    # The patient's own last messages. The server does not store the chat.
    earlier: list[Text] = Field(default_factory=list, max_length=3)
    about: Literal["visit", "test"] | None = None  # what the last answer was about
    topic: Literal["visit", "test", "health"] | None = None  # the patient pressed this button


class ReadIn(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    answer: str = Field(default="", max_length=500)
