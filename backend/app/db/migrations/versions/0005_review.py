"""clinician review"""

import sqlalchemy as sa
from alembic import op

revision = "0005"
down_revision = "0004"


def upgrade() -> None:
    op.add_column("draft_summaries", sa.Column("final_content", sa.JSON(none_as_null=True)))
    op.add_column("draft_summaries",
                  sa.Column("reviewed_by", sa.Uuid(), sa.ForeignKey("users.id")))
    op.add_column("draft_summaries",
                  sa.Column("reviewed_at", sa.DateTime(timezone=True)))
    op.create_table(
        "review_actions",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("draft_id", sa.Uuid(), sa.ForeignKey("draft_summaries.id"), nullable=False),
        sa.Column("draft_version", sa.Integer(), nullable=False),
        sa.Column("clinician_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("action", sa.String(20), nullable=False),
        sa.Column("comment", sa.Text()),
        sa.Column("edited_content", sa.JSON(none_as_null=True)),
        sa.Column("created_at", sa.DateTime(timezone=True),
                  server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_review_actions_draft_id", "review_actions", ["draft_id"])
    op.execute("""
        CREATE FUNCTION block_append_only_change() RETURNS trigger LANGUAGE plpgsql AS
        $$ BEGIN RAISE EXCEPTION 'this table is append-only'; END $$
    """)
    op.execute("""
        CREATE TRIGGER review_append_only BEFORE UPDATE OR DELETE ON review_actions
        FOR EACH ROW EXECUTE FUNCTION block_append_only_change()
    """)


def downgrade() -> None:
    op.drop_table("review_actions")
    op.execute("DROP FUNCTION block_append_only_change()")
    op.drop_column("draft_summaries", "reviewed_at")
    op.drop_column("draft_summaries", "reviewed_by")
    op.drop_column("draft_summaries", "final_content")
