"""One real call to each AI service in .env, with a harmless synthetic prompt. Uses free quota."""

import time

from backend.app.core.config import get_settings
from backend.app.services.llm_gateway import GatewayError, LLMGateway

for service in ("openrouter", "groq"):
    started = time.monotonic()
    try:
        gateway = LLMGateway(get_settings(), thinking=False, only=service)
        answer = gateway.complete("Reply with one short greeting.")
        print(f"{service}: {answer.strip()} ({gateway.model}, {time.monotonic() - started:.1f} seconds)")
    except GatewayError as exc:
        print(f"{service}: failed ({exc.category}): {exc.message}")
