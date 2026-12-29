"""hospital stays and their beds"""

import sqlalchemy as sa
from alembic import op

revision = "0035"
down_revision = "0034"


def upgrade() -> None:
    op.create_table(
        "admissions",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("patient_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("doctor_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("admitted_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("admitted_by", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("discharged_at", sa.DateTime(timezone=True)),
        sa.Column("discharged_by", sa.Uuid(), sa.ForeignKey("users.id")),
    )
    op.create_index("ix_admissions_patient_id", "admissions", ["patient_id"])
    op.create_index("uq_patient_admitted", "admissions", ["patient_id"], unique=True,
                    postgresql_where=sa.text("discharged_at IS NULL"))
    op.create_table(
        "bed_stays",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("admission_id", sa.Uuid(), sa.ForeignKey("admissions.id"), nullable=False),
        sa.Column("bed", sa.String(10), nullable=False),
        sa.Column("came_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("left_at", sa.DateTime(timezone=True)),
        sa.Column("ready_at", sa.DateTime(timezone=True)),
    )
    op.create_index("ix_bed_stays_admission_id", "bed_stays", ["admission_id"])
    op.create_index("uq_bed_in_use", "bed_stays", ["bed"], unique=True,
                    postgresql_where=sa.text("ready_at IS NULL"))


def downgrade() -> None:
    op.drop_table("bed_stays")
    op.drop_table("admissions")
