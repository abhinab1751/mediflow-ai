"""patient reports"""

import sqlalchemy as sa
from alembic import op

revision = "0009"
down_revision = "0008"


def upgrade() -> None:
    op.create_table(
        "patient_reports",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("patient_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("document_type", sa.String(40), nullable=False),
        sa.Column("title", sa.String(160), nullable=False),
        sa.Column("filename", sa.String(200)),
        sa.Column("report_date", sa.String(20)),
        sa.Column("raw_text", sa.Text(), nullable=False),
        sa.Column("summary", sa.JSON(), nullable=False),
        sa.Column("summary_source", sa.String(40), nullable=False),
        sa.Column("model_id", sa.String(100)),
        sa.Column("safety_escalated", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("safety_flags", sa.JSON(), nullable=False),
        sa.Column("status", sa.String(30), nullable=False, server_default="pending_confirmation"),
        sa.Column("patient_note", sa.Text()),
        sa.Column("clinician_id", sa.Uuid(), sa.ForeignKey("users.id")),
        sa.Column("clinician_comment", sa.Text()),
        sa.Column("created_at", sa.DateTime(timezone=True),
                  server_default=sa.func.now(), nullable=False),
        sa.Column("confirmed_at", sa.DateTime(timezone=True)),
        sa.Column("reviewed_at", sa.DateTime(timezone=True)),
    )
    op.create_index("ix_patient_reports_patient_id", "patient_reports", ["patient_id"])
    op.create_index("ix_patient_reports_status", "patient_reports", ["status"])


def downgrade() -> None:
    op.drop_table("patient_reports")