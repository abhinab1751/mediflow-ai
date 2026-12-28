import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, String, func
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.models.base import Base


class CheckupPrice(Base):
    """One row per price change. The newest row of a package is its price now.

    A package without a row still has the price in catalog/checkups.json.
    """

    __tablename__ = "checkup_prices"

    id: Mapped[int] = mapped_column(primary_key=True)
    package: Mapped[str] = mapped_column(String(20), index=True)  # a key from checkups.json
    price: Mapped[int]  # in rupees
    changed_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    changed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now())
