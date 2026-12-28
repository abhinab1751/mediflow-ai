from pydantic import BaseModel, ConfigDict


class ReminderSettingsIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    appointments: bool
    tests: bool
    medicines: bool
