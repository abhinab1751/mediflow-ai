"""workflow runs"""

import sqlalchemy as sa
from alembic import op

revision = "0006"
down_revision = "0005"


def upgrade() -> None:
    op.create_table(
        "workflow_runs",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("intake_id", sa.Uuid(), sa.ForeignKey("intake_submissions.id"), nullable=False),
        sa.Column("status", sa.String(30), nullable=False),
        sa.Column("failure", sa.String(40)),
        sa.Column("graph_version", sa.String(20), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True),
                  server_default=sa.func.now(), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True)),
    )
    op.create_index("ix_workflow_runs_intake_id", "workflow_runs", ["intake_id"])


def downgrade() -> None:
    op.drop_table("workflow_runs")
