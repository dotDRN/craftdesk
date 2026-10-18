from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

DEFAULT_DATABASE_URL = "sqlite+aiosqlite:///./writing_studio.db"


class Settings(BaseSettings):
    app_name: str = "Local AI Writing Studio"
    host: str = "127.0.0.1"
    port: int = 8000
    database_url: str = DEFAULT_DATABASE_URL
    cors_origins: list[str] = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
    ]
    ollama_base_url: str = "http://localhost:11434"
    ollama_url: str = "http://localhost:11434"
    model_name: str = "qwen3:8b"
    environment: str = "development"
    log_level: str = "INFO"

    @field_validator("database_url", mode="before")
    @classmethod
    def validate_database_url(cls, v: object) -> object:
        if v is None or (isinstance(v, str) and not v.strip()):
            return DEFAULT_DATABASE_URL
        return v

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )


settings = Settings()

