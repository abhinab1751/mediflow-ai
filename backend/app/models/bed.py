import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Index, String, text
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.models.base import Base

IN_HOSPITAL = text("discharged_at IS NULL")
NOT_READY = text("ready_at IS NULL")


class Admission(Base):
    """One stay of one patient in the hospital, from the first bed to going home.

    Synthetic data only. It says nothing about why the patient is here.
    """

    __tablename__ = "admissions"
    __table_args__ = (
        # The database itself refuses to admit a patient who is already in a bed.
        Index("uq_patient_admitted", "patient_id", unique=True,
              postgresql_where=IN_HOSPITAL, sqlite_where=IN_HOSPITAL),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    patient_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), index=True)
    doctor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    admitted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    admitted_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    discharged_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    discharged_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))


class BedStay(Base):
    """One bed that a patient had. Moving to another bed makes a second row.

    The bed is free again at ready_at, when it has been cleaned.
    """

    __tablename__ = "bed_stays"
    __table_args__ = (
        # The database itself refuses two patients in one bed, and a bed that is not clean yet.
        Index("uq_bed_in_use", "bed", unique=True,
              postgresql_where=NOT_READY, sqlite_where=NOT_READY),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    admission_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("admissions.id"), index=True)
    bed: Mapped[str] = mapped_column(String(10))  # such as G4, from catalog/wards.json
    came_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    left_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    ready_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
