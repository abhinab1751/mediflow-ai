"""handover notes for the hospital"""

import sqlalchemy as sa
from alembic import op

revision = "0014"
down_revision = "0013"


def upgrade() -> None:
    op.create_table(
        "handovers",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("intake_id", sa.Uuid(), sa.ForeignKey("intake_submissions.id"),
                  nullable=False, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(),
                  nullable=False),
        sa.Column("weeks_pregnant", sa.Integer()),
        sa.Column("days_since_birth", sa.Integer()),
        sa.Column("started", sa.String(120)),
        sa.Column("facts_added_at", sa.DateTime(timezone=True)),
        sa.Column("seen_at", sa.DateTime(timezone=True)),
        sa.Column("seen_by", sa.Uuid(), sa.ForeignKey("users.id")),
        sa.Column("arrived_at", sa.DateTime(timezone=True)),
        sa.Column("arrived_by", sa.Uuid(), sa.ForeignKey("users.id")),
    )


def downgrade() -> None:
    op.drop_table("handovers")
