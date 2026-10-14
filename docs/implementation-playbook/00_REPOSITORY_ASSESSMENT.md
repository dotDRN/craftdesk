# Repository Assessment & Baseline Audit

**Repository:** `writing-ai`  
**Current Branch:** `dev`  
**Current HEAD Commit:** `dbc8f85ca325ca9b27a819cb6ce8c62bcabca094`  
**Audit Date:** 2026-10-14  

---

## 1. Executive Summary

This document captures the verified state of the Local AI Writing Studio repository at commit `dbc8f85`. Every finding recorded here is backed by inspected source code, configuration files, or executed test runs.

The project is midway through an architectural migration initiated on 2026-10-08 (`ac6f080`):
- **Intended Pivot:** Transitioned from a database-backed CRUD document model to a **local filesystem-backed writing IDE** (`docs/ADR-001-FILESYSTEM_WORKSPACE.md`). The user's filesystem folder is the authoritative manuscript source.
- **Current State:** The migration is incomplete. The backend cannot boot due to residual imports of deleted files in `backend/api/dependencies.py`. Frontend status bar metrics are frozen due to bindings to an obsolete store (`useProjectStore.ts`). AI streaming endpoints are designed but not registered.
- **AI Classification:** Scaffolded direct single-call LLM gateway. **Zero AI agents**, zero autonomous loops, zero tool calling, and zero RAG/vector components.

---

## 2. Subsystem-by-Subsystem Verification

### 2.1 Backend Core & API (`/backend`)

| Subsystem / File | Verified Status | Observed Evidence | Failure / Defect Details |
|---|---|---|---|
| **Entry Point** (`backend/app/main.py`) | **Broken** | Line 5: `from api.routes import providers`<br>Line 30: `app.include_router(providers.router, prefix="/api")` | Fails on import during startup lifespan. |
| **Dependencies** (`backend/api/dependencies.py`) | **Broken** | Lines 4–8: imports `ProjectRepository`, `DocumentRepository`, `ProjectService`, `DocumentService`. | Files were deleted in `ac6f080`. Triggers `ModuleNotFoundError: No module named 'repositories.project_repository'`. |
| **Provider Routes** (`backend/api/routes/providers.py`) | **Implemented but blocked** | Endpoints `GET`, `POST`, `PUT /{id}/active`, `DELETE /{id}` implemented. | Blocked from runtime execution by the import crash in `dependencies.py`. |
| **AI Routes** (`/api/ai/*`) | **Missing** | `main.py` registers only `providers.router` and `GET /api/hello`. | `POST /api/ai/rewrite` and `POST /api/ai/chat` are missing. |
| **Database Engine** (`backend/database/database.py`) | **Implemented (Config-only)** | Lines 9, 20–28: SQLAlchemy async engine, `ai_providers` table. | Hardcoded `sqlite+aiosqlite:///app.db`. Ignores `.env`. |
| **Repositories** (`backend/repositories/provider_repository.py`) | **Implemented** | CRUD for `AIProvider`, atomic `set_active` bulk update. | Fully operational once DB session is injected. |
| **Configuration** (`backend/config/settings.py`, `logging.py`) | **Scaffolded (Empty)** | Both files are 0 bytes. `pydantic-settings` is in `pyproject.toml` but unused. | Configuration variables in `backend/.env` are not loaded into code. |

### 2.2 AI & Inference Layer (`/backend/ai`, `/backend/services`, `/prompts`)

| Subsystem / File | Verified Status | Observed Evidence | Failure / Defect Details |
|---|---|---|---|
| **Provider Protocol** (`backend/ai/provider.py`) | **Implemented** | `BaseAIProvider(Protocol)` with `generate`, `stream`, `validate_connection`. | Interface is thin (string-in, string-out; lacks system/user message separation, token metrics). |
| **Ollama Provider** (`backend/ai/ollama.py`) | **Implemented** | Connects to `http://localhost:11434/api/generate` via HTTPX with ndjson streaming. | Line 11: Flat 60.0s timeout. Missing connection retry and idle stream timeout. |
| **OpenAI Provider** (`backend/ai/openai.py`) | **Implemented** | Connects to `/chat/completions` with SSE delta parsing. | Line 8: Defaults to `https://api.openai.com/v1` instead of leaving remote unconfigured. |
| **AI Service** (`backend/services/ai_service.py`) | **Implemented** | Dynamic active provider resolution, prompt building, and streaming generator. | Verified by 4 passing unit tests in `test_ai_layer.py`. |
| **Prompt Builder** (`backend/ai/prompt_builder.py`) | **Implemented with defect** | Regex replacement of `{{var}}` placeholders from Markdown files. | Line 6: Brittle relative path `prompts_dir="../prompts"` causes `FileNotFoundError` if process CWD is repo root. |
| **Prompt Templates** (`prompts/*.md`) | **Implemented** | `rewrite.md`, `grammar.md`, `improve_description.md` exist. | Well-structured, single-responsibility templates. |

