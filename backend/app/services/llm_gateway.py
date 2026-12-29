"""The only place in MediFlow that talks to the AI services.

With two services in .env (OpenRouter and Groq), the second one answers when the first one is at its
limit, is down or gives an empty answer. With one, that one is asked again, as before.
"""

import logging
import threading
import time
from dataclasses import dataclass, field
from datetime import date, datetime, timezone

import openai

from backend.app.core.config import Settings

logger = logging.getLogger(__name__)
REST = 60  # seconds a service goes to the back of the line after a limit, a timeout or no connection
LONGEST_REST = 600  # also when the service itself asks for more
MAX_WAIT = 10  # seconds for a free place. A waiting request holds up a part of the server.


class GatewayError(Exception):
    """An error that is safe to show to API clients."""

    def __init__(self, category: str, message: str, status_code: int = 502):
        super().__init__(message)
        self.category = category
        self.message = message
        self.status_code = status_code


class Answer(str):
    """The text of an answer, which also knows the model that wrote it."""

    model: str

    def __new__(cls, text: str, model: str):
        answer = super().__new__(cls, text)
        answer.model = model
        return answer


def answered_by(gateway, answer: str) -> str | None:
    """The model that wrote this answer. gateway.model only says which one is asked first."""
    return getattr(answer, "model", None) or getattr(gateway, "model", None)


@dataclass
class Service:
    """One AI service, with its own daily limit."""

    name: str
    model: str
    client: openai.OpenAI
    options: dict = field(default_factory=dict)  # extra settings sent with every request
    day: date | None = None
    used: int = 0
    rests_until: float = 0


def _no_thinking(name: str, model: str) -> dict:
    """Each service has its own way to say that the model should not "think" first."""
    if name == "openrouter":
        return {"extra_body": {"reasoning": {"enabled": False}}}
    if model.startswith("qwen/"):
        return {"reasoning_effort": "none"}
    if model.startswith("openai/gpt-oss"):
        return {"reasoning_effort": "low"}  # these models cannot stop thinking
    return {}  # Groq refuses a request with a setting that the model does not know


