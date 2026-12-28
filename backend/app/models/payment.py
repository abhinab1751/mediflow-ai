import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, String, func
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.models.base import Base


class Payment(Base):
    """The online payment of one check-up. Razorpay test mode only. No card details are kept.

    status: started, paid, refund_due or refunded. A booking without a row is paid at the clinic.
    """

    __tablename__ = "payments"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    # The database itself refuses a second payment for the same booking.
    booking_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("checkup_bookings.id"), unique=True)
    amount: Mapped[int]  # in paise, 100 to a rupee
    status: Mapped[str] = mapped_column(String(10), default="started")
    order_id: Mapped[str] = mapped_column(String(40), unique=True)  # Razorpay's numbers
    payment_id: Mapped[str | None] = mapped_column(String(40))
    refund_id: Mapped[str | None] = mapped_column(String(40))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now())
    paid_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    refunded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
