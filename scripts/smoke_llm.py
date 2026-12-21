"""One real call with a harmless synthetic prompt. Uses free quota."""

from backend.app.core.config import get_settings
from backend.app.services.llm_gateway import GatewayError, LLMGateway

try:
    print(LLMGateway(get_settings()).complete("Reply with one short greeting."))
except GatewayError as exc:
    print(f"Failed ({exc.category}): {exc.message}")
