"""the clinic's labs, test orders, and which report answers which order"""

import sqlalchemy as sa
from alembic import op

revision = "0019"
down_revision = "0018"


def upgrade() -> None:
    op.create_table(
        "labs",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("name", sa.String(100), nullable=False),
        sa.Column("address", sa.String(200), nullable=False),
        sa.Column("phone", sa.String(30), nullable=False),
        sa.Column("hours", sa.String(100), nullable=False),
        sa.Column("tests", sa.JSON(), nullable=False),
        sa.Column("active", sa.Boolean(), nullable=False),
    )
    op.create_table(
        "test_orders",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("number", sa.String(12), nullable=False, unique=True),
        sa.Column("intake_id", sa.Uuid(), sa.ForeignKey("intake_submissions.id"), nullable=False),
        sa.Column("patient_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("doctor_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("content", sa.JSON(), nullable=False),
        sa.Column("warnings", sa.JSON(), nullable=False),
        sa.Column("due_day", sa.Date(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(),
                  nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True)),
        sa.Column("cancelled_at", sa.DateTime(timezone=True)),
        sa.Column("cancel_reason", sa.String(200)),
    )
    op.create_index("ix_test_orders_patient_id", "test_orders", ["patient_id"])
    op.create_index("ix_test_orders_doctor_id", "test_orders", ["doctor_id"])
    op.add_column("patient_reports", sa.Column("order_id", sa.Uuid()))
    op.create_foreign_key("fk_patient_reports_order_id", "patient_reports", "test_orders",
                          ["order_id"], ["id"])
    op.create_index("ix_patient_reports_order_id", "patient_reports", ["order_id"])


def downgrade() -> None:
    op.drop_index("ix_patient_reports_order_id", "patient_reports")
    op.drop_constraint("fk_patient_reports_order_id", "patient_reports", type_="foreignkey")
    op.drop_column("patient_reports", "order_id")
    op.drop_table("test_orders")
    op.drop_table("labs")
