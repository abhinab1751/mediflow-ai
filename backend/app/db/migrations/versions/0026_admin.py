"""prices that the admin can change, and ending the sign-in of a removed doctor at once"""

import sqlalchemy as sa
from alembic import op

revision = "0026"
down_revision = "0025"


def upgrade() -> None:
    op.add_column("users", sa.Column("signed_out_at", sa.DateTime(timezone=True)))
    op.create_table(
        "checkup_prices",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("package", sa.String(20), nullable=False),
        sa.Column("price", sa.Integer(), nullable=False),
        sa.Column("changed_by", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("changed_at", sa.DateTime(timezone=True), server_default=sa.func.now(),
                  nullable=False),
    )
    op.create_index("ix_checkup_prices_package", "checkup_prices", ["package"])


def downgrade() -> None:
    op.drop_table("checkup_prices")
    op.drop_column("users", "signed_out_at")
