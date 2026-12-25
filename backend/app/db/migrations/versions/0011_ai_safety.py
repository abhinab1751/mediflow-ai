"""add the result of the AI second safety check to intake_submissions"""

import sqlalchemy as sa
from alembic import op

revision = "0011"
down_revision = "0010"


def upgrade() -> None:
    op.add_column("intake_submissions", sa.Column("ai_safety", sa.JSON()))


def downgrade() -> None:
    op.drop_column("intake_submissions", "ai_safety")