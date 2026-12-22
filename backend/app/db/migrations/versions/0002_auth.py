"""users, consent, audit log, intake owner"""

import sqlalchemy as sa
from alembic import op

revision = "0002"
down_revision = "0001"


def created():
    return sa.Column("created_at", sa.DateTime(timezone=True),
                     server_default=sa.func.now(), nullable=False)


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("username", sa.String(50), nullable=False, unique=True),
        sa.Column("password_hash", sa.String(200), nullable=False),
        sa.Column("role", sa.String(20), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.Column("token_version", sa.Integer(), nullable=False),
        created(),
    )
    op.create_table(
        "consent_records",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("notice_version", sa.String(20), nullable=False),
        sa.Column("granted", sa.Boolean(), nullable=False),
        created(),
    )
    op.create_index("ix_consent_records_user_id", "consent_records", ["user_id"])
    op.create_table(
        "audit_events",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("actor_id", sa.Uuid()),
        sa.Column("action", sa.String(50), nullable=False),
        sa.Column("resource_id", sa.String(50)),
        sa.Column("outcome", sa.String(20), nullable=False),
        created(),
    )
    # Older test rows have no owner, so the column stays nullable.
    op.add_column("intake_submissions",
                  sa.Column("patient_id", sa.Uuid(), sa.ForeignKey("users.id")))
    op.create_index("ix_intake_submissions_patient_id", "intake_submissions", ["patient_id"])
    # Append-only audit log.
    op.execute("""
        CREATE FUNCTION block_audit_change() RETURNS trigger LANGUAGE plpgsql AS
        $$ BEGIN RAISE EXCEPTION 'audit_events is append-only'; END $$
    """)
    op.execute("""
        CREATE TRIGGER audit_append_only BEFORE UPDATE OR DELETE ON audit_events
        FOR EACH ROW EXECUTE FUNCTION block_audit_change()
    """)


def downgrade() -> None:
    op.drop_index("ix_intake_submissions_patient_id", "intake_submissions")
    op.drop_column("intake_submissions", "patient_id")
    op.drop_table("audit_events")
    op.execute("DROP FUNCTION block_audit_change()")
    op.drop_table("consent_records")
    op.drop_table("users")
