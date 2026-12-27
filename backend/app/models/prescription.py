import uuid
from datetime import datetime

from sqlalchemy import JSON, DateTime, ForeignKey, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.models.base import Base


class Prescriber(Base):
    """One doctor's profile. The part up to the signature is printed on every prescription."""

    __tablename__ = "prescribers"

    doctor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), primary_key=True)
    full_name: Mapped[str] = mapped_column(String(80))
    qualification: Mapped[str] = mapped_column(String(80))
    registration_number: Mapped[str] = mapped_column(String(40))
    council: Mapped[str] = mapped_column(String(80))
    clinic_name: Mapped[str] = mapped_column(String(100))
    clinic_address: Mapped[str] = mapped_column(String(200))
    signature: Mapped[str] = mapped_column(Text)  # a small PNG picture, as a data URL
    # Shown to patients who choose a doctor.
    speciality: Mapped[str] = mapped_column(String(60), default="")
    languages: Mapped[str] = mapped_column(String(100), default="")
    photo: Mapped[str] = mapped_column(Text, default="")  # a small JPEG picture, as a data URL


class Prescription(Base):
    """One signed prescription. Synthetic data only.

    It never changes after signing. The doctor can only cancel it and sign a new one.
    """

    __tablename__ = "prescriptions"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)  # made by the web page
    number: Mapped[str] = mapped_column(String(12), unique=True)
    intake_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("intake_submissions.id"))
    patient_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), index=True)
    doctor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    # A full copy, so changing the doctor's details later cannot change a signed page.
    content: Mapped[dict] = mapped_column(JSON)
    warnings: Mapped[list[dict]] = mapped_column(JSON)  # what the doctor read and accepted
    rules_version: Mapped[str] = mapped_column(String(40))
    signed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now())
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cancel_reason: Mapped[str | None] = mapped_column(String(200))
