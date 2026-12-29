from types import SimpleNamespace
from unittest.mock import MagicMock

import httpx
import openai
import pytest

from backend.app.api import drafts
from backend.app.core.config import Settings
from backend.app.services.llm_gateway import GatewayError, LLMGateway

REQUEST = httpx.Request("POST", "https://example.test")


def make_gateway(client, budget=5, retries=2):
    settings = Settings(
        _env_file=None,
        openrouter_api_key="fake",
        openrouter_model="fake/model",
        llm_daily_request_budget=budget,
        llm_max_retries=retries,
    )
    return LLMGateway(settings, clients={"openrouter": client})


def reply(text):
    message = SimpleNamespace(content=text)
    return SimpleNamespace(choices=[SimpleNamespace(message=message)], usage=None)


def test_success():
    client = MagicMock()
    client.chat.completions.create.return_value = reply("hello")
    assert make_gateway(client).complete("synthetic prompt") == "hello"


def test_request_options_are_sent_with_every_request():
    client = MagicMock()
    client.chat.completions.create.return_value = reply("hello")
    settings = Settings(_env_file=None, openrouter_api_key="fake", openrouter_model="fake/model")
    LLMGateway(settings, clients={"openrouter": client}, request_options={"max_tokens": 5}).complete("hi")
    assert client.chat.completions.create.call_args.kwargs["max_tokens"] == 5


@pytest.mark.parametrize(
    "error, category",
    [
        (openai.APITimeoutError(request=REQUEST), "timeout"),
        (openai.APIConnectionError(request=REQUEST), "connection"),
        (
            openai.RateLimitError(
                "x", response=httpx.Response(429, request=REQUEST), body=None
            ),
            "rate_limit",
        ),
    ],
)
def test_provider_errors(error, category):
    client = MagicMock()
    client.chat.completions.create.side_effect = error
    with pytest.raises(GatewayError) as caught:
        make_gateway(client).complete("synthetic prompt")
    assert caught.value.category == category


def test_an_empty_answer_is_asked_for_once_more():
    client = MagicMock()
    client.chat.completions.create.side_effect = [reply(None), reply("hello")]
    assert make_gateway(client).complete("synthetic prompt") == "hello"


@pytest.mark.parametrize("retries, budget, calls, category", [
    (2, 5, 2, "empty"),
    (0, 5, 1, "empty"),  # the safety check has a strict time limit and its own second try
    (2, 1, 1, "budget"),  # the second try counts against the daily limit
])
def test_empty_answers_end_in_a_clear_error(retries, budget, calls, category):
    client = MagicMock()
    client.chat.completions.create.return_value = reply("  ")
    with pytest.raises(GatewayError) as caught:
        make_gateway(client, budget, retries).complete("synthetic prompt")
    assert caught.value.category == category
    assert client.chat.completions.create.call_count == calls


def test_an_empty_answer_logs_the_model_but_never_the_text(caplog):
    client = MagicMock()
    client.chat.completions.create.return_value = SimpleNamespace(
        choices=[SimpleNamespace(message=SimpleNamespace(content="", reasoning="private words"),
                                 finish_reason="length")],
        model="some/model:free", usage=None)
    with pytest.raises(GatewayError):
        make_gateway(client).complete("private prompt")
    assert "answered_by=some/model:free finish_reason=length" in caplog.text
    assert "private" not in caplog.text


def test_a_reply_without_choices_logs_the_error_code(caplog):
    client = MagicMock()
    client.chat.completions.create.return_value = SimpleNamespace(
        choices=None, error={"code": 502, "message": "private words"})
    with pytest.raises(GatewayError):
        make_gateway(client).complete("synthetic prompt")
    assert "error_code=502" in caplog.text and "private" not in caplog.text


def test_drafts_and_summaries_ask_for_no_thinking(monkeypatch):
    monkeypatch.setattr(drafts, "get_settings", lambda: Settings(
        _env_file=None, openrouter_api_key="fake", openrouter_model="fake/model"))
    options = drafts._gateway.__wrapped__().services[0].options
    assert options == {"extra_body": {"reasoning": {"enabled": False}}}


def test_budget_blocks_extra_calls():
    client = MagicMock()
    client.chat.completions.create.return_value = reply("ok")
    gateway = make_gateway(client, budget=1)
    gateway.complete("one")
    with pytest.raises(GatewayError):
        gateway.complete("two")
    assert client.chat.completions.create.call_count == 1
