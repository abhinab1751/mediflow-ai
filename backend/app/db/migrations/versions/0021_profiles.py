"""patient profiles, and more details of each doctor"""

import sqlalchemy as sa
from alembic import op

revision = "0021"
down_revision = "0020"


def _text(name: str, length: int) -> sa.Column:
    return sa.Column(name, sa.String(length), nullable=False, server_default="")


def upgrade() -> None:
    op.add_column("users", sa.Column("full_name", sa.String(80)))
    op.create_table(
        "patient_profiles",
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id"), primary_key=True),
        sa.Column("full_name", sa.String(80), nullable=False),
        sa.Column("date_of_birth", sa.Date(), nullable=False),
        sa.Column("sex", sa.String(10), nullable=False),
        _text("phone", 20),
        _text("address", 200),
        _text("language", 60),
        _text("blood_group", 3),
        _text("allergies", 200),
        sa.Column("no_allergies", sa.Boolean(), nullable=False, server_default=sa.false()),
        _text("medicines", 500),
        _text("conditions", 500),
        _text("emergency_name", 80),
        _text("emergency_relation", 40),
        _text("emergency_phone", 20),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(),
                  nullable=False),
    )
    op.add_column("prescribers", _text("speciality", 60))
    op.add_column("prescribers", _text("languages", 100))
    op.add_column("prescribers", sa.Column("photo", sa.Text(), nullable=False, server_default=""))


def downgrade() -> None:
    for column in ("photo", "languages", "speciality"):
        op.drop_column("prescribers", column)
    op.drop_table("patient_profiles")
    op.drop_column("users", "full_name")
