"""research notes"""

import sqlalchemy as sa
from alembic import op

revision = "0008"
down_revision = "0007"


def upgrade() -> None:
    op.create_table(
        "research_notes",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("intake_id", sa.Uuid(), sa.ForeignKey("intake_submissions.id"), nullable=False),
        sa.Column("kb_version", sa.String(20), nullable=False),
        sa.Column("evidence_found", sa.Boolean(), nullable=False),
        sa.Column("content", sa.JSON(), nullable=False),
        sa.Column("retrieved_chunk_ids", sa.JSON(), nullable=False),
        sa.Column("model_id", sa.String(100)),
        sa.Column("prompt_version", sa.String(20), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True),
                  server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_research_notes_intake_id", "research_notes", ["intake_id"])


def downgrade() -> None:
    op.drop_table("research_notes")
