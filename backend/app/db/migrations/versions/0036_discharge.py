"""notes about hospital stays, and discharge papers"""

import sqlalchemy as sa
from alembic import op

revision = "0036"
down_revision = "0035"


def _now(name: str) -> sa.Column:
    return sa.Column(name, sa.DateTime(timezone=True), server_default=sa.func.now(),
                     nullable=False)


def upgrade() -> None:
    op.create_table(
        "stay_notes",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("admission_id", sa.Uuid(), sa.ForeignKey("admissions.id"), nullable=False),
        sa.Column("doctor_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        _now("created_at"),
        sa.Column("removed_at", sa.DateTime(timezone=True)),
    )
    op.create_index("ix_stay_notes_admission_id", "stay_notes", ["admission_id"])
    op.create_table(
        "discharge_drafts",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("admission_id", sa.Uuid(), sa.ForeignKey("admissions.id"), nullable=False),
        sa.Column("version", sa.String(20), nullable=False),
        sa.Column("facts", sa.JSON(), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("dropped", sa.JSON(), nullable=False),
        sa.Column("without_ai", sa.String(20)),
        sa.Column("model_id", sa.String(100)),
        sa.Column("prompt_version", sa.String(20), nullable=False),
        sa.Column("checks_version", sa.String(20), nullable=False),
        sa.Column("written_for", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        _now("created_at"),
    )
    op.create_index("ix_discharge_drafts_admission_id", "discharge_drafts", ["admission_id"])
    op.create_table(
        "discharge_papers",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("number", sa.String(12), nullable=False, unique=True),
        sa.Column("admission_id", sa.Uuid(), sa.ForeignKey("admissions.id"), nullable=False),
        sa.Column("patient_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("doctor_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("draft_id", sa.Integer(), sa.ForeignKey("discharge_drafts.id")),
        sa.Column("content", sa.JSON(), nullable=False),
        _now("signed_at"),
        sa.Column("cancelled_at", sa.DateTime(timezone=True)),
        sa.Column("cancelled_by", sa.Uuid(), sa.ForeignKey("users.id")),
        sa.Column("cancel_reason", sa.String(200)),
    )
    op.create_index("ix_discharge_papers_admission_id", "discharge_papers", ["admission_id"])
    op.create_index("ix_discharge_papers_patient_id", "discharge_papers", ["patient_id"])
    op.create_index("uq_stay_paper", "discharge_papers", ["admission_id"], unique=True,
                    postgresql_where=sa.text("cancelled_at IS NULL"))


def downgrade() -> None:
    op.drop_table("discharge_papers")
    op.drop_table("discharge_drafts")
    op.drop_table("stay_notes")
