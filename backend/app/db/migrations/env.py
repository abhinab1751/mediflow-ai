from alembic import context
from sqlalchemy import create_engine

from backend.app.db.session import database_url
from backend.app.models.intake import Base

with create_engine(database_url()).connect() as connection:
    context.configure(connection=connection, target_metadata=Base.metadata)
    with context.begin_transaction():
        context.run_migrations()
