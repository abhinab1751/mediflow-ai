"""Tests use an in-memory database, fake tokens, a fake workflow store and no real AI."""

import pytest
from langgraph.checkpoint.memory import InMemorySaver
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from backend.app.api.reports import optional_gateway
from backend.app.core import security
from backend.app.db.session import get_session_factory
from backend.app.main import app
from backend.app.models import Base
from backend.app.services import razorpay_service
from backend.app.services.assistant_service import get_assistant_gateway_provider
from backend.app.services.llm_gateway import GatewayError
from backend.app.services.safety_service import get_safety_gateway_provider
from backend.app.services.workflow_service import get_gateway_provider, get_saver_provider
from backend.tests.tokens import KEY


def no_ai():
    # Tests never call the real AI, even when your .env contains a real key.
    raise GatewayError("config", "The AI service is not configured.", 503)


@pytest.fixture(autouse=True)
def db(monkeypatch):
    monkeypatch.setattr(security, "signing_key", lambda token: KEY.public_key())
    monkeypatch.setattr(razorpay_service, "_keys", lambda: ("", ""))  # never your own test keys
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Base.metadata.create_all(engine)
    factory = sessionmaker(engine)
    saver = InMemorySaver()
    app.dependency_overrides[get_session_factory] = lambda: factory
    app.dependency_overrides[get_saver_provider] = lambda: (lambda: saver)
    app.dependency_overrides[get_gateway_provider] = lambda: no_ai
    app.dependency_overrides[get_safety_gateway_provider] = lambda: no_ai
    app.dependency_overrides[get_assistant_gateway_provider] = lambda: no_ai
    app.dependency_overrides[optional_gateway] = lambda: None
    yield factory
    app.dependency_overrides.clear()
    engine.dispose()