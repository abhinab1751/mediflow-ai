"""Two AI services: when one fails, the other one answers. No real AI is used."""

import json
from types import SimpleNamespace
from unittest.mock import MagicMock

import httpx
import openai
import pytest

from backend.app.api import drafts
from backend.app.core.config import Settings
from backend.app.services import assistant_service, llm_gateway, safety_service
from backend.app.services.llm_gateway import GatewayError, LLMGateway, answered_by
from backend.app.services.safety_service import ask_ai, make_safety_gateway
from backend.tests.test_llm_gateway import REQUEST, reply
from safety_lab import __main__ as lab


def failed(status, headers=None):
    response = httpx.Response(status, request=REQUEST, headers=headers)
    kind = openai.RateLimitError if status == 429 else openai.APIStatusError
    return kind("private words", response=response, body=None)


def both_keys(**changes):
    return Settings(_env_file=None, **{
        "openrouter_api_key": "a", "openrouter_model": "main/model", "groq_api_key": "b",
        "groq_model": "qwen/backup", **changes})


def fake(*answers):
    client = MagicMock()
    client.chat.completions.create.side_effect = list(answers)
    return client


def calls(client):
    return client.chat.completions.create.call_count


def pair(first, second, **changes):
    return LLMGateway(both_keys(**changes), clients={"openrouter": first, "groq": second})


@pytest.mark.parametrize("problem", [
    failed(429), failed(500), failed(401), openai.APITimeoutError(request=REQUEST),
    openai.APIConnectionError(request=REQUEST), reply(None), reply("  "),
])
def test_the_backup_answers_at_once_and_is_named(problem):
    first, second = fake(problem), fake(reply("hello"))
    gateway = pair(first, second)
    answer = gateway.complete("hi")
    assert answer == "hello" and answered_by(gateway, answer) == "qwen/backup"
    assert calls(first) == calls(second) == 1


def test_the_backup_is_left_alone_while_the_first_one_works():
    second = fake()
    gateway = pair(fake(reply("hello")), second)
    assert answered_by(gateway, gateway.complete("hi")) == "main/model"
    assert calls(second) == 0


def test_the_order_can_be_turned_around():
    first, second = fake(reply("from openrouter")), fake(failed(429))
    gateway = pair(first, second, ai_first="groq")
    assert gateway.model == "qwen/backup"
    assert gateway.complete("hi") == "from openrouter"


def test_a_service_at_its_limit_rests_and_then_comes_back(monkeypatch):
    now = [1000.0]
    monkeypatch.setattr(llm_gateway, "time", SimpleNamespace(monotonic=lambda: now[0]))
    first = fake(failed(429, {"retry-after": "90"}), reply("back"))
    second = fake(reply("one"), reply("two"))
    gateway = pair(first, second)
    assert gateway.complete("hi") == "one"
    now[0] += 89
    assert gateway.complete("hi") == "two" and calls(first) == 1
    now[0] += 2
    assert gateway.complete("hi") == "back"


def test_a_resting_service_is_still_asked_when_the_other_one_fails():
    first, second = fake(failed(429), reply("hello")), fake(reply("one"), failed(500))
    gateway = pair(first, second)
    gateway.complete("hi")
    assert gateway.complete("hi") == "hello"


@pytest.mark.parametrize("header, seconds", [
    ({}, 60), ({"retry-after": "7"}, 7), ({"retry-after": "99999"}, 600),
    ({"retry-after": "Wed, 21 Oct 2026 07:28:00 GMT"}, 60),
])
def test_how_long_a_service_rests(header, seconds):
    assert llm_gateway._rest_after(failed(429, header)) == seconds


def test_each_service_has_its_own_daily_limit():
    first, second = fake(reply("one")), fake(reply("two"))
    gateway = pair(first, second, llm_daily_request_budget=1)
    assert [gateway.complete("hi"), gateway.complete("hi")] == ["one", "two"]
    with pytest.raises(GatewayError) as caught:
        gateway.complete("hi")
    assert caught.value.category == "budget" and calls(first) == calls(second) == 1


