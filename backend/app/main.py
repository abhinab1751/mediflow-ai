from fastapi import FastAPI

from backend.app.api.health import router as health_router

app = FastAPI(title="MediFlow AI", version="0.1.0")
app.include_router(health_router)