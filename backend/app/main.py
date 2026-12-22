from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from backend.app.api.health import router as health_router
from backend.app.api.intake import router as intake_router
from backend.app.api.auth import router as auth_router
from backend.app.api.drafts import router as drafts_router
from backend.app.api.review import router as review_router
from backend.app.api.workflow import router as workflow_router
from backend.app.api.knowledge import router as knowledge_router
from backend.app.services.llm_gateway import GatewayError

app = FastAPI(
    title="MediFlow AI",
    version="0.1.0",
    swagger_ui_init_oauth={
        "clientId": "mediflow-web",
        "usePkceWithAuthorizationCodeGrant": True,
    },
)
app.include_router(health_router)
app.include_router(knowledge_router)
app.include_router(workflow_router)
app.include_router(review_router)
app.include_router(drafts_router)
app.include_router(auth_router)
app.include_router(intake_router)


@app.exception_handler(GatewayError)
def gateway_error_handler(request: Request, exc: GatewayError) -> JSONResponse:
    return JSONResponse(
        status_code=exc.status_code,
        content={"error": exc.category, "message": exc.message},
    )
