"""doctors accept or reject bookings"""

import sqlalchemy as sa
from alembic import op

revision = "0017"
down_revision = "0016"


def upgrade() -> None:
    # Bookings that already exist stay confirmed. New ones wait for the doctor.
    op.add_column("doctor_hours", sa.Column("auto_confirm", sa.Boolean(), nullable=False,
                                            server_default=sa.false()))
    op.alter_column("doctor_hours", "auto_confirm", server_default=None)
    op.add_column("appointments", sa.Column("clinic_reason", sa.String(200)))


def downgrade() -> None:
    # The older version does not know requests, so they become normal bookings.
    op.execute("UPDATE appointments SET status = 'booked' WHERE status = 'requested'")
    op.drop_column("appointments", "clinic_reason")
    op.drop_column("doctor_hours", "auto_confirm")