def test_when_both_fail_the_error_is_clear_and_nothing_private_is_logged(caplog):
    with pytest.raises(GatewayError) as caught:
        pair(fake(failed(429)), fake(failed(500))).complete("private prompt")
    assert caught.value.category == "provider"
    assert "service=openrouter" in caplog.text and "service=groq" in caplog.text
    assert "private" not in caplog.text


def test_without_a_groq_key_nothing_changes():
    gateway = LLMGateway(both_keys(groq_api_key=""))
    assert [s.name for s in gateway.services] == ["openrouter"]
    assert gateway.services[0].client.max_retries == 2 and gateway.tries == 2


def test_groq_can_work_alone():
    assert LLMGateway(both_keys(openrouter_api_key="")).model == "qwen/backup"


@pytest.mark.parametrize("model, options", [
    ("qwen/qwen3.8-27b", {"reasoning_effort": "none"}),
    ("openai/gpt-oss-120b", {"reasoning_effort": "low"}),
    ("other/model", {}),
])
def test_groq_gets_its_own_setting_for_no_thinking(monkeypatch, model, options):
    monkeypatch.setattr(drafts, "get_settings", lambda: both_keys(groq_model=model))
    openrouter, groq = drafts._gateway.__wrapped__().services
    assert openrouter.options == {"extra_body": {"reasoning": {"enabled": False}}}
    assert groq.options == options


def test_groq_joins_the_safety_check_only_when_allowed(monkeypatch):
    settings = both_keys(ai_first="groq")
    monkeypatch.setattr(safety_service, "get_settings", lambda: settings)
    assert [s.name for s in safety_service._safety_gateway.__wrapped__().services] == ["openrouter"]
    settings.safety_ai_allow_groq = True
    assert [s.name for s in safety_service._safety_gateway.__wrapped__().services] == [
        "groq", "openrouter"]


def test_the_first_service_leaves_time_for_the_backup(monkeypatch):
    monkeypatch.setattr(assistant_service, "get_settings", lambda: both_keys())
    for gateway, limit in ((make_safety_gateway(both_keys()), 8),
                           (assistant_service._assistant_gateway.__wrapped__(), 12)):
        first, second = gateway.services
        assert first.client.timeout == pytest.approx(limit * 0.6)
        assert second.client.timeout == limit
        assert first.client.max_retries == second.client.max_retries == 0


def test_the_safety_result_names_the_model_that_answered():
    gateway = pair(fake(failed(429)), fake(reply('{"signs": []}')))
    outcome = ask_ai(lambda: gateway, "mild cough", timeout=5)
    assert (outcome["status"], outcome["model_id"]) == ("clear", "qwen/backup")


def test_the_lab_scores_one_service_by_itself(monkeypatch, tmp_path):
    monkeypatch.setattr("backend.app.core.config.get_settings", lambda: both_keys())
    assert [s.name for s in lab.one_service("groq")().services] == ["groq"]
    cases = [{"id": "a", "text": "bad", "expect": True}, {"id": "b", "text": "worse", "expect": True},
             {"id": "c", "text": "fine", "expect": False}]
    results = tmp_path / "ai_results.json"
    for service, statuses in (("openrouter", {"a": "alert", "b": "alert", "c": "clear"}),
                              ("groq", {"a": "alert", "b": "unavailable", "c": "alert"})):
        lab.results_for(service, results).write_text(json.dumps(
            {"model_id": service, "prompt_version": "v1", "statuses": statuses}))
    text = "\n".join(lab.compare(cases, results))
    assert "2/2 (100%)" in text and "1/2 (50%)" in text and 'Missed: "worse"' in text
    assert (tmp_path / "ai_results_groq.json").exists()
