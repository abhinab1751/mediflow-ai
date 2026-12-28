"""a doctor fills in the form for a patient without an account"""

import sqlalchemy as sa
from alembic import op

revision = "0028"
down_revision = "0027"


def upgrade() -> None:
    op.add_column("intake_submissions", sa.Column(
        "entered_by", sa.Uuid(), sa.ForeignKey("users.id")))
    op.add_column("intake_submissions", sa.Column("asked", sa.JSON()))


def downgrade() -> None:
    op.drop_column("intake_submissions", "asked")
    op.drop_column("intake_submissions", "entered_by")
