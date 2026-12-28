"""video visits: which doctors offer them, which appointments are by video, and the call itself"""

import sqlalchemy as sa
from alembic import op

revision = "0031"
down_revision = "0030"


def upgrade() -> None:
    for table in ("doctor_hours", "appointments"):
        op.add_column(table, sa.Column("video", sa.Boolean(), nullable=False,
                                       server_default=sa.false()))
    op.create_table(
        "video_calls",
        sa.Column("appointment_id", sa.Uuid(), sa.ForeignKey("appointments.id"), primary_key=True),
        sa.Column("doctor_entry", sa.Uuid()),
        sa.Column("doctor_seen_at", sa.DateTime(timezone=True)),
        sa.Column("patient_entry", sa.Uuid()),
        sa.Column("patient_seen_at", sa.DateTime(timezone=True)),
    )
    op.create_table(
        "video_signals",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("appointment_id", sa.Uuid(), sa.ForeignKey("video_calls.appointment_id"),
                  nullable=False, index=True),
        sa.Column("to_entry", sa.Uuid(), nullable=False),
        sa.Column("content", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(),
                  nullable=False),
    )


def downgrade() -> None:
    op.drop_table("video_signals")
    op.drop_table("video_calls")
    for table in ("appointments", "doctor_hours"):
        op.drop_column(table, "video")
