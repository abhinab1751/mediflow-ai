import uuid
from datetime import datetime

from sqlalchemy import JSON, DateTime, ForeignKey, String, Text, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.models.base import Base


class DraftSummary(Base):
    """An AI-generated draft. Only a clinician's approval makes it a reviewed record.

    review_status: pending_review, approved, rejected or superseded (a newer draft exists).
    """

    __tablename__ = "draft_summaries"
    __table_args__ = (UniqueConstraint("intake_id", "version", name="uq_draft_intake_version"),)

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    intake_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("intake_submissions.id"), index=True)
    version: Mapped[int]
    content: Mapped[dict] = mapped_column(JSON)
    model_id: Mapped[str] = mapped_column(String(100))
    prompt_version: Mapped[str] = mapped_column(String(20))
    review_status: Mapped[str] = mapped_column(String(20))
    final_content: Mapped[dict | None] = mapped_column(JSON(none_as_null=True))
    reviewed_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class ReviewAction(Base):
    """Append-only record of every review decision."""

    __tablename__ = "review_actions"

    id: Mapped[int] = mapped_column(primary_key=True)
    draft_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("draft_summaries.id"), index=True)
    draft_version: Mapped[int]
    clinician_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    action: Mapped[str] = mapped_column(String(20))
    comment: Mapped[str | None] = mapped_column(Text)  # internal: only clinicians see it
    patient_note: Mapped[str | None] = mapped_column(Text)  # shown to the patient
    edited_content: Mapped[dict | None] = mapped_column(JSON(none_as_null=True))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
