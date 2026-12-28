"""the reception page: patients without an account, and bookings made for a patient"""

import sqlalchemy as sa
from alembic import op

revision = "0027"
down_revision = "0026"


def upgrade() -> None:
    op.create_table(
        "desk_patients",
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id"), primary_key=True),
        sa.Column("phone", sa.String(20), nullable=False),
        sa.Column("added_by", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("added_at", sa.DateTime(timezone=True), server_default=sa.func.now(),
                  nullable=False),
    )
    op.add_column("consent_records", sa.Column(
        "recorded_by", sa.Uuid(), sa.ForeignKey("users.id")))
    op.add_column("appointments", sa.Column("booked_via", sa.String(10)))
    op.add_column("appointments", sa.Column(
        "booked_by", sa.Uuid(), sa.ForeignKey("users.id")))
    op.add_column("appointments", sa.Column("told_at", sa.DateTime(timezone=True)))


def downgrade() -> None:
    op.drop_column("appointments", "told_at")
    op.drop_column("appointments", "booked_by")
    op.drop_column("appointments", "booked_via")
    op.drop_column("consent_records", "recorded_by")
    op.drop_table("desk_patients")
