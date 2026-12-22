"""users now come from Keycloak"""

import sqlalchemy as sa
from alembic import op

revision = "0003"
down_revision = "0002"


def upgrade() -> None:
    op.add_column("users", sa.Column("oidc_subject", sa.String(100)))
    op.create_index("ix_users_oidc_subject", "users", ["oidc_subject"], unique=True)
    op.drop_constraint("users_username_key", "users", type_="unique")
    op.alter_column("users", "username", type_=sa.String(100),
                    existing_type=sa.String(50), existing_nullable=False)
    op.drop_column("users", "password_hash")
    op.drop_column("users", "token_version")


def downgrade() -> None:
    op.add_column("users", sa.Column("token_version", sa.Integer(),
                                     nullable=False, server_default="0"))
    op.add_column("users", sa.Column("password_hash", sa.String(200),
                                     nullable=False, server_default=""))
    op.alter_column("users", "username", type_=sa.String(50),
                    existing_type=sa.String(100), existing_nullable=False)
    op.create_unique_constraint("users_username_key", "users", ["username"])
    op.drop_index("ix_users_oidc_subject", "users")
    op.drop_column("users", "oidc_subject")
