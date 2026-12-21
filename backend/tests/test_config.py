from backend.app.core.config import Settings


def test_api_key_is_masked():
    settings = Settings(_env_file=None, openrouter_api_key="fake-test-key")
    assert "fake-test-key" not in repr(settings)


def test_base_url_default(monkeypatch):
    monkeypatch.delenv("OPENROUTER_BASE_URL", raising=False)
    assert Settings(_env_file=None).openrouter_base_url.startswith("https://")
