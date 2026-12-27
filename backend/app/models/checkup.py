import uuid
from datetime import datetime

from sqlalchemy import JSON, DateTime, ForeignKey, Index, String, func
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.models.appointment import NOT_CANCELLED
from backend.app.models.base import Base


class CheckupBooking(Base):
    """One patient's place for a health check-up package. Synthetic data only.

    status: booked, done, no_show or cancelled.
    """

    __tablename__ = "checkup_bookings"
    __table_args__ = (
        # The database itself refuses two patients in the same place at the same time.
        Index("uq_checkup_place", "starts_at", "place", unique=True,
              postgresql_where=NOT_CANCELLED, sqlite_where=NOT_CANCELLED),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)  # made by the web page
    patient_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), index=True)
    starts_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    place: Mapped[int]  # 1 up to places_per_time
    # A full copy, so a later price change cannot change a booking.
    package: Mapped[dict] = mapped_column(JSON)
    # The answer to "Could you be pregnant?". Asked only before an X-ray.
    maybe_pregnant: Mapped[bool | None]
    status: Mapped[str] = mapped_column(String(10), default="booked")
    cancelled_by: Mapped[str | None] = mapped_column(String(10))  # patient or clinic
    clinic_reason: Mapped[str | None] = mapped_column(String(200))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now())
