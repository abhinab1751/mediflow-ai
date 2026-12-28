import uuid
from datetime import datetime, time

from sqlalchemy import JSON, DateTime, ForeignKey, Index, String, Time, func, text
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.models.base import Base

NOT_CANCELLED = text("status <> 'cancelled'")


class DoctorHours(Base):
    """When one doctor sees patients. Times are on the clinic's own clock."""

    __tablename__ = "doctor_hours"

    doctor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), primary_key=True)
    display_name: Mapped[str] = mapped_column(String(80))
    speciality: Mapped[str] = mapped_column(String(60))
    # A key from schemas/departments.py, or empty until the doctor chooses one.
    department: Mapped[str] = mapped_column(String(20), default="")
    weekdays: Mapped[list[int]] = mapped_column(JSON)  # 0 is Monday, 6 is Sunday
    start_time: Mapped[time] = mapped_column(Time)
    end_time: Mapped[time] = mapped_column(Time)
    break_start: Mapped[time | None] = mapped_column(Time)
    break_end: Mapped[time | None] = mapped_column(Time)
    slot_minutes: Mapped[int]
    days_off: Mapped[list[str]] = mapped_column(JSON, default=list)  # dates such as 2026-12-31
    accepting: Mapped[bool] = mapped_column(default=True)
    # False: the doctor accepts or rejects each booking first.
    auto_confirm: Mapped[bool] = mapped_column(default=False)
    # True: patients can choose a video visit instead of coming to the clinic.
    video: Mapped[bool] = mapped_column(default=False)


class Appointment(Base):
    """One booked time with one doctor. Synthetic data only.

    status: requested (the doctor has not answered), booked, done, no_show or cancelled.
    A request holds the time. "Form sent" and "with doctor" are not stored
    here: they come from the patient's form and visit on that day.
    """

    __tablename__ = "appointments"
    __table_args__ = (
        # The database itself refuses a second patient for the same time.
        Index("uq_appointment_time", "doctor_id", "starts_at", unique=True,
              postgresql_where=NOT_CANCELLED, sqlite_where=NOT_CANCELLED),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    doctor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    patient_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), index=True)
    starts_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    minutes: Mapped[int]
    reason: Mapped[str] = mapped_column(String(300))
    video: Mapped[bool] = mapped_column(default=False)  # False: at the clinic
    status: Mapped[str] = mapped_column(String(20), default="booked")
    # patient, clinic, or rejected (the clinic never accepted the request)
    cancelled_by: Mapped[str | None] = mapped_column(String(10))
    clinic_reason: Mapped[str | None] = mapped_column(String(200))  # shown to the patient
    # walk_in or phone when a receptionist booked it. Empty when the patient did it online.
    booked_via: Mapped[str | None] = mapped_column(String(10))
    booked_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    # When reception called: the clinic had cancelled (without an account), or the patient missed it.
    told_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now())
