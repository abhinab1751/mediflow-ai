"""follow-ups: which patients reception has already called"""

import sqlalchemy as sa
from alembic import op

revision = "0034"
down_revision = "0033"


def upgrade() -> None:
    op.create_table(
        "follow_up_calls",
        sa.Column("prescription_id", sa.Uuid(), sa.ForeignKey("prescriptions.id"),
                  primary_key=True),
        sa.Column("called_at", sa.DateTime(timezone=True), server_default=sa.func.now(),
                  nullable=False),
    )


def downgrade() -> None:
    op.drop_table("follow_up_calls")
