# Task Prompt: M0-T04 — Backend Test Baseline & Configuration Management

---

## 1. Task Metadata

- **Task ID:** `M0-T04`
- **Title:** Backend Test Baseline & Configuration Management
- **Milestone:** M0 — Repository Stabilization
- **Priority:** P0 (Blocker)
- **Status:** BLOCKED
- **Prerequisites:** `M0-T02` (Must be `VERIFIED` before starting)
- **Scope & Complexity:** Medium
- **Blocks Subsequent Tasks:** Yes (`M2-T01`, `M2-T02`)

---

## 2. Objective

Clean up the broken backend test suite by removing obsolete tests for deleted document and project endpoints in `backend/tests/test_api.py`. Introduce centralized configuration management with `pydantic-settings` in `backend/config/settings.py`, implement automated tests for the provider repository and provider API, and achieve a 100% green test baseline across all backend tests.

---

## 3. Repository Inspection

Before writing or editing code, inspect these specific files:
- `backend/tests/test_api.py`: Observe tests asserting `/api/projects` and `/api/documents`. These routes were deleted under ADR-001.
- `backend/tests/test_ai_layer.py`: Observe existing passing tests (Ollama and OpenAI mock tests).
- `backend/app/main.py`: Check current database initialization and hardcoded settings.
- `backend/pyproject.toml`: Check if `pydantic-settings` is included in dependencies.
- `docs/implementation-playbook/progress/IMPLEMENTATION_STATUS.md`: Confirm `M0-T02` is `VERIFIED`.

---

## 4. Current-State Verification

Before making modifications, confirm the baseline:
- [ ] Confirm `M0-T02` is marked `VERIFIED` in `IMPLEMENTATION_STATUS.md`.
- [ ] Run in `backend/`:
  ```powershell
  uv run pytest tests/test_ai_layer.py
  ```
  Expected: 4 tests pass.
- [ ] Run full test suite in `backend/`:
  ```powershell
  uv run pytest
  ```
  Expected: Failure in `test_api.py` due to obsolete route references.
- [ ] **Do NOT assume:** Do not re-create mock document tables or endpoints to make `test_api.py` pass. Delete or replace obsolete tests.

---

## 5. Implementation Procedure

Follow these steps in exact order:

1. **Implement Centralized Configuration (`backend/config/settings.py`):**
   - Check if `pydantic-settings` is in `pyproject.toml`. If missing, add it using `uv add pydantic-settings`.
   - Create `backend/config/settings.py` defining `Settings`:
     ```python
     from pydantic_settings import BaseSettings, SettingsConfigDict

     class Settings(BaseSettings):
         database_url: str = "sqlite+aiosqlite:///./writing_studio.db"
         cors_origins: list[str] = ["http://localhost:5173", "http://127.0.0.1:5173"]
         ollama_base_url: str = "http://localhost:11434"
         environment: str = "development"
         log_level: str = "INFO"

         model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8")

     settings = Settings()
     ```
   - Refactor `backend/app/database.py` and `backend/app/main.py` to use `settings.database_url` and `settings.cors_origins`.

2. **Clean and Replace `backend/tests/test_api.py`:**
   - Remove all test cases asserting deleted endpoints (`/api/projects`, `/api/documents`).
   - Create tests in `backend/tests/test_providers.py` (or update `test_api.py`) verifying:
     - Health / Root route returns 200 OK.
     - `GET /api/providers` returns empty list on clean DB.
     - `POST /api/providers` creates a new provider and persists it.
     - `GET /api/providers/active` returns active provider.
     - `PUT /api/providers/{id}/activate` toggles active state.
   - Use an isolated SQLite in-memory database (`sqlite+aiosqlite:///:memory:`) for test isolation.

3. **Verify Full Pytest Suite:**
   - Run `uv run pytest -v` in `backend/`. Ensure all tests pass with 0 failures and 0 collection errors.
   - Run `uv run ruff check .` and fix any formatting or lint warnings.

---

## 6. Files to Modify

### Files to Create:
- `backend/config/__init__.py`
- `backend/config/settings.py`: Central environment configuration.
- `backend/tests/test_providers.py`: Provider API integration tests.

### Files to Modify:
- `backend/app/database.py`: Use `settings.database_url`.
- `backend/app/main.py`: Use `settings.cors_origins`.
- `backend/pyproject.toml`: Add `pydantic-settings` if needed.

### Files to Delete:
- `backend/tests/test_api.py`: Replaced by `test_providers.py` and modular route tests.

---

## 7. API and Data Contracts

### Active Configuration Keys:
- `DATABASE_URL`: Async SQLAlchemy connection string (default: `sqlite+aiosqlite:///./writing_studio.db`).
- `CORS_ORIGINS`: Allowed origins for frontend Vite dev server.
- `OLLAMA_BASE_URL`: Base URL for local Ollama daemon.

---

## 8. Testing Requirements

- **Unit Tests:** Verify `settings` loads defaults and overrides from environment variables.
- **Integration Tests:** Test provider CRUD endpoints against in-memory async SQLite.
- **Negative Tests:** Test invalid provider creation (e.g. missing required fields returns 422 Unprocessable Entity).

---

## 9. Acceptance Criteria

- [ ] `uv run pytest` runs across all test files and passes with 100% green tests.
- [ ] No tests assert deleted document or project database tables.
- [ ] `backend/config/settings.py` safely provides configuration settings.
- [ ] `uv run ruff check .` produces 0 errors.

---

## 10. Verification Commands

Execute the following exact commands in `backend/`:

```powershell
cd d:\CS Projects\writing-ai\backend

# 1. Run full test suite with verbose output
uv run pytest -v

# 2. Verify Ruff linting
uv run ruff check .

# 3. Test settings loading
uv run python -c "from config.settings import settings; print('Settings OK:', settings.environment)"
```

---

## 11. Completion Report & Documentation

Upon successful execution:
1. Create completion report:
   `docs/implementation-playbook/reports/M0-T04-REPORT.md`  
   Use `docs/implementation-playbook/templates/IMPLEMENTATION_REPORT_TEMPLATE.md`.
2. Update `docs/implementation-playbook/progress/IMPLEMENTATION_STATUS.md`:
   - Set `M0-T04` status to `VERIFIED`.
   - Update `M2-T01` and `M2-T02` status from `BLOCKED` to `READY`.
   - Record completion date.

---

## 12. Stop Conditions

The coding agent MUST immediately stop execution, make no further edits, and report to the user if:
1. Prerequisite `M0-T02` is not verified.
2. In-memory database fixtures fail to initialize async SQLAlchemy tables.
3. Tests require mocking external AI provider servers over live network sockets without using HTTPX mock transport.
