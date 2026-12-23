"""add original uploaded file columns to patient_reports"""

import sqlalchemy as sa
from alembic import op

revision = "0010"
down_revision = "0009"


def upgrade() -> None:
    op.add_column("patient_reports", sa.Column("file_content_type", sa.String(120)))
    op.add_column("patient_reports", sa.Column("file_bytes", sa.LargeBinary()))


def downgrade() -> None:
    op.drop_column("patient_reports", "file_bytes")
    op.drop_column("patient_reports", "file_content_type")