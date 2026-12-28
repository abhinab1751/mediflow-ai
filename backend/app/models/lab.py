import uuid
from datetime import date, datetime

from sqlalchemy import JSON, Date, DateTime, ForeignKey, String, func
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.models.base import Base


class Lab(Base):
    """One place on the clinic's own list where patients can take tests."""

    __tablename__ = "labs"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)  # made by the web page
    name: Mapped[str] = mapped_column(String(100))
    address: Mapped[str] = mapped_column(String(200))
    phone: Mapped[str] = mapped_column(String(30), default="")
    hours: Mapped[str] = mapped_column(String(100), default="")
    tests: Mapped[list[dict]] = mapped_column(JSON)  # name, price and how to prepare
    active: Mapped[bool] = mapped_column(default=True)


class TestOrder(Base):
    """Tests a doctor asked for, and where to take them. Synthetic data only.

    The order itself never changes after sending. The doctor can cancel it, mark it as complete,
    or send the patient a reminder.
    """

    __tablename__ = "test_orders"
    __test__ = False  # not a pytest class

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)  # made by the web page
    number: Mapped[str] = mapped_column(String(12), unique=True)
    intake_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("intake_submissions.id"))
    patient_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), index=True)
    doctor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), index=True)
    # A full copy, so changing the lab or the doctor's details later cannot change a sent page.
    content: Mapped[dict] = mapped_column(JSON)
    warnings: Mapped[list[str]] = mapped_column(JSON)  # what the doctor read and accepted
    due_day: Mapped[date] = mapped_column(Date)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now())
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cancel_reason: Mapped[str | None] = mapped_column(String(200))
    reminder: Mapped[str | None] = mapped_column(String(400))  # the newest one, approved by the doctor
    reminded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # The day on which the patient asked to be reminded again, and when they asked.
    remind_day: Mapped[date | None] = mapped_column(Date)
    remind_asked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # When reception called the patient about a late test.
    called_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
