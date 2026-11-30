import json
import secrets
from typing import Annotated
from pydantic import field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict


def normalize_async_database_url(url: str) -> str:
    """
    Railway PostgreSQL injects `postgresql://` or `postgres://` URLs.
    Convert them automatically to `postgresql+asyncpg://` for SQLAlchemy Async.
    """
    cleaned = url.strip()
    if cleaned.startswith("postgres://"):
        return "postgresql+asyncpg://" + cleaned[len("postgres://") :]
    if cleaned.startswith("postgresql://"):
        return "postgresql+asyncpg://" + cleaned[len("postgresql://") :]
    return cleaned


def parse_cors_origins_value(value: str | list[str]) -> list[str]:
    if isinstance(value, list):
        return [item.strip().rstrip("/") for item in value if item.strip()]
    raw = value.strip()
    if not raw:
        return []
    if raw.startswith("["):
        parsed = json.loads(raw)
        if isinstance(parsed, list):
            return [str(item).strip().rstrip("/") for item in parsed if str(item).strip()]
    return [part.strip().rstrip("/") for part in raw.split(",") if part.strip()]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_name: str = "Vanguard Myanmar Forest Warfare Authoritative API"
    environment: str = "development"
    database_url: str = "sqlite+aiosqlite:///./vanguard_dev.db"
    redis_url: str = "redis://localhost:6379/0"
    jwt_secret_key: str = secrets.token_urlsafe(48)
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 30
    refresh_token_expire_days: int = 7
    cookie_secure: bool = False
    cors_origins: Annotated[list[str], NoDecode] = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ]
    railway_public_domain: str | None = None
    static_dir: str = ""

    @field_validator("database_url", mode="before")
    @classmethod
    def _normalize_db_url(cls, value: str) -> str:
        return normalize_async_database_url(str(value))

    @field_validator("cors_origins", mode="before")
    @classmethod
    def _parse_cors(cls, value: str | list[str]) -> list[str]:
        return parse_cors_origins_value(value)

    @property
    def effective_cors_origins(self) -> list[str]:
        origins = list(self.cors_origins)
        if self.railway_public_domain:
            domain = self.railway_public_domain.strip().removeprefix("https://").removeprefix("http://").rstrip("/")
            if domain:
                https_origin = f"https://{domain}"
                if https_origin not in origins:
                    origins.append(https_origin)
        return origins


settings = Settings()
