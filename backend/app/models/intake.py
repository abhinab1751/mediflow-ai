import uuid
from datetime import datetime

from sqlalchemy import JSON, DateTime, ForeignKey, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.models.base import Base


class IntakeRecord(Base):
    """Synthetic data only. Each row belongs to one patient."""

    __tablename__ = "intake_submissions"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    patient_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id"), index=True
    )
    age_years: Mapped[int]
    main_concern: Mapped[str] = mapped_column(Text)
    duration_days: Mapped[int]
    warning_signs: Mapped[list[str]] = mapped_column(JSON)
    # pregnant | after_birth | no. Empty when the question was not answered.
    pregnancy_status: Mapped[str | None] = mapped_column(String(20))
    flags: Mapped[list[str]] = mapped_column(JSON)
    escalated: Mapped[bool]
    rules_version: Mapped[str] = mapped_column(String(40))
    # What the AI second check said. Empty when the rules had already raised an alert.
    ai_safety: Mapped[dict | None] = mapped_column(JSON)
    # Only for a patient without an account: the doctor who filled this in, and the patient's
    # allergies, medicines and long-term illnesses as told to the doctor.
    entered_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    asked: Mapped[dict | None] = mapped_column(JSON)
    submitted_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )