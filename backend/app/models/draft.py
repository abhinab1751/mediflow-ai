import uuid
from datetime import datetime

from sqlalchemy import JSON, DateTime, ForeignKey, String, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.models.base import Base


class DraftSummary(Base):
    """An AI-generated draft. It is never a clinician-approved record."""

    __tablename__ = "draft_summaries"
    __table_args__ = (UniqueConstraint("intake_id", "version", name="uq_draft_intake_version"),)

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    intake_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("intake_submissions.id"), index=True)
    version: Mapped[int]
    content: Mapped[dict] = mapped_column(JSON)
    model_id: Mapped[str] = mapped_column(String(100))
    prompt_version: Mapped[str] = mapped_column(String(20))
    review_status: Mapped[str] = mapped_column(String(20))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
