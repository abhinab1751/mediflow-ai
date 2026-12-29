"""Application settings, loaded from environment variables or .env."""

from functools import lru_cache
from typing import Literal

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # Anything except "development" means: online, for everybody. See online_problems below.
    app_env: str = "development"
    oidc_issuer: str = "http://127.0.0.1:8080/realms/mediflow"
    oidc_audience: str = "mediflow-api"
    clinic_timezone: str = "Asia/Kolkata"  # decides when a new day of tokens starts
    # The address of the website. Online, only pages from this address may use the API.
    web_app_url: str = "http://127.0.0.1:5173"
    # The website uses this to make someone a doctor. scripts/setup_login.py writes it to .env.
    keycloak_server_secret: SecretStr = SecretStr("")
    # Only the scripts use the admin password, the Google secret and the email settings.
    keycloak_admin_password: SecretStr = SecretStr("")
    google_client_id: str = ""  # empty means: no Google login
    google_client_secret: SecretStr = SecretStr("")
    smtp_host: str = "mail"  # the test inbox in docker-compose.yml
    smtp_port: int = 1025
    smtp_user: str = ""
    smtp_password: SecretStr = SecretStr("")
    smtp_from: str = "clinic@mediflow.test"
    # Video visits. Two browsers on one computer need none of these. Online, stun shows a browser its own
    # public address, and turn passes the encrypted call on when a network blocks the direct way.
    video_stun_url: str = ""
    video_turn_url: str = ""
    video_turn_secret: SecretStr = SecretStr("")
    # Online payment. Only test keys work (rzp_test_...). Empty means: patients pay at the clinic.
    razorpay_key_id: str = ""
    razorpay_key_secret: SecretStr = SecretStr("")
    postgres_password: SecretStr = SecretStr("")
    postgres_host: str = "127.0.0.1"
    postgres_port: int = 5433
    postgres_user: str = "mediflow"
    postgres_db: str = "mediflow"
    postgres_sslmode: str = ""  # such as require, when the database is on another computer
    openrouter_api_key: SecretStr = SecretStr("")
    openrouter_base_url: str = "https://openrouter.ai/api/v1"
    openrouter_model: str = ""
    # The second AI service. It is off without a key. When one service fails, the other one answers.
    groq_api_key: SecretStr = SecretStr("")
    groq_base_url: str = "https://api.groq.com/openai/v1"
    groq_model: str = "qwen/qwen3.8-27b"
    ai_first: Literal["openrouter", "groq"] = "openrouter"  # the service that is asked first
    llm_timeout_seconds: float = Field(default=30, gt=0)
    llm_max_retries: int = Field(default=2, ge=0, le=5)
    llm_daily_request_budget: int = Field(default=40, ge=0)  # for each service
    safety_ai_model: str = ""  # empty means: use openrouter_model
    # Turn this on only after `python -m safety_lab --ai --service groq` scored well enough.
    safety_ai_allow_groq: bool = False
    safety_ai_timeout_seconds: float = Field(default=8, gt=0, le=20)
    # The assistant for patients uses the same models, but its own part of the daily requests.
    assistant_ai_timeout_seconds: float = Field(default=12, gt=0, le=30)
    assistant_daily_request_budget: int = Field(default=20, ge=0)

    @property
    def online(self) -> bool:
        return self.app_env.strip().lower() != "development"


def online_problems(settings: Settings) -> list[str]:
    """What must be changed in the settings before anybody else can open the website."""
    if not settings.online:
        return []
    problems = [f"{name} must start with https://" for name, url in (
        ("WEB_APP_URL", settings.web_app_url), ("OIDC_ISSUER", settings.oidc_issuer))
        if not url.startswith("https://")]
    if len(settings.postgres_password.get_secret_value()) < 12:
        problems.append("POSTGRES_PASSWORD must have at least 12 characters")
    return problems


@lru_cache
def get_settings() -> Settings:
    return Settings()