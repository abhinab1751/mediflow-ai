import uuid
from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, JSON, LargeBinary, String, Text, Uuid, func
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.models.base import Base


class PatientReport(Base):
    """Patient-provided prescription or medical report with AI confirmation summary."""

    __tablename__ = "patient_reports"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    patient_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), index=True)
    order_id: Mapped[uuid.UUID | None] = mapped_column(  # set when it answers a test order
        ForeignKey("test_orders.id"), index=True)
    document_type: Mapped[str] = mapped_column(String(40))
    title: Mapped[str] = mapped_column(String(160))
    filename: Mapped[str | None] = mapped_column(String(200))
    file_content_type: Mapped[str | None] = mapped_column(String(120))
    file_bytes: Mapped[bytes | None] = mapped_column(LargeBinary)
    report_date: Mapped[str | None] = mapped_column(String(20))
    raw_text: Mapped[str] = mapped_column(Text)
    summary: Mapped[dict] = mapped_column(JSON)
    summary_source: Mapped[str] = mapped_column(String(40))  # llm | deterministic_fallback
    model_id: Mapped[str | None] = mapped_column(String(100))
    safety_escalated: Mapped[bool] = mapped_column(Boolean, default=False)
    safety_flags: Mapped[list] = mapped_column(JSON, default=list)
    status: Mapped[str] = mapped_column(String(30), default="pending_confirmation", index=True)
    patient_note: Mapped[str | None] = mapped_column(Text)
    clinician_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    clinician_comment: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
