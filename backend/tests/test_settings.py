from config.settings import Settings


def test_settings_default_values():
    s = Settings()
    assert "sqlite+aiosqlite" in s.database_url
    assert any("5173" in origin for origin in s.cors_origins)
    assert s.ollama_base_url == "http://localhost:11434"
    assert s.environment == "development"
    assert s.log_level == "INFO"


def test_settings_environment_override(monkeypatch):
    monkeypatch.setenv("ENVIRONMENT", "testing")
    monkeypatch.setenv("DATABASE_URL", "sqlite+aiosqlite:///:memory:")
    monkeypatch.setenv("LOG_LEVEL", "DEBUG")

    s = Settings()
    assert s.environment == "testing"
    assert s.database_url == "sqlite+aiosqlite:///:memory:"
    assert s.log_level == "DEBUG"


def test_settings_empty_database_url_fallback(monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "   ")
    s = Settings()
    assert s.database_url == "sqlite+aiosqlite:///./writing_studio.db"


def test_settings_desktop_data_dir_override(monkeypatch, tmp_path):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.setenv("WRITING_STUDIO_DATA_DIR", str(tmp_path))
    s = Settings()
    expected_db = (tmp_path / "writing_studio.db").as_posix()
    assert s.database_url == f"sqlite+aiosqlite:///{expected_db}"
