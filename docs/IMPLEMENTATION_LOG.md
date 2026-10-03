# Implementation Log

## 2026-10-03 - Task 2: Database & API (Documents)

**Objective:** Implement data models, repositories, business logic services, and REST API endpoints for native Projects and Documents, ensuring strict architectural layering.

**Files Created:**
- `backend/schemas/project.py`
- `backend/schemas/document.py`
- `backend/repositories/project_repository.py`
- `backend/repositories/document_repository.py`
- `backend/services/project_service.py`
- `backend/services/document_service.py`
- `backend/api/dependencies.py`
- `backend/api/routes/projects.py`
- `backend/api/routes/documents.py`
- `backend/tests/test_api.py`

**Files Modified:**
- `backend/app/main.py`
- `backend/database/database.py`

**Architectural Changes:**
- Enforced strict layering: Route (Pydantic validation, HTTP) -> Service (Business logic) -> Repository (SQLAlchemy ORM).
- Configured FastAPI dependency injection (`get_db`) to automatically `commit()` the asynchronous SQLAlchemy session upon successful request completion.

**Database/Schema Changes:**
- Fixed datetime deprecation warnings in `database.py`.

**API Changes:**
- `GET /api/projects`
- `POST /api/projects`
- `GET /api/projects/{id}`
- `DELETE /api/projects/{id}`
- `GET /api/projects/{id}/documents`
- `POST /api/projects/{id}/documents`
- `GET /api/documents/{id}`
- `PUT /api/documents/{id}`
- `DELETE /api/documents/{id}`

**Tests Performed:**
- Created `test_api.py` to end-to-end test the creation of a Project, creation of a Document, fetching, updating, and nested document loading. Tests passed successfully.

**Important Implementation Decisions:**
- Addressed FastAPI session management by placing the `session.commit()` inside the `get_db` dependency rather than placing persistence logic inside the service layer, maintaining clean architecture.
- Added `pytest-asyncio` fixture decorator to correctly initialize the database explicitly for the test client.

**Deviations from the implementation plan:**
- None.

**Remaining Limitations:**
- None for this specific milestone.

**Follow-up Work:**
- Frontend integration with these APIs to provide the basic Lexical text editor UI.

## 2026-10-03 - Task 3: Database & API (AI Providers)

**Objective:** Implement data models and APIs for dynamic AI Provider configuration (store credentials securely in backend).

**Files Created:**
- ackend/schemas/provider.py
- ackend/repositories/provider_repository.py
- ackend/services/provider_service.py
- ackend/api/routes/providers.py
- ackend/tests/test_providers.py

**Files Modified:**
- ackend/api/dependencies.py
- ackend/app/main.py

**Architectural Changes:**
- Ensured provider API keys are never returned to the frontend by excluding them from the ProviderResponse Pydantic model.
- Established logic in the repository to automatically set the first created provider as active, and toggle the active status of others when a new active provider is selected.

**Database/Schema Changes:**
- No table schema changes; AIProvider model was already created in Task 1.

**API Changes:**
- GET /api/providers (List providers, securely omitting API keys)
- POST /api/providers (Create provider)
- PUT /api/providers/{id}/active (Set a provider as the active AI system)
- DELETE /api/providers/{id} (Delete provider)

**Tests Performed:**
- Created 	est_providers.py to verify creation, secure reading (no API keys in response), and active status toggling. All tests passed.

**Important Implementation Decisions:**
- Handled the mutual exclusivity of the is_active flag at the repository layer using a bulk update query for performance and atomic logic.

**Deviations from the implementation plan:**
- None.

**Remaining Limitations:**
- None.

**Follow-up Work:**
- Task 4: AI Abstraction Layer to consume these database provider configurations.
