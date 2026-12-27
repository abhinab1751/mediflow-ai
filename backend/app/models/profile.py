import uuid
from datetime import date, datetime

from sqlalchemy import Date, DateTime, ForeignKey, String, func
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.models.base import Base


class PatientProfile(Base):
    """What a patient wrote about themselves. Synthetic data only.

    No AI reads it. A doctor sees it only while the patient's consent is active.
    """

    __tablename__ = "patient_profiles"

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), primary_key=True)
    full_name: Mapped[str] = mapped_column(String(80))
    date_of_birth: Mapped[date] = mapped_column(Date)
    sex: Mapped[str] = mapped_column(String(10))
    phone: Mapped[str] = mapped_column(String(20), default="")
    address: Mapped[str] = mapped_column(String(200), default="")
    language: Mapped[str] = mapped_column(String(60), default="")
    blood_group: Mapped[str] = mapped_column(String(3), default="")
    # Empty and not no_allergies means: the question was not answered.
    allergies: Mapped[str] = mapped_column(String(200), default="")
    no_allergies: Mapped[bool] = mapped_column(default=False)
    medicines: Mapped[str] = mapped_column(String(500), default="")
    conditions: Mapped[str] = mapped_column(String(500), default="")
    emergency_name: Mapped[str] = mapped_column(String(80), default="")
    emergency_relation: Mapped[str] = mapped_column(String(40), default="")
    emergency_phone: Mapped[str] = mapped_column(String(20), default="")
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
