from pathlib import Path
import os
from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_BACKEND_DIR = Path(__file__).resolve().parent.parent
_REPO_ROOT = _BACKEND_DIR.parent

DEFAULT_DATABASE_URL = "sqlite+aiosqlite:///./writing_studio.db"


def resolve_desktop_database_url(data_dir: str | Path) -> str:
    """Resolves an absolute SQLite database URL inside the specified desktop data directory."""
    target_dir = Path(data_dir).expanduser().resolve()
    target_dir.mkdir(parents=True, exist_ok=True)
    db_file = (target_dir / "writing_studio.db").as_posix()
    return f"sqlite+aiosqlite:///{db_file}"


class Settings(BaseSettings):
    app_name: str = "Local AI Writing Studio"
    host: str = "127.0.0.1"
    port: int = 8000
    data_dir: str | None = None
    database_url: str = DEFAULT_DATABASE_URL
    cors_origins: list[str] = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "tauri://localhost",
        "http://tauri.localhost",
        "https://tauri.localhost",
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
            env_data_dir = os.environ.get("WRITING_STUDIO_DATA_DIR")
            if env_data_dir and env_data_dir.strip():
                return resolve_desktop_database_url(env_data_dir)
            return DEFAULT_DATABASE_URL
        return v

    @model_validator(mode="after")
    def apply_desktop_data_dir(self) -> "Settings":
        explicit_db = os.environ.get("DATABASE_URL", "").strip()
        env_data_dir = os.environ.get("WRITING_STUDIO_DATA_DIR", "").strip() or (
            self.data_dir.strip() if self.data_dir else ""
        )
        if not explicit_db and env_data_dir and self.database_url == DEFAULT_DATABASE_URL:
            self.database_url = resolve_desktop_database_url(env_data_dir)
        return self

    model_config = SettingsConfigDict(
        env_file=(_REPO_ROOT / ".env", _BACKEND_DIR / ".env", ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )


settings = Settings()

