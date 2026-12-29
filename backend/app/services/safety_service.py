"""Runs the AI second safety check while the patient waits, with a strict time limit."""

import logging
import time
import uuid
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from concurrent.futures import TimeoutError as FutureTimeout
from functools import lru_cache

from sqlalchemy.orm import Session, sessionmaker

from agents.safety.ai_check import (
    NOT_RUN_MESSAGE, PROMPT_VERSION, UnusableAnswer, build_prompt, merge, parse_answer)
from backend.app.core.config import Settings, get_settings
from backend.app.models import IntakeRecord
from backend.app.services import limits
from backend.app.services.accounts import audit
from backend.app.services.handover_service import open_handover
from backend.app.services.llm_gateway import GatewayError, LLMGateway, answered_by

logger = logging.getLogger(__name__)
WORKERS = 8
MAX_ATTEMPTS = 2
# Many models "think" at length before they answer, which is too slow while a patient waits.
# The first service gets 60% of the time, so that the backup can still answer before the limit.
FAST_ANSWER = {"request_options": {"max_tokens": 500}, "thinking": False, "first_share": 0.6}
_pool = ThreadPoolExecutor(max_workers=WORKERS, thread_name_prefix="ai-safety")


@lru_cache
def _safety_gateway() -> LLMGateway:
    # Its own connection and daily limit, so slow drafts can never hold up a safety check.
    settings = get_settings()
    return make_safety_gateway(settings, only=None if settings.safety_ai_allow_groq else "openrouter")


def make_safety_gateway(settings: Settings, only: str | None = None) -> LLMGateway:
    """only: the one service to use. The safety lab scores each service by itself."""
    return LLMGateway(settings.model_copy(update={
        "openrouter_model": settings.safety_ai_model or settings.openrouter_model,
        "llm_timeout_seconds": settings.safety_ai_timeout_seconds,
        "llm_max_retries": 0,
    }), max_concurrency=WORKERS, only=only, **FAST_ANSWER)


def get_safety_gateway_provider() -> Callable:
    return _safety_gateway  # looked up late, so a missing AI key can never block a request


def ask_ai(gateway_provider: Callable, concern: str, timeout: float,
           pregnancy_status: str | None = None, attempts: int = MAX_ATTEMPTS,
           on_raw_answer: Callable[[str], None] | None = None) -> dict:
    """Never raises. The status is alert, clear or unavailable.

    "unavailable" is recorded and shown to clinicians. It is never treated as "clear".
    An answer that cannot be used is asked for once more, inside the same time limit.
    on_raw_answer is only for testing with made-up messages: answers can quote the patient.
    """
    outcome = {"status": "unavailable", "reason": None, "signs": [], "attempts": 0,
               "model_id": None, "prompt_version": PROMPT_VERSION}
    deadline = time.monotonic() + timeout
    try:
        gateway = gateway_provider()
        outcome["model_id"] = gateway.model
        prompt = build_prompt(concern, pregnancy_status)
        while True:
            outcome["attempts"] += 1
            try:
                raw = _ask_once(gateway, prompt, deadline - time.monotonic())
                outcome["model_id"] = answered_by(gateway, raw)
                if on_raw_answer:
                    on_raw_answer(raw)
                signs = parse_answer(raw, concern)
                return {**outcome, "reason": None, "signs": signs,
                        "status": "alert" if signs else "clear"}
            except UnusableAnswer as exc:
                outcome["reason"] = f"unusable_answer:{exc}"
            except GatewayError as exc:
                outcome["reason"] = exc.category
                if exc.category != "empty":
                    return outcome
            except FutureTimeout:
                # Say what went wrong first, when a second try ran out of time.
                return {**outcome, "reason": outcome["reason"] or "timeout"}
            if outcome["attempts"] >= attempts or time.monotonic() >= deadline:
                return outcome
    except GatewayError as exc:
        return {**outcome, "reason": exc.category}
    except Exception as exc:
        # Log the error type only: the details can contain patient text.
        logger.error("ai safety check failed: %s", type(exc).__name__)
        return {**outcome, "reason": "error"}


def ask_ai_for(factory: sessionmaker[Session], patient_id: uuid.UUID | None,
               gateway_provider: Callable, concern: str, timeout: float,
               pregnancy_status: str | None = None) -> dict:
    """The check for one patient. After too many in one day it is "unavailable", never "clear"."""
    if patient_id and not limits.may_use_ai(factory, patient_id, "safety_ai"):
        return {"status": "unavailable", "reason": "person_limit", "signs": [], "attempts": 0,
                "model_id": None, "prompt_version": PROMPT_VERSION}
    return ask_ai(gateway_provider, concern, timeout, pregnancy_status)


def _ask_once(gateway: LLMGateway, prompt: str, seconds_left: float) -> str:
    future = _pool.submit(gateway.complete, prompt)
    try:
        return future.result(timeout=max(seconds_left, 0))
    except FutureTimeout:
        future.cancel()
        raise


def second_check(factory: sessionmaker[Session], gateway_provider: Callable, timeout: float,
                 intake_id: uuid.UUID, concern: str, rules: dict,
                 pregnancy_status: str | None = None,
                 patient_id: uuid.UUID | None = None) -> tuple[dict, bool]:
    """Returns the joined result, and whether it was saved."""
    outcome = ask_ai_for(factory, patient_id, gateway_provider, concern, timeout,
                         pregnancy_status)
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
            if result["escalate"]:
                open_handover(session, intake_id)
            audit(session, None, "safety.ai_check", intake_id, outcome["status"])
        saved = True
    except Exception as exc:
        # The patient must still see the alert, even when it could not be saved.
        logger.error("ai safety result not saved: %s", type(exc).__name__)
        saved = False
    return result, saved
