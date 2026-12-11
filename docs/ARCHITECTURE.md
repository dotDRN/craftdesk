# System Architecture

CraftDesk is a **local-first, agentic, filesystem-native writing IDE**. Instead of storing prose inside an opaque cloud database or letting an LLM silently overwrite chapters, the architecture separates **authoritative manuscript storage** (plain files in a user-chosen folder), **interactive rich-text editing & diff review** (Frontend), and **AI orchestration, retrieval, and metadata indexing** (FastAPI Backend + SQLite).

---

## 1. Four-Layer Architecture

```mermaid
flowchart TB
    subgraph DesktopShell["Layer 1: Desktop Shell (Optional Tauri v2 / Rust)"]
        Tauri["frontend/src-tauri/src/lib.rs<br/>Native Dialogs · FS Plugin · Sidecar Spawn"]
    end

    subgraph Frontend["Layer 2: Client Application (React 19 · TypeScript · Lexical · Zustand)"]
        Shell["App Shell (Home / Workspace / Chat / Settings)"]
        Editor["Lexical Editor + Canonical Document AST + 5 Format Adapters"]
        Proposals["Word/Hunk Diff Viewer + AI Confirmation Modal"]
        FSLayer["IFileSystemAdapter (Native FS vs. Browser FS Access API) + PathGuard"]
    end

    subgraph Backend["Layer 3: Local API Server (FastAPI · Uvicorn · 127.0.0.1)"]
        Routes["7 Route Modules (54 REST + SSE Endpoints)"]
        Orchestrator["Orchestrator + 2-Stage Intent Evaluator + PromptBudgeter"]
        RAG["StructuralChunker · Hybrid RRF Retriever · Background Workers"]
        Providers["Provider Gateway (Ollama · OpenAI · Anthropic · Gemini · OpenRouter)"]
    end

    subgraph Storage["Layer 4: Storage & Inference"]
        Workspace["User Workspace Folder<br/>.md · .html · .docx · .rtf · .txt · assets/ · .trash/"]
        SQLite["SQLite WAL + 3 FTS5 Tables<br/>Metadata · Chunks · Float32 Embeddings · Canon · Chats"]
        LLM["Local Ollama (127.0.0.1:11434) or Cloud LLM APIs"]
    end

    Tauri -->|"IPC (get_backend_url, open_app_data_dir, reveal_in_explorer)"| Frontend
    Frontend <-->|"Direct Disk R/W"| Workspace
    Frontend <-->|"HTTP / SSE (REST + Vite Proxy)"| Routes
    Routes --> Orchestrator
    Routes --> RAG
    Orchestrator --> Providers
    RAG --> SQLite
    Providers --> LLM
```

---

## 2. Core Architectural Invariants

1. **Filesystem Is the Single Source of Truth:**
   - All manuscript files, outlines, assets, and folders live directly inside the user's chosen workspace folder on disk.
   - SQLite only stores **derived or supporting state** (content hashes, chunks, vector blobs, chat logs, Story Canon memories, provider credentials, and app preferences). Everything indexed can be safely cleared or rebuilt from the workspace folder.
2. **AI as a Proposal Engine:**
   - The AI cannot directly mutate open documents without going through the frontend's proposal/diff pipeline or permission checks (`Standard`, `Review First`, `Turbo`, `Custom`).
   - Destructive workspace operations (`delete_file`, `delete_folder`) are explicitly flagged and confirmation-gated.
3. **Zero-Lock-In & Local-First by Default:**
   - Default inference uses local Ollama (`http://localhost:11434`), keeping drafts completely offline. Cloud APIs are opt-in and keys are encrypted at rest via `backend/config/credential_vault.py`.

---

## 3. Runtime Topologies: Desktop (Tauri) vs. Web Browser

The frontend adapts automatically at runtime using `isDesktopRuntime()` in `frontend/src/core/filesystem/IFileSystemAdapter.ts`:

| Capability | Desktop Mode (Tauri v2) | Web Browser Mode (Chromium) |
| :--- | :--- | :--- |
| **Filesystem Access** | `NativeFileSystemAdapter` (`@tauri-apps/plugin-fs` & `plugin-dialog`) | `BrowserFileSystemAdapter` (File System Access API + `idb-keyval` handle persistence) |
| **Backend Discovery (Dev)** | Reads `WRITING_STUDIO_PORT` env var set by `scripts/launch.mjs` | Vite dev server proxies `/api` to `http://127.0.0.1:${WRITING_STUDIO_PORT}` |
| **Backend Discovery (Prod)** | Tauri finds a free port in `8000..8025` and spawns `writing-studio-backend.exe` | N/A (packaged desktop build) |
| **SQLite Location** | OS AppData directory (`WRITING_STUDIO_DATA_DIR` -> `writing_studio.db`) | `backend/writing_studio.db` (or `DATABASE_URL` in `.env`) |
| **OS Integration Commands** | `get_backend_url`, `reveal_in_explorer`, `get_app_data_dir`, `open_app_data_dir` | Browser notice prompts permission restore on reload |

