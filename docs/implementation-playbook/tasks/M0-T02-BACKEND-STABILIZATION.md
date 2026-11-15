# Task Prompt: M0-T02 — Backend Stabilization & Dead Route Cleanup

---

## 1. Task Metadata

- **Task ID:** `M0-T02`
- **Title:** Backend Stabilization & Dead Route Cleanup
- **Milestone:** M0 — Repository Stabilization
- **Priority:** P0 (Blocker)
- **Status:** BLOCKED
- **Prerequisites:** `M0-T01` (Must be `VERIFIED` before starting)
- **Scope & Complexity:** Small
- **Blocks Subsequent Tasks:** Yes (`M0-T04`)

---

## 2. Objective

Resolve the confirmed fatal startup bug in `backend/api/dependencies.py` where deleted document and project modules are imported. Modernize legacy SQLAlchemy queries in `provider_repository.py` to SQLAlchemy 2.0 syntax, resolve Ruff lint errors, and enable FastAPI to boot cleanly with functional `/api/providers` routes.

---

## 3. Repository Inspection

Before writing or editing code, inspect these specific files:
- `backend/api/dependencies.py`: Lines 4–8 import `repositories.project_repository` and `services.project_service`. Observe that these files were deleted in git commit `ac6f080`.
- `backend/repositories/provider_repository.py`: Inspect query syntax for SQLAlchemy 2.0 compliance (`select(AIProviderModel)` vs legacy `.query()`).
- `backend/api/routes/providers.py`: Inspect the provider API endpoints and dependency injection.
- `backend/app/main.py`: Inspect route registrations and CORS settings.
- `docs/implementation-playbook/progress/IMPLEMENTATION_STATUS.md`: Confirm `M0-T01` is `VERIFIED`.

---

## 4. Current-State Verification

Before making modifications, confirm the baseline failure:
- [ ] Confirm `M0-T01` is marked `VERIFIED` in `IMPLEMENTATION_STATUS.md`.
- [ ] Run in `backend/`:
  ```powershell
  uv run python -c "import app.main"
  ```
  Expected output: `ModuleNotFoundError: No module named 'repositories.project_repository'`.
- [ ] Run in `backend/`:
  ```powershell
  uv run ruff check .
  ```
  Expected output: 9 lint errors (unused imports and formatting).
- [ ] **Do NOT assume:** Do not re-create `project_repository.py` or restore SQLite-backed document CRUD. Under ADR-001, the user's local filesystem is the authoritative store for documents and projects.

---

## 5. Implementation Procedure

Follow these steps in exact order:

1. **Remove Dead Imports and Functions in `backend/api/dependencies.py`:**
   - Remove lines importing `repositories.project_repository` and `services.project_service`.
   - Remove the dependency helper functions:
     - `get_project_repository(...)`
     - `get_project_service(...)`
   - Retain only valid dependencies:
     - `get_db()`
     - `get_provider_repository(...)`
     - `get_provider_service(...)`

2. **Modernize `backend/repositories/provider_repository.py`:**
   - Replace any legacy `db.query(AIProviderModel)` calls with SQLAlchemy 2.0 style async queries:
     ```python
     result = await self.db.execute(select(AIProviderModel))
     return list(result.scalars().all())
     ```
   - Ensure `get_by_id`, `get_active`, `create`, `update`, and `delete` methods use modern `select()` constructs with async execution.

3. **Format and Lint Backend Code:**
   - Run `uv run ruff check --fix .` to auto-resolve simple unused imports.
   - Run `uv run ruff format .` to ensure consistent PEP 8 formatting.
   - Verify that `uv run ruff check .` returns 0 errors.

4. **Verify Application Boot:**
   - Run `uv run python -c "import app.main; print('FastAPI imported successfully')"` to ensure module loading completes without exceptions.

---

## 6. Files to Modify

### Files to Create:
- None.

### Files to Modify:
- `backend/api/dependencies.py`: Delete broken imports and obsolete project service dependencies.
- `backend/repositories/provider_repository.py`: Update to SQLAlchemy 2.0 `select()` syntax.

### Files to Delete:
- None.

---

## 7. API and Data Contracts

### Active Endpoints Verified in this Task:
- `GET /api/providers`: Returns list of configured AI providers.
- `POST /api/providers`: Creates a new provider configuration.
- `GET /api/providers/active`: Returns the currently active provider.
- `PUT /api/providers/{id}/activate`: Sets the active provider.

---

## 8. Testing Requirements

- **Module Import Test:** Verify `app.main` loads without error.
- **Provider Repository Test:** Verify `uv run pytest tests/test_providers.py` passes (once created or cleaned in `M0-T04`).
- **Linter Test:** Verify `uv run ruff check .` produces 0 warnings and 0 errors.

---

## 9. Acceptance Criteria

- [ ] `uv run python -c "import app.main"` executes with exit code 0.
- [ ] No references to `project_repository` or `project_service` exist anywhere in `backend/api/`.
- [ ] `uv run ruff check .` reports 0 errors.
- [ ] FastAPI app initializes with CORS middleware and provider routes intact.

---

## 10. Verification Commands

Execute the following exact commands in `backend/`:

```powershell
cd d:\CS Projects\writing-ai\backend

# 1. Verify app imports cleanly
uv run python -c "import app.main; print('Backend Boot OK')"

# 2. Verify Ruff linting
uv run ruff check .

# 3. Test running the app briefly
uv run python -c "from app.main import app; print('App title:', app.title)"
```

---

## 11. Completion Report & Documentation

Upon successful execution:
1. Create completion report:
   `docs/implementation-playbook/reports/M0-T02-REPORT.md`  
   Use `docs/implementation-playbook/templates/IMPLEMENTATION_REPORT_TEMPLATE.md`.
2. Update `docs/implementation-playbook/progress/IMPLEMENTATION_STATUS.md`:
   - Set `M0-T02` status to `VERIFIED`.
   - Update `M0-T04` status from `BLOCKED` to `READY` (once prerequisites are satisfied).
   - Record completion date.

---

## 12. Stop Conditions

The coding agent MUST immediately stop execution, make no further edits, and report to the user if:
1. Prerequisite `M0-T01` is not verified.
2. Fixing imports reveals missing database tables in `database.py` that would require schema recreation beyond provider models.
3. Any change introduces new database models for documents or manuscripts.
