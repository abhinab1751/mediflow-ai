"""a note from the clinician that the patient can read"""

import sqlalchemy as sa
from alembic import op

revision = "0012"
down_revision = "0011"


def upgrade() -> None:
    # Old rows stay empty, so comments written as internal notes are never shown to patients.
    op.add_column("review_actions", sa.Column("patient_note", sa.Text()))


def downgrade() -> None:
    op.drop_column("review_actions", "patient_note")
