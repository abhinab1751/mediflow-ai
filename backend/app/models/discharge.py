import uuid
from datetime import datetime

from sqlalchemy import JSON, DateTime, ForeignKey, Index, String, Text, func, text
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.models.base import Base

VALID = text("cancelled_at IS NULL")


class StayNote(Base):
    """What a doctor wrote about a patient in a bed. Synthetic data only. The text never changes:
    a wrong note is taken out and written again."""

    __tablename__ = "stay_notes"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)  # made by the web page
    admission_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("admissions.id"), index=True)
    doctor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    text: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now())
    removed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class DischargeDraft(Base):
    """A first text for the discharge papers. Rows are only added: the newest one is shown."""

    __tablename__ = "discharge_drafts"

    id: Mapped[int] = mapped_column(primary_key=True)
    admission_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("admissions.id"), index=True)
    version: Mapped[str] = mapped_column(String(20))  # of the record it was written from
    facts: Mapped[list[dict]] = mapped_column(JSON)  # exactly what the AI was given
    text: Mapped[str] = mapped_column(Text)
    dropped: Mapped[list[str]] = mapped_column(JSON)  # why facts are in fixed words, never the text
    # Why no AI took part: no_account, urgent or unavailable. Empty when the AI wrote it.
    without_ai: Mapped[str | None] = mapped_column(String(20))
    model_id: Mapped[str | None] = mapped_column(String(100))
    prompt_version: Mapped[str] = mapped_column(String(20))
    checks_version: Mapped[str] = mapped_column(String(20))
    written_for: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now())


class DischargePaper(Base):
    """The discharge papers of one stay, signed by a doctor. Synthetic data only.

    They never change after signing. A doctor can only cancel them and sign new ones.
    """

    __tablename__ = "discharge_papers"
    __table_args__ = (
        # The database itself refuses two valid papers for one stay.
        Index("uq_stay_paper", "admission_id", unique=True,
              postgresql_where=VALID, sqlite_where=VALID),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)  # made by the web page
    number: Mapped[str] = mapped_column(String(12), unique=True)
    admission_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("admissions.id"), index=True)
    patient_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), index=True)
    doctor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    draft_id: Mapped[int | None] = mapped_column(ForeignKey("discharge_drafts.id"))
    content: Mapped[dict] = mapped_column(JSON)  # a full copy of everything on the page
    signed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now())
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cancelled_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    cancel_reason: Mapped[str | None] = mapped_column(String(200))
