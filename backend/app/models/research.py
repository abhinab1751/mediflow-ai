import uuid
from datetime import datetime

from sqlalchemy import JSON, Boolean, DateTime, ForeignKey, String, func
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.models.base import Base


class ResearchNote(Base):
    """AI-written evidence summary for one intake. Shown to clinicians only."""

    __tablename__ = "research_notes"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    intake_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("intake_submissions.id"), index=True)
    kb_version: Mapped[str] = mapped_column(String(20))
    evidence_found: Mapped[bool] = mapped_column(Boolean)
    content: Mapped[dict] = mapped_column(JSON)
    retrieved_chunk_ids: Mapped[list] = mapped_column(JSON)
    model_id: Mapped[str | None] = mapped_column(String(100))
    prompt_version: Mapped[str] = mapped_column(String(20))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
