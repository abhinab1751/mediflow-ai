"""The only place in MediFlow that talks to the LLM provider."""

import logging
import threading
import time
from datetime import date, datetime, timezone

import openai

from backend.app.core.config import Settings

logger = logging.getLogger(__name__)
MAX_WAIT = 10  # seconds for a free place. A waiting request holds up a part of the server.


class GatewayError(Exception):
    """An error that is safe to show to API clients."""

    def __init__(self, category: str, message: str, status_code: int = 502):
        super().__init__(message)
        self.category = category
        self.message = message
        self.status_code = status_code


class LLMGateway:
    def __init__(self, settings: Settings, client=None, max_concurrency: int = 4,
                 request_options: dict | None = None):
        key = settings.openrouter_api_key.get_secret_value()
        if not key or not settings.openrouter_model:
            raise GatewayError("config", "The AI service is not configured.", 503)
        self.model = settings.openrouter_model
        self.budget = settings.llm_daily_request_budget
        self.timeout = settings.llm_timeout_seconds
        self.request_options = request_options or {}  # extra settings sent with every request
        self.client = client or openai.OpenAI(
            api_key=key,
            base_url=settings.openrouter_base_url,
            timeout=settings.llm_timeout_seconds,
            max_retries=settings.llm_max_retries,  # SDK retries with backoff
        )
        # The SDK repeats failed requests, but not a reply that arrives with no text in it.
        self.tries = 2 if settings.llm_max_retries else 1
        self._slots = threading.BoundedSemaphore(max_concurrency)
        self._lock = threading.Lock()
        self._day: date | None = None
        self._used = 0

    def _spend_budget(self) -> None:
        # In memory and per process: resets on restart.
        with self._lock:
            today = datetime.now(timezone.utc).date()
            if today != self._day:
                self._day, self._used = today, 0
            if self._used >= self.budget:
                raise GatewayError("budget", "Daily AI request limit reached.", 429)
            self._used += 1

    def complete(self, prompt: str | list[dict[str, str]]) -> str:
        """Send one prompt, or a list of chat messages. Never log the prompt or the reply."""
        messages = [{"role": "user", "content": prompt}] if isinstance(prompt, str) else prompt
        started = time.monotonic()
        for _ in range(self.tries):
            if text := self._ask(messages):
                return text
            if time.monotonic() - started > self.timeout:
                break  # a second try would keep the person waiting too long
        raise self._fail("empty", "The AI service returned no answer. Try again in a minute.", 502)

    def _ask(self, messages: list[dict[str, str]]) -> str | None:
        """One request. Returns None when the reply has no text."""
        if not self._slots.acquire(timeout=MAX_WAIT):
            raise self._fail("busy", "The AI service is busy. Try again in a minute.", 503)
        try:
            self._spend_budget()
            started = time.monotonic()
            response = self.client.chat.completions.create(
                model=self.model,
                messages=messages,
                **self.request_options,
            )
        except openai.APITimeoutError:
            raise self._fail("timeout", "The AI service timed out.", 504) from None
        except openai.APIConnectionError:
            raise self._fail("connection", "Cannot reach the AI service.", 503) from None
        except openai.RateLimitError:
            raise self._fail("rate_limit", "The AI service is busy. Try later.", 429) from None
        except openai.APIStatusError as exc:
            logger.warning("llm status=%s", exc.status_code)
            raise self._fail("provider", "The AI service returned an error.", 502) from None
        except openai.APIError:
            raise self._fail("provider", "The AI service returned an error.", 502) from None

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
            return None

        usage = getattr(response, "usage", None)
        logger.info(
            "llm status=ok model=%s latency=%.2fs tokens=%s",
            self.model,
            time.monotonic() - started,
            getattr(usage, "total_tokens", None),
        )
        return text

    def _fail(self, category: str, message: str, status_code: int) -> GatewayError:
        logger.warning("llm status=error category=%s model=%s", category, self.model)
        return GatewayError(category, message, status_code)
