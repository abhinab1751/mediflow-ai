import threading
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from backend.app.api.admin import router as admin_router
from backend.app.api.appointments import router as appointments_router
from backend.app.api.assistant import router as assistant_router
from backend.app.api.beds import router as beds_router
from backend.app.api.checkups import router as checkups_router
from backend.app.api.follow_ups import router as follow_ups_router
from backend.app.api.handover import router as handover_router
from backend.app.api.health import router as health_router
from backend.app.api.intake import router as intake_router
from backend.app.api.auth import router as auth_router
from backend.app.api.desk_visit import router as desk_visit_router
from backend.app.api.discharge import router as discharge_router
from backend.app.api.drafts import router as drafts_router
from backend.app.api.review import router as review_router
from backend.app.api.workflow import router as workflow_router
from backend.app.api.knowledge import router as knowledge_router
from backend.app.api.labs import router as labs_router
from backend.app.api.notes import router as notes_router
from backend.app.api.prescriptions import router as prescriptions_router
from backend.app.api.profile import router as profile_router
from backend.app.api.reception import router as reception_router
from backend.app.api.reminders import router as reminders_router
from backend.app.api.reports import router as reports_router
from backend.app.api.summary import router as summary_router
from backend.app.api.video import router as video_router
from backend.app.api.visits import router as visits_router
from backend.app.core.config import get_settings, online_problems
from backend.app.core.web_safety import BodyLimit, SafeHeaders, hide_search_words
from backend.app.services.llm_gateway import GatewayError
from backend.app.services.workflow_service import keep_recovering

settings = get_settings()
if problems := online_problems(settings):
    raise RuntimeError("MediFlow does not start online like this: " + "; ".join(problems))


@asynccontextmanager
async def lifespan(_app: FastAPI):
    hide_search_words()  # here, because uvicorn sets up its log first
    stop = threading.Event()
    threading.Thread(target=keep_recovering, args=(stop,), daemon=True).start()
    yield
    stop.set()


app = FastAPI(
    title="MediFlow AI",
    version="0.1.0",
    lifespan=lifespan,
    # The page that lists every address of the API is only for development.
    openapi_url=None if settings.online else "/openapi.json",
    swagger_ui_init_oauth={
        "clientId": "mediflow-web",
        "usePkceWithAuthorizationCodeGrant": True,
    },
)
# The last one added is the first to see a request.
app.add_middleware(BodyLimit)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.web_app_url.rstrip("/")] if settings.online else [
        "http://127.0.0.1:5173",
        "http://localhost:5173",
    ],
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Accept"],
)
app.add_middleware(SafeHeaders, online=settings.online)
app.include_router(health_router)
app.include_router(follow_ups_router)
app.include_router(knowledge_router)
app.include_router(workflow_router)
app.include_router(review_router)
app.include_router(drafts_router)
app.include_router(auth_router)
app.include_router(intake_router)
app.include_router(reports_router)
app.include_router(handover_router)
app.include_router(visits_router)
app.include_router(appointments_router)
app.include_router(video_router)
app.include_router(checkups_router)
app.include_router(assistant_router)
app.include_router(prescriptions_router)
app.include_router(labs_router)
app.include_router(notes_router)
app.include_router(profile_router)
app.include_router(summary_router)
app.include_router(reminders_router)
app.include_router(admin_router)
app.include_router(reception_router)
app.include_router(desk_visit_router)
app.include_router(beds_router)
app.include_router(discharge_router)


@app.exception_handler(GatewayError)
def gateway_error_handler(request: Request, exc: GatewayError) -> JSONResponse:
    return JSONResponse(
        status_code=exc.status_code,
        content={"error": exc.category, "message": exc.message},
    )
