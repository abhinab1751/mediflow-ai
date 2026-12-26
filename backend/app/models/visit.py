import uuid
from datetime import date, datetime

from sqlalchemy import Date, DateTime, ForeignKey, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.models.base import Base


class Visit(Base):
    """One place in the clinic's list for one intake. Synthetic data only.

    Waiting: called_at is empty. With doctor: called_at is set. Done: done_at is set.
    """

    __tablename__ = "visits"
    __table_args__ = (UniqueConstraint("visit_day", "token", name="uq_visit_day_token"),)

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    intake_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("intake_submissions.id"), unique=True)
    visit_day: Mapped[date] = mapped_column(Date)  # the clinic's own date, not UTC
    token: Mapped[int]  # starts again at 1 every day
    called_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    called_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    done_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    done_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