---

## 4. Key Runtime Data Flows

### 4.1 Document Open, Edit, Autosave & Delta Indexing

```mermaid
sequenceDiagram
    participant User
    participant UI as "EditorWorkspace & Lexical"
    participant Adapter as "FormatAdapter & Canonical AST"
    participant FS as "IFileSystemAdapter (Disk)"
    participant Sync as "WorkspaceIndexSync"
    participant API as "FastAPI + SQLite"

    User->>UI: Open file from Sidebar
    UI->>FS: readFile(path) + getLastModified()
    FS-->>UI: Raw content + disk timestamp
    UI->>Adapter: import(raw) -> CanonicalDocument -> Lexical
    User->>UI: Edits text (Ctrl+S or debounced autosave)
    UI->>FS: Compare lastModified (detect external conflict)
    UI->>Adapter: export(canonicalContent)
    FS-->>UI: Saved + newLastModified
    UI->>Sync: Trigger incremental index check
    Sync->>API: POST /api/projects/{id}/index/check (SHA-256 hashes)
    API-->>Sync: Only stale paths
    Sync->>API: POST /api/projects/{id}/index/sync-document
```

### 4.2 AI Request, Context Assembly, SSE Streaming & Proposal Review

```mermaid
sequenceDiagram
    participant User
    participant UI as "Interaction Bar / Chat"
    participant API as "FastAPI (/api/ai/interact or /chat)"
    participant Intent as "IntentEvaluator & Orchestrator"
    participant Context as "ContextAssembler & PromptBudgeter"
    participant LLM as "Ollama or Cloud Provider"

    User->>UI: Submit prompt (Ask / Plan / Brainstorm / Research / Edit)
    UI->>API: POST with prompt, active doc, attachments, provider/model
    API->>Intent: Stage 1a rules -> Stage 1b semantic fallback
    API->>Context: Hybrid RRF retrieval + Canon + Pins + Rolling Summary
    Context-->>API: Budget-fitted messages + ContextReceipt
    API->>LLM: Stream completion (with failover chain if rate-limited)
    loop Server-Sent Events (SSE)
        LLM-->>API: Token deltas / tool calls
        API-->>UI: event: context_receipt / thinking / delta / tool_calls / proposal
    end
    UI->>User: Render answer, WordDiffView proposal, or confirmation modal
```

---

## 5. Unified Launcher & Production Packaging

### Development Launcher (`scripts/launch.mjs`)

Running `run-desktop.bat`, `.\run-desktop.ps1`, or `./run-desktop.sh` executes `scripts/launch.mjs`, which merges backend and frontend lifecycles into a single terminal:
1. Bootstraps `.env`, `backend/.venv`, and `frontend/node_modules` automatically if missing.
2. Probes `8000..8025` for an unused TCP port, exports `WRITING_STUDIO_PORT`, and spawns Uvicorn.
3. Waits for `/api/health`, checks Ollama status at `127.0.0.1:11434` (non-blocking), and launches Tauri dev (or Vite web dev if Rust/Cargo is unavailable or `--web` is passed).
4. Kills the child process tree cleanly when the desktop window closes or `Ctrl+C` is pressed.

### Production Sidecar (`backend/run_server.py` & `scripts/build-production.ps1`)

For standalone desktop distribution on Windows:
1. `scripts/build-production.ps1` runs PyInstaller on `backend/run_server.py`, bundling `backend/prompts/` (`--add-data "prompts;prompts"`) into `frontend/src-tauri/resources/backend/writing-studio-backend.exe`.
2. `npm run tauri build` compiles the Rust shell and bundles the executable + MSI installer.
3. On launch, `frontend/src-tauri/src/lib.rs` spawns the sidecar with `CREATE_NO_WINDOW`, passing `WRITING_STUDIO_HOST=127.0.0.1`, `WRITING_STUDIO_PORT`, and `WRITING_STUDIO_DATA_DIR` set to the OS AppData directory, and terminates the child process on `RunEvent::Exit`.
