# Development, Configuration, Testing & Packaging

This guide covers local development workflows, environment configuration, verification suites, production desktop builds, and adding new capabilities.

---

## 1. Environment Variables (`.env.example`)

Copy `.env.example` to `backend/.env` or root `.env` (or let `scripts/launch.mjs` create `backend/.env` automatically on first run):

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `APP_NAME` | `CraftDesk` | FastAPI application title |
| `ENVIRONMENT` | `development` | Runtime mode (`development` / `production`) |
| `HOST` / `WRITING_STUDIO_HOST` | `127.0.0.1` | Bind host for Uvicorn |
| `PORT` / `WRITING_STUDIO_PORT` | `8000` | Backend listen port (set automatically by `launch.mjs` & Tauri) |
| `OLLAMA_URL` | `http://localhost:11434` | Local Ollama API endpoint |
| `MODEL_NAME` | `qwen3:8b` | Default local generation model |
| `EMBEDDING_MODEL` | `nomic-embed-text` | Default local embedding model |
| `DATABASE_URL` | `sqlite+aiosqlite:///./writing_studio.db` | SQLAlchemy async SQLite URL |
| `WRITING_STUDIO_DATA_DIR` | *(unset in dev)* | Overrides SQLite DB directory in packaged desktop mode (AppData) |
| `WRITING_STUDIO_SECRET_KEY` | *(machine/user derived)* | Optional explicit secret seed for `enc:v1:` API key vault encryption |

---

## 2. Unified Launcher (`scripts/launch.mjs`)

Instead of managing two separate consoles, the entrypoints (`run-desktop.bat`, `run-desktop.ps1`, `run-desktop.sh`, `scripts/dev.ps1`, `scripts/dev.sh`) delegate to `node scripts/launch.mjs`:

- **Bootstrap only:** `node scripts/launch.mjs --setup-only`
- **Desktop mode (default, falls back to Web if Cargo missing):** `node scripts/launch.mjs`
- **Force Web mode (`http://localhost:5173`):** `node scripts/launch.mjs --web`
- **Custom port without reload:** `node scripts/launch.mjs --port 8010 --no-reload`

---

## 3. Running Tests, Typechecks & Linters

### Backend (`backend/`)

```powershell
cd backend

# Run full Pytest suite
.\.venv\Scripts\python.exe -m pytest -q
# Or with uv: uv run pytest -q

# Run Ruff linter
.\.venv\Scripts\python.exe -m ruff check .
```

Key backend test coverage areas (`backend/tests/`):
- **API & Storage Integrity:** `test_api_contract_matrix.py`, `test_wal_concurrency_and_cascades.py`, `test_storage_and_anti_rot.py`, `test_runtime_settings_api.py`, `test_settings.py`
- **Hybrid RAG & Context:** `test_fts5_indexing.py`, `test_phase4_rag_and_hybrid.py`, `test_rag_pipeline_and_budgeter.py`, `test_structured_rag_pipeline.py`, `test_context_retrieval_matrix.py`, `test_memory_and_caching_architecture.py`
- **AI, Intent & Providers:** `test_intent_evaluator.py`, `test_universal_orchestrator.py`, `test_agent_orchestrator.py`, `test_ai_routes.py`, `test_ai_layer.py`, `test_ai_resilience.py`, `test_ai_tools_and_providers.py`, `test_providers.py`, `test_cloud_providers_and_quota.py`, `test_prompt_builder.py`, `test_content_sanitizer.py`, `test_project_isolation.py`

### Frontend (`frontend/`)

```powershell
cd frontend

# Run full Vitest suite
npm test

# Run format adapter tests only
npm run test:adapters

# TypeScript strict check & Oxlint
npx tsc -b --noEmit
npm run lint
```

### Rust / Tauri (`frontend/src-tauri/`)

```powershell
cargo check --manifest-path frontend/src-tauri/Cargo.toml
```

---

## 4. Building Standalone Desktop Installers (Windows)

Run from the repository root:

```powershell
.\scripts\build-production.ps1
```

What the build pipeline performs:
1. Installs/verifies `pyinstaller` inside `backend/.venv`.
2. Compiles `backend/run_server.py` into `frontend/src-tauri/resources/backend/writing-studio-backend.exe`, bundling `backend/prompts/` (`--add-data "prompts;prompts"`) and all required FastAPI/SQLAlchemy/Pydantic hidden imports.
3. Builds the Vite frontend and compiles the Tauri v2 desktop bundle (`npm run tauri build`).
4. Outputs:
   - **Standalone Executable:** `frontend/src-tauri/target/release/writing_studio.exe`
   - **Windows MSI Installer:** `frontend/src-tauri/target/release/bundle/msi/`

---

## 5. Extending the System

### Adding a New Cloud or Local Provider
1. Implement `BaseAIProvider` in `backend/ai/providers/`.
2. Add preset metadata and curated pricing/context defaults in `backend/ai/providers/catalog.py`.
3. Register its instantiation branch in `ProviderService._build_instance()` (`backend/services/provider_service.py`).

### Adding a New AI Tool
1. Define a Pydantic argument schema in `backend/ai/tools/schemas.py`.
2. Register its `ToolSpec` in `backend/ai/tools/registry.py` with the appropriate `category`, `permission_domain`, `is_read_only`, and `is_destructive` flags.
3. Implement execution either server-side in `ServerToolExecutor` (`backend/services/server_tool_executor.py`) for read-only DB/memory queries or client-side in `ToolExecutorRegistry` (`frontend/src/core/agent/ToolExecutorRegistry.ts`) guarded by `PathGuard`.

### Adding a New Document Format Adapter
1. Implement `FormatAdapter` (`frontend/src/features/formats/FormatAdapter.ts`) converting between raw file bytes/text and `CanonicalDocument`.
2. Register the adapter in `frontend/src/features/formats/FormatRegistry.ts`.
3. Update fidelity analysis rules in `frontend/src/features/formats/ExportFidelityAnalyzer.ts` and backend context extraction in `backend/api/routes/context.py` if applicable.