class LLMGateway:
    def __init__(self, settings: Settings, clients: dict | None = None, max_concurrency: int = 4,
                 request_options: dict | None = None, thinking: bool = True,
                 first_share: float = 1, only: str | None = None):
        """first_share: the part of the time limit for the first service, when there is a backup.
        only: use just this service. clients: fake ones for the tests, by the name of the service."""
        known = {
            "openrouter": (settings.openrouter_api_key.get_secret_value(),
                           settings.openrouter_base_url, settings.openrouter_model),
            "groq": (settings.groq_api_key.get_secret_value(),
                     settings.groq_base_url, settings.groq_model),
        }
        names = [name for name in sorted(known, key=lambda name: name != settings.ai_first)
                 if known[name][0] and known[name][2] and only in (None, name)]
        if not names:
            raise GatewayError("config", "The AI service is not configured.", 503)
        backup = len(names) > 1
        self.budget = settings.llm_daily_request_budget
        self.timeout = settings.llm_timeout_seconds
        self.services = []
        for name in names:
            key, base_url, model = known[name]
            first = backup and name == names[0]
            client = (clients or {}).get(name) or openai.OpenAI(
                api_key=key,
                base_url=base_url,
                timeout=self.timeout * (first_share if first else 1),
                # The SDK retries with backoff. With a backup, asking the other service is faster.
                max_retries=0 if backup else settings.llm_max_retries,
            )
            options = {**(request_options or {}), **({} if thinking else _no_thinking(name, model))}
            self.services.append(Service(name, model, client, options))
        self.model = self.services[0].model
        # The SDK repeats failed requests, but not a reply that arrives with no text in it.
        # With a backup, the other service gets the second try.
        self.tries = 2 if settings.llm_max_retries and not backup else 1
        self._slots = threading.BoundedSemaphore(max_concurrency)
        self._lock = threading.Lock()

    def _spend_budget(self, service: Service) -> None:
        # In memory and per process: resets on restart.
        with self._lock:
            today = datetime.now(timezone.utc).date()
            if today != service.day:
                service.day, service.used = today, 0
            if service.used >= self.budget:
                raise self._fail(service, "budget", "Daily AI request limit reached.", 429)
            service.used += 1

    def _in_order(self) -> list[Service]:
        """The first service first, but one that just failed goes to the back of the line."""
        now = time.monotonic()
        return sorted(self.services, key=lambda service: service.rests_until > now)

    def complete(self, prompt: str | list[dict[str, str]]) -> str:
        """Send one prompt, or a list of chat messages. Never log the prompt or the reply."""
        messages = [{"role": "user", "content": prompt}] if isinstance(prompt, str) else prompt
        started = time.monotonic()
        for _ in range(self.tries):
            for service in self._in_order():
                try:
                    return self._ask(service, messages)
                except GatewayError as exc:
                    if exc.category == "busy":  # our own server is full, not the AI service
                        raise
                    error = exc
            # Only an empty answer is worth a second try, and not when the person waited long.
            if error.category != "empty" or time.monotonic() - started > self.timeout:
                break
        raise error

    def _ask(self, service: Service, messages: list[dict[str, str]]) -> Answer:
        """One request to one service."""
        if not self._slots.acquire(timeout=MAX_WAIT):
            raise self._fail(service, "busy", "The AI service is busy. Try again in a minute.", 503)
        try:
            self._spend_budget(service)
            started = time.monotonic()
            response = service.client.chat.completions.create(
                model=service.model,
                messages=messages,
                **service.options,
            )
        except openai.APITimeoutError:
            service.rests_until = time.monotonic() + REST
            raise self._fail(service, "timeout", "The AI service timed out.", 504) from None
        except openai.APIConnectionError:
            service.rests_until = time.monotonic() + REST
            raise self._fail(service, "connection", "Cannot reach the AI service.", 503) from None
        except openai.RateLimitError as exc:
            service.rests_until = time.monotonic() + _rest_after(exc)
            raise self._fail(service, "rate_limit", "The AI service is busy. Try later.", 429) from None
        except openai.APIStatusError as exc:
            logger.warning("llm status=%s service=%s", exc.status_code, service.name)
            raise self._fail(service, "provider", "The AI service returned an error.", 502) from None
        except openai.APIError:
            raise self._fail(service, "provider", "The AI service returned an error.", 502) from None
        finally:
            self._slots.release()

        choices = getattr(response, "choices", None)
        text = choices[0].message.content if choices else None
        if not text or not text.strip():
            # openrouter/free picks a model by itself, so log which one really answered.
            error = getattr(response, "error", None)
            logger.warning(
                "llm status=empty answered_by=%s finish_reason=%s error_code=%s",
                getattr(response, "model", None),
                getattr(choices[0], "finish_reason", None) if choices else None,
                error.get("code") if isinstance(error, dict) else None,
            )
            raise self._fail(
                service, "empty", "The AI service returned no answer. Try again in a minute.", 502)

        usage = getattr(response, "usage", None)
        logger.info(
            "llm status=ok service=%s model=%s latency=%.2fs tokens=%s",
            service.name,
            service.model,
            time.monotonic() - started,
            getattr(usage, "total_tokens", None),
        )
        return Answer(text, service.model)

    def _fail(self, service: Service, category: str, message: str, status_code: int) -> GatewayError:
        logger.warning("llm status=error category=%s service=%s model=%s",
                       category, service.name, service.model)
        return GatewayError(category, message, status_code)


def _rest_after(error: openai.RateLimitError) -> float:
    """How long the service asks us to wait, in seconds."""
    try:
        seconds = float(error.response.headers.get("retry-after", REST))
    except ValueError:  # it can also be a date
        seconds = REST
    return min(max(seconds, 1), LONGEST_REST)
