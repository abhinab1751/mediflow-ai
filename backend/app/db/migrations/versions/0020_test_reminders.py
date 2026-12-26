"""a reminder that the doctor sends about ordered tests"""

import sqlalchemy as sa
from alembic import op

revision = "0020"
down_revision = "0019"


def upgrade() -> None:
    op.add_column("test_orders", sa.Column("reminder", sa.String(400)))
    op.add_column("test_orders", sa.Column("reminded_at", sa.DateTime(timezone=True)))


def downgrade() -> None:
    op.drop_column("test_orders", "reminded_at")
    op.drop_column("test_orders", "reminder")
