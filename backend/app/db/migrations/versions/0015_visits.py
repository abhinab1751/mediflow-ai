"""token numbers and the Today's patients list"""

import sqlalchemy as sa
from alembic import op

revision = "0015"
down_revision = "0014"


def upgrade() -> None:
    op.create_table(
        "visits",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("intake_id", sa.Uuid(), sa.ForeignKey("intake_submissions.id"),
                  nullable=False, unique=True),
        sa.Column("visit_day", sa.Date(), nullable=False),
        sa.Column("token", sa.Integer(), nullable=False),
        sa.Column("called_at", sa.DateTime(timezone=True)),
        sa.Column("called_by", sa.Uuid(), sa.ForeignKey("users.id")),
        sa.Column("done_at", sa.DateTime(timezone=True)),
        sa.Column("done_by", sa.Uuid(), sa.ForeignKey("users.id")),
        sa.UniqueConstraint("visit_day", "token", name="uq_visit_day_token"),
    )


def downgrade() -> None:
    op.drop_table("visits")
