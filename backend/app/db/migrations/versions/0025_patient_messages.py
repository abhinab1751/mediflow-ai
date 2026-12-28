"""the summary for the patient, after a doctor approved it"""

import sqlalchemy as sa
from alembic import op

revision = "0025"
down_revision = "0024"


def upgrade() -> None:
    op.add_column("patient_summaries", sa.Column(
        "patient_facts", sa.JSON(), nullable=False, server_default="[]"))
    op.add_column("patient_summaries", sa.Column(
        "patient_draft", sa.Text(), nullable=False, server_default=""))
    op.create_table(
        "patient_messages",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("summary_id", sa.Integer(), sa.ForeignKey("patient_summaries.id"),
                  nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("approved_by", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("approved_at", sa.DateTime(timezone=True), server_default=sa.func.now(),
                  nullable=False),
        sa.Column("withdrawn_by", sa.Uuid(), sa.ForeignKey("users.id")),
        sa.Column("withdrawn_at", sa.DateTime(timezone=True)),
    )
    op.create_index("ix_patient_messages_summary_id", "patient_messages", ["summary_id"])


def downgrade() -> None:
    op.drop_table("patient_messages")
    op.drop_column("patient_summaries", "patient_draft")
    op.drop_column("patient_summaries", "patient_facts")
