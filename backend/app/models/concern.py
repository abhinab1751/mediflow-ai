import uuid
from datetime import datetime

from sqlalchemy import JSON, DateTime, ForeignKey, String, func
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.models.base import Base


class PatientConcern(Base):
    """A health message that a patient wrote to the assistant, for a doctor. Synthetic data only.

    The rest of what a patient writes there is not stored.
    """

    __tablename__ = "patient_concerns"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    patient_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), index=True)
    text: Mapped[str] = mapped_column(String(500))  # copied exactly
    flags: Mapped[list[str]] = mapped_column(JSON)
    urgent: Mapped[bool]
    # The second safety check. Empty when the fixed rules had already raised the alert.
    ai_safety: Mapped[dict | None] = mapped_column(JSON(none_as_null=True))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now())
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    read_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    answer: Mapped[str | None] = mapped_column(String(500))  # the doctor wrote it, never the AI
