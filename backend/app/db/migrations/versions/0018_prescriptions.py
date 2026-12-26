"""doctors' prescription details and signed prescriptions"""

import sqlalchemy as sa
from alembic import op

revision = "0018"
down_revision = "0017"


def upgrade() -> None:
    op.create_table(
        "prescribers",
        sa.Column("doctor_id", sa.Uuid(), sa.ForeignKey("users.id"), primary_key=True),
        sa.Column("full_name", sa.String(80), nullable=False),
        sa.Column("qualification", sa.String(80), nullable=False),
        sa.Column("registration_number", sa.String(40), nullable=False),
        sa.Column("council", sa.String(80), nullable=False),
        sa.Column("clinic_name", sa.String(100), nullable=False),
        sa.Column("clinic_address", sa.String(200), nullable=False),
        sa.Column("signature", sa.Text(), nullable=False),
    )
    op.create_table(
        "prescriptions",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("number", sa.String(12), nullable=False, unique=True),
        sa.Column("intake_id", sa.Uuid(), sa.ForeignKey("intake_submissions.id"), nullable=False),
        sa.Column("patient_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("doctor_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("content", sa.JSON(), nullable=False),
        sa.Column("warnings", sa.JSON(), nullable=False),
        sa.Column("rules_version", sa.String(40), nullable=False),
        sa.Column("signed_at", sa.DateTime(timezone=True), server_default=sa.func.now(),
                  nullable=False),
        sa.Column("cancelled_at", sa.DateTime(timezone=True)),
        sa.Column("cancel_reason", sa.String(200)),
    )
    op.create_index("ix_prescriptions_patient_id", "prescriptions", ["patient_id"])


def downgrade() -> None:
    op.drop_table("prescriptions")
    op.drop_table("prescribers")
