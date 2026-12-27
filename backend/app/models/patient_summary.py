import uuid
from datetime import datetime

from sqlalchemy import JSON, DateTime, ForeignKey, String, func
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.models.base import Base


class PatientSummary(Base):
    """An AI summary for the doctor. Rows are only added: the newest one of a form is shown."""

    __tablename__ = "patient_summaries"

    id: Mapped[int] = mapped_column(primary_key=True)
    intake_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("intake_submissions.id"), index=True)
    facts: Mapped[list[dict]] = mapped_column(JSON)  # exactly what the AI was given
    sentences: Mapped[list[dict]] = mapped_column(JSON)  # only those that passed every check
    dropped: Mapped[list[str]] = mapped_column(JSON)  # why the others were left out, never the text
    model_id: Mapped[str] = mapped_column(String(100))
    prompt_version: Mapped[str] = mapped_column(String(20))
    checks_version: Mapped[str] = mapped_column(String(20))
    written_for: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
