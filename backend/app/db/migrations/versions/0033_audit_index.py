"""finds what one person did today quickly, for the daily limits"""

from alembic import op

revision = "0033"
down_revision = "0032"


def upgrade() -> None:
    op.create_index("ix_audit_events_actor_id_created_at", "audit_events",
                    ["actor_id", "created_at"])


def downgrade() -> None:
    op.drop_index("ix_audit_events_actor_id_created_at", "audit_events")
