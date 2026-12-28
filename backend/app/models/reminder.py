import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, String, func
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.models.base import Base


class ReminderSettings(Base):
    """Which reminder emails a patient wants. No row means: all of them."""

    __tablename__ = "reminder_settings"

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), primary_key=True)
    appointments: Mapped[bool] = mapped_column(default=True)  # with a doctor, and check-ups
    tests: Mapped[bool] = mapped_column(default=True)
    medicines: Mapped[bool] = mapped_column(default=True)


class ReminderEmail(Base):
    """One reminder that was emailed. The primary key makes a second email impossible."""

    __tablename__ = "reminder_emails"

    patient_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), primary_key=True)
    # Such as medicine:2026-12-31T08:00. It never holds the name of a medicine or a test.
    key: Mapped[str] = mapped_column(String(80), primary_key=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now())
