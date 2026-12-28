"""assistant: health messages for the doctor, new test reminders and calls about late tests"""

import sqlalchemy as sa
from alembic import op

revision = "0030"
down_revision = "0029"


def upgrade() -> None:
    op.create_table(
        "patient_concerns",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("patient_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False, index=True),
        sa.Column("text", sa.String(500), nullable=False),
        sa.Column("flags", sa.JSON(), nullable=False),
        sa.Column("urgent", sa.Boolean(), nullable=False),
        sa.Column("ai_safety", sa.JSON()),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(),
                  nullable=False),
        sa.Column("read_at", sa.DateTime(timezone=True)),
        sa.Column("read_by", sa.Uuid(), sa.ForeignKey("users.id")),
        sa.Column("answer", sa.String(500)),
    )
    op.add_column("test_orders", sa.Column("remind_day", sa.Date()))
    op.add_column("test_orders", sa.Column("remind_asked_at", sa.DateTime(timezone=True)))
    op.add_column("test_orders", sa.Column("called_at", sa.DateTime(timezone=True)))


def downgrade() -> None:
    for name in ("called_at", "remind_asked_at", "remind_day"):
        op.drop_column("test_orders", name)
    op.drop_table("patient_concerns")
