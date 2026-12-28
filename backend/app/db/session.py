from functools import lru_cache

from sqlalchemy import URL, create_engine
from sqlalchemy.orm import Session, sessionmaker

from backend.app.core.config import get_settings


def database_url() -> URL:
    settings = get_settings()
    return URL.create(
        "postgresql+psycopg",
        username=settings.postgres_user,
        password=settings.postgres_password.get_secret_value(),
        host=settings.postgres_host,
        port=settings.postgres_port,
        database=settings.postgres_db,
        query={"sslmode": settings.postgres_sslmode} if settings.postgres_sslmode else {},
    )


@lru_cache
def get_session_factory() -> sessionmaker[Session]:
    engine = create_engine(
        database_url(), pool_pre_ping=True, connect_args={"connect_timeout": 3}
    )
    return sessionmaker(engine)
