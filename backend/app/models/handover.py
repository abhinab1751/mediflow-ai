import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, String, func
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.models.base import Base


class Handover(Base):
    """One note to the hospital for one urgent intake. Synthetic data only."""

    __tablename__ = "handovers"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    intake_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("intake_submissions.id"), unique=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now())
    # Extra facts the patient may add after the alert. Empty means not known.
    weeks_pregnant: Mapped[int | None]
    days_since_birth: Mapped[int | None]
    started: Mapped[str | None] = mapped_column(String(120))
    facts_added_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    seen_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    arrived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    arrived_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
