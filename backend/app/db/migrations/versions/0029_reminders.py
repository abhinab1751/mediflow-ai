"""reminder emails: what a patient wants, and what was already sent"""

import sqlalchemy as sa
from alembic import op

revision = "0029"
down_revision = "0028"


def upgrade() -> None:
    op.create_table(
        "reminder_settings",
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id"), primary_key=True),
        *(sa.Column(name, sa.Boolean(), nullable=False, server_default=sa.true())
          for name in ("appointments", "tests", "medicines")),
    )
    op.create_table(
        "reminder_emails",
        sa.Column("patient_id", sa.Uuid(), sa.ForeignKey("users.id"), primary_key=True),
        sa.Column("key", sa.String(80), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(),
                  nullable=False),
    )


def downgrade() -> None:
    op.drop_table("reminder_emails")
    op.drop_table("reminder_settings")
