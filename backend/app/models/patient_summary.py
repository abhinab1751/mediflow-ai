import uuid
from datetime import datetime

from sqlalchemy import JSON, DateTime, ForeignKey, String, Text, func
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
    # The facts for the patient, and the draft that a doctor may change and approve.
    patient_facts: Mapped[list[dict]] = mapped_column(JSON, default=list, server_default="[]")
    patient_draft: Mapped[str] = mapped_column(Text, default="", server_default="")
    model_id: Mapped[str] = mapped_column(String(100))
    prompt_version: Mapped[str] = mapped_column(String(20))
    checks_version: Mapped[str] = mapped_column(String(20))
    written_for: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class PatientMessage(Base):
    """The exact text that a doctor approved for the patient. Only the newest one is shown."""

    __tablename__ = "patient_messages"

    id: Mapped[int] = mapped_column(primary_key=True)
    summary_id: Mapped[int] = mapped_column(ForeignKey("patient_summaries.id"), index=True)
    text: Mapped[str] = mapped_column(Text)
    approved_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    approved_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    withdrawn_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    withdrawn_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
