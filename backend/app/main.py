from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from backend.app.api.health import router as health_router
from backend.app.api.intake import router as intake_router
from backend.app.services.llm_gateway import GatewayError

app = FastAPI(title="MediFlow AI", version="0.1.0")
app.include_router(health_router)
app.include_router(intake_router)


@app.exception_handler(GatewayError)
def gateway_error_handler(request: Request, exc: GatewayError) -> JSONResponse:
    return JSONResponse(
        status_code=exc.status_code,
        content={"error": exc.category, "message": exc.message},
    )
