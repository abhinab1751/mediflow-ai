import uuid
from datetime import datetime

from sqlalchemy import JSON, DateTime, ForeignKey
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.models.account import timestamp
from backend.app.models.base import Base


class VideoCall(Base):
    """Who is in the video room of one appointment. The picture and sound never come here.

    An entry is one open browser page. It is empty when that person is not in the room, and a
    second page of the same person takes the place of the first.
    """

    __tablename__ = "video_calls"

    appointment_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("appointments.id"), primary_key=True)
    doctor_entry: Mapped[uuid.UUID | None]
    doctor_seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    patient_entry: Mapped[uuid.UUID | None]
    patient_seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class VideoSignal(Base):
    """A short note with which the two browsers find each other. Deleted once it is read."""

    __tablename__ = "video_signals"

    id: Mapped[int] = mapped_column(primary_key=True)
    appointment_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("video_calls.appointment_id"), index=True)
    to_entry: Mapped[uuid.UUID]
    content: Mapped[dict] = mapped_column(JSON)
    created_at: Mapped[datetime] = timestamp()