### 2.3 Frontend Workspace & Editor (`/frontend/src`)

| Subsystem / File | Verified Status | Observed Evidence | Failure / Defect Details |
|---|---|---|---|
| **Build & Tooling** (`vite.config.ts`, `package.json`) | **Verified** | React 19.2.8, Vite 8.3.0, Tailwind v4, Oxlint. | `npm run build` succeeds (2.07s). `npm run lint` reports 0 errors across 23 files. |
| **Workspace Store** (`store/useWorkspaceStore.ts`) | **Implemented** | File System Access API (`showDirectoryPicker`), IDB handle persistence (`idb-keyval`). | Recursive folder/file tree building, file create/rename/delete verified in source. |
| **Format Adapters** (`features/formats/`) | **Implemented** | `CanonicalDocument` AST, `FormatRegistry`, `MarkdownFormatAdapter`, `TextFormatAdapter`, `HtmlFormatAdapter`. | Markdown adapter uses `marked.lexer` and custom AST serialization. Round-trip byte stability unverified. |
| **Lexical Integration** (`components/LexicalEditorComponent.tsx`, `features/editor/CanonicalLexicalConverter.ts`) | **Implemented (Editor only)** | Custom formatting toolbar, bidirectional AST conversion, word/char count listeners. | **Zero AI triggers:** No floating selection menu, no AI action buttons, no diff display. |
| **Autosave** (`components/EditorWorkspace.tsx`) | **Implemented** | Debounced (1000ms) save writing directly to disk via `createWritable()`. | Direct write is non-atomic; could truncate on power loss or browser crash. |
| **Status Bar** (`components/StatusBar.tsx`) | **Broken** | Lines 1, 6: Reads from `useProjectStore` (`activeProject`, `wordCount`). | Always shows "No project active" and 0 words because editor updates `useWorkspaceStore`. |
| **Project Store** (`store/useProjectStore.ts`) | **Obsolete / Orphaned** | 176 lines of dead code calling deleted `/api/projects` and `/api/documents`. | Should be deleted. |
| **Context Store** (`store/useContextStore.ts`, `components/RightPanel.tsx`) | **Partially Implemented** | Import external `.md`/`.txt` into browser memory with 1MB limit. | `getAttachedFiles()` is never called or sent to backend. |

### 2.4 Test Suite & Quality (`/backend/tests`)

- `uv run pytest tests/test_ai_layer.py`: **4 passed** in 0.48s (Mocks HTTPX and verifies `PromptBuilder` and `AIService`).
- `uv run pytest tests/test_providers.py`: **Fails collection** (`ModuleNotFoundError` from `dependencies.py`).
- `uv run pytest tests/test_api.py`: **Fails collection** (`ModuleNotFoundError`). Tests deleted project/document REST endpoints.
- `uv run ruff check .`: **9 lint errors** (unused imports, deprecated SQLAlchemy comparisons `AIProvider.is_active == True`).

---

## 3. Confirmed Technical Debt & Open Defects

1. **Dead Code & Broken Imports:** `backend/api/dependencies.py:4-8` references deleted persistence classes.
2. **Stale Tests:** `backend/tests/test_api.py` asserts against deleted endpoints.
3. **Frontend Store Duplication:** `useProjectStore.ts` conflicts with `useWorkspaceStore.ts`.
4. **Frozen Status Bar:** `StatusBar.tsx` points to dead `useProjectStore`.
5. **Path Fragility:** `PromptBuilder` relies on `../prompts` relative path.
6. **Hardcoded Settings:** Database URL and ports are hardcoded in source rather than loaded from environment.
7. **Missing Core Endpoints:** No SSE endpoint exists for streaming rewrites or chat.
8. **Missing Editor AI Workflow:** Lexical editor has no mechanism to trigger selection-based rewrites.
