from alembic import context
from sqlalchemy import create_engine

from backend.app.db.session import database_url
from backend.app.models import Base

with create_engine(database_url()).connect() as connection:
    context.configure(
        connection=connection,
        target_metadata=Base.metadata,
        # LangGraph creates its own checkpoint tables. Alembic should leave them alone.
        include_object=lambda obj, name, kind, reflected, other: not (
            kind == "table" and name.startswith("checkpoint")
        ),
    )
    with context.begin_transaction():
        context.run_migrations()
