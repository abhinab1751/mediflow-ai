import uuid
from datetime import datetime

from sqlalchemy import JSON, DateTime, String, Text, func
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class IntakeRecord(Base):
    """Synthetic data only. patient_id is added together with login."""

    __tablename__ = "intake_submissions"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    age_years: Mapped[int]
    main_concern: Mapped[str] = mapped_column(Text)
    duration_days: Mapped[int]
    warning_signs: Mapped[list[str]] = mapped_column(JSON)
    flags: Mapped[list[str]] = mapped_column(JSON)
    escalated: Mapped[bool]
    rules_version: Mapped[str] = mapped_column(String(40))
    submitted_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
