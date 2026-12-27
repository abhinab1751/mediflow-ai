"""the department of each doctor"""

import sqlalchemy as sa
from alembic import op

revision = "0022"
down_revision = "0021"

# A first guess from what the doctor already wrote. The doctor can change it under "Your hours".
GUESSES = {
    "general": ("general", "physician", "medicine"),
    "cardiology": ("cardio", "heart"),
    "oncology": ("onco", "cancer"),
    "orthopedics": ("ortho", "bone"),
    "pediatrics": ("pediatr", "paediatr", "child"),
    "gynaecology": ("gynae", "gyne", "obstet"),
    "dermatology": ("dermat", "skin"),
    "ent": ("ear, nose", "otorhino"),
    "neurology": ("neuro",),
}


def upgrade() -> None:
    op.add_column("doctor_hours", sa.Column(
        "department", sa.String(20), nullable=False, server_default=""))
    hours = sa.table("doctor_hours", sa.column("department"), sa.column("speciality"))
    # "general" comes first, so a more exact word in the same text wins.
    for department, words in GUESSES.items():
        op.execute(hours.update().values(department=department).where(
            sa.or_(*(hours.c.speciality.ilike(f"%{word}%") for word in words))))
    op.execute(hours.update().values(department="ent").where(
        sa.func.lower(hours.c.speciality) == "ent"))


def downgrade() -> None:
    op.drop_column("doctor_hours", "department")
