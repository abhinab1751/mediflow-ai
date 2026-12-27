"""AI summaries for the doctor"""

import sqlalchemy as sa
from alembic import op

revision = "0023"
down_revision = "0022"


def upgrade() -> None:
    op.create_table(
        "patient_summaries",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("intake_id", sa.Uuid(), sa.ForeignKey("intake_submissions.id"), nullable=False),
        sa.Column("facts", sa.JSON(), nullable=False),
        sa.Column("sentences", sa.JSON(), nullable=False),
        sa.Column("dropped", sa.JSON(), nullable=False),
        sa.Column("model_id", sa.String(100), nullable=False),
        sa.Column("prompt_version", sa.String(20), nullable=False),
        sa.Column("checks_version", sa.String(20), nullable=False),
        sa.Column("written_for", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(),
                  nullable=False),
    )
    op.create_index("ix_patient_summaries_intake_id", "patient_summaries", ["intake_id"])


def downgrade() -> None:
    op.drop_table("patient_summaries")
