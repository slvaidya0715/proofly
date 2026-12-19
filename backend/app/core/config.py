import json
import logging
from typing import Annotated

from pydantic import field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

logger = logging.getLogger("podflow.config")


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    APP_ENV: str = "development"  # "development" | "staging" | "production"
    SECRET_KEY: str = "dev-secret-change-in-prod"
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 480

    DATABASE_URL: str = "sqlite:///./podflow_dev.db"
    REDIS_URL: str = "redis://localhost:6379/0"

    STORAGE_BACKEND: str = "local"  # "s3" or "local"
    LOCAL_STORAGE_DIR: str = "./.local_storage"
    S3_ENDPOINT_URL: str | None = None
    S3_ACCESS_KEY_ID: str | None = None
    S3_SECRET_ACCESS_KEY: str | None = None
    S3_BUCKET_NAME: str = "podflow-private"
    S3_REGION: str = "auto"
    PRESIGNED_URL_TTL_SECONDS: int = 900

    MAX_UPLOAD_MB: int = 15
    POD_OVERDUE_GRACE_HOURS: int = 24
    OCR_AUTO_SUGGEST_THRESHOLD: float = 0.75
    OCR_ENABLED: bool = True
    GEMINI_API_KEY: str | None = None
    GEMINI_OCR_MODEL: str = "gemini-2.5-flash"
    RATE_LIMIT_AUTH_PER_MINUTE: int = 30
    RATE_LIMIT_UPLOAD_PER_MINUTE: int = 60
    AUTO_SEED_DEMO: bool = False
    CORS_ORIGINS: Annotated[list[str], NoDecode] = ["http://localhost:3000"]
    CORS_ORIGIN_REGEX: str | None = None

    @field_validator("DATABASE_URL", mode="before")
    @classmethod
    def normalize_database_url(cls, value: object) -> object:
        if isinstance(value, str):
            if value.startswith("postgres://"):
                return "postgresql+psycopg://" + value[len("postgres://") :]
            if value.startswith("postgresql://") and "+psycopg" not in value:
                return "postgresql+psycopg://" + value[len("postgresql://") :]
        return value

    @field_validator("CORS_ORIGINS", mode="before")
    @classmethod
    def parse_cors_origins(cls, value: object) -> object:
        if isinstance(value, str):
            stripped = value.strip()
            if not stripped:
                return ["http://localhost:3000"]
            if stripped.startswith("["):
                return json.loads(stripped)
            return [item.strip() for item in stripped.split(",") if item.strip()]
        return value

    def validate_production_safety(self) -> None:
        if self.APP_ENV.lower() == "production":
            if self.SECRET_KEY == "dev-secret-change-in-prod" or len(self.SECRET_KEY) < 32:
                raise RuntimeError(
                    "Production safety error: SECRET_KEY must be set to a strong random string (>=32 chars)."
                )
            if self.DATABASE_URL.startswith("sqlite"):
                logger.warning("Running in production with SQLite is not recommended; use PostgreSQL.")


settings = Settings()
