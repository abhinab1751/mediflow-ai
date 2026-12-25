from types import SimpleNamespace
from unittest.mock import MagicMock

import httpx
import openai
import pytest

from backend.app.core.config import Settings
from backend.app.services.llm_gateway import GatewayError, LLMGateway

REQUEST = httpx.Request("POST", "https://example.test")


def make_gateway(client, budget=5):
    settings = Settings(
        _env_file=None,
        openrouter_api_key="fake",
        openrouter_model="fake/model",
        llm_daily_request_budget=budget,
    )
    return LLMGateway(settings, client=client)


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
    LLMGateway(settings, client=client, request_options={"max_tokens": 5}).complete("hi")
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


def test_empty_answer_is_an_error():
    client = MagicMock()
    client.chat.completions.create.return_value = reply("  ")
    with pytest.raises(GatewayError):
        make_gateway(client).complete("synthetic prompt")


def test_budget_blocks_extra_calls():
    client = MagicMock()
    client.chat.completions.create.return_value = reply("ok")
    gateway = make_gateway(client, budget=1)
    gateway.complete("one")
    with pytest.raises(GatewayError):
        gateway.complete("two")
    assert client.chat.completions.create.call_count == 1
