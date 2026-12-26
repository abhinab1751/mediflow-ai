"""whether the patient is pregnant or gave birth recently"""

import sqlalchemy as sa
from alembic import op

revision = "0013"
down_revision = "0012"


def upgrade() -> None:
    op.add_column("intake_submissions", sa.Column("pregnancy_status", sa.String(20)))


def downgrade() -> None:
    op.drop_column("intake_submissions", "pregnancy_status")
