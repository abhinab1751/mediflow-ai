"""bookings of health check-up packages"""

import sqlalchemy as sa
from alembic import op

revision = "0024"
down_revision = "0023"


def upgrade() -> None:
    op.create_table(
        "checkup_bookings",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("patient_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("starts_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("place", sa.Integer(), nullable=False),
        sa.Column("package", sa.JSON(), nullable=False),
        sa.Column("maybe_pregnant", sa.Boolean()),
        sa.Column("status", sa.String(10), nullable=False),
        sa.Column("cancelled_by", sa.String(10)),
        sa.Column("clinic_reason", sa.String(200)),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(),
                  nullable=False),
    )
    op.create_index("ix_checkup_bookings_patient_id", "checkup_bookings", ["patient_id"])
    op.create_index("uq_checkup_place", "checkup_bookings", ["starts_at", "place"], unique=True,
                    postgresql_where=sa.text("status <> 'cancelled'"))


def downgrade() -> None:
    op.drop_table("checkup_bookings")
