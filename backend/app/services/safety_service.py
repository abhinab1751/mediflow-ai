"""Runs the AI second safety check while the patient waits, with a strict time limit."""

import logging
import uuid
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from concurrent.futures import TimeoutError as FutureTimeout
from functools import lru_cache

from sqlalchemy.orm import Session, sessionmaker

from agents.safety.ai_check import (
    NOT_RUN_MESSAGE, PROMPT_VERSION, build_prompt, merge, parse_answer)
from backend.app.core.config import get_settings
from backend.app.models import IntakeRecord
from backend.app.services.accounts import audit
from backend.app.services.llm_gateway import GatewayError, LLMGateway

logger = logging.getLogger(__name__)
WORKERS = 8
# Many models "think" at length before they answer, which is too slow while a patient waits.
FAST_ANSWER = {"max_tokens": 500, "extra_body": {"reasoning": {"enabled": False}}}
_pool = ThreadPoolExecutor(max_workers=WORKERS, thread_name_prefix="ai-safety")


@lru_cache
def _safety_gateway() -> LLMGateway:
    # Its own connection and daily limit, so slow drafts can never hold up a safety check.
    settings = get_settings()
    return LLMGateway(settings.model_copy(update={
        "openrouter_model": settings.safety_ai_model or settings.openrouter_model,
        "llm_timeout_seconds": settings.safety_ai_timeout_seconds,
        "llm_max_retries": 0,
    }), max_concurrency=WORKERS, request_options=FAST_ANSWER)


def get_safety_gateway_provider() -> Callable:
    return _safety_gateway  # looked up late, so a missing AI key can never block a request


def ask_ai(gateway_provider: Callable, concern: str, timeout: float,
           pregnancy_status: str | None = None) -> dict:
    """Never raises. The status is alert, clear or unavailable.

    "unavailable" is recorded and shown to clinicians. It is never treated as "clear".
    """
    outcome = {"status": "unavailable", "reason": None, "signs": [],
               "model_id": None, "prompt_version": PROMPT_VERSION}
    try:
        gateway = gateway_provider()
        outcome["model_id"] = gateway.model
        future = _pool.submit(gateway.complete, build_prompt(concern, pregnancy_status))
        try:
            raw = future.result(timeout=timeout)
        except FutureTimeout:
            future.cancel()
            return {**outcome, "reason": "timeout"}
        signs = parse_answer(raw, concern)
    except GatewayError as exc:
        return {**outcome, "reason": exc.category}
    except ValueError:
        return {**outcome, "reason": "unusable_answer"}
    except Exception as exc:
        # Log the error type only: the details can contain patient text.
        logger.error("ai safety check failed: %s", type(exc).__name__)
        return {**outcome, "reason": "error"}
    return {**outcome, "status": "alert" if signs else "clear", "signs": signs}


def second_check(factory: sessionmaker[Session], gateway_provider: Callable, timeout: float,
                 intake_id: uuid.UUID, concern: str, rules: dict,
                 pregnancy_status: str | None = None) -> tuple[dict, bool]:
    """Returns the joined result, and whether it was saved."""
    outcome = ask_ai(gateway_provider, concern, timeout, pregnancy_status)
    result = {**merge(rules, outcome["signs"]), "ai_check": outcome["status"]}
    if outcome["status"] == "unavailable":
        logger.warning("ai safety check did not run: %s", outcome["reason"])
        if not result["escalate"]:
            result["message"] = NOT_RUN_MESSAGE  # never tell the patient it was clear
    try:
        with factory.begin() as session:
            record = session.get(IntakeRecord, intake_id)
            record.flags, record.escalated = result["flags"], result["escalate"]
            record.ai_safety = outcome
            audit(session, None, "safety.ai_check", intake_id, outcome["status"])
        saved = True
    except Exception as exc:
        # The patient must still see the alert, even when it could not be saved.
        logger.error("ai safety result not saved: %s", type(exc).__name__)
        saved = False
    return result, saved
