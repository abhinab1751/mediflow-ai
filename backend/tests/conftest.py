"""Tests use an in-memory database and fake tokens: no PostgreSQL or Keycloak."""

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from backend.app.core import security
from backend.app.db.session import get_session_factory
from backend.app.main import app
from backend.app.models import Base
from backend.tests.tokens import KEY


@pytest.fixture(autouse=True)
def db(monkeypatch):
    monkeypatch.setattr(security, "signing_key", lambda token: KEY.public_key())
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Base.metadata.create_all(engine)
    factory = sessionmaker(engine)
    app.dependency_overrides[get_session_factory] = lambda: factory
    yield factory
    app.dependency_overrides.clear()
    engine.dispose()
