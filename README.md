# CraftDesk — Local-First Agentic Writing IDE

> **A privacy-first, filesystem-native desktop and web writing IDE where AI acts as an editorial proposal engine — not an autonomous ghostwriter.**

**CraftDesk** is built for novelists, screenwriters, researchers, and long-form writers who want intelligent AI assistance without giving up creative voice, file ownership, or data privacy. Your manuscript lives as real files inside a folder on your hard drive, and your AI can run **100% offline via Ollama** or connect to **cloud LLM providers** (OpenAI, Anthropic, Google Gemini, OpenRouter, or custom OpenAI-compatible gateways) with automatic failover and encrypted local key storage.

---

## Key Concepts & Features

- **Filesystem as Single Source of Truth**: Open any local folder as a workspace. Documents are stored as real `.md`, `.html`, `.docx`, `.rtf`, or `.txt` files on disk — zero proprietary database lock-in.
- **AI as a Proposal Engine**: In-document edits never overwrite your prose silently. AI suggestions are rendered as reviewable word-level and paragraph-hunk diffs (`Accept` / `Reject` / `Undo`), governed by configurable **AI Permission Presets** (`Standard`, `Review First`, `Turbo`, `Custom`) with hard confirmation gates on destructive file operations.
- **Hybrid Local RAG & Story Canon**: Indexes your workspace incrementally (using SHA-256 delta detection) into SQLite WAL + FTS5 BM25 + local vector embeddings, fused with **Reciprocal Rank Fusion (`k=60`)**. Combines active editor context, pinned files, structured Story Canon memories, and rolling conversation summaries within a deterministic prompt budgeter.
- **Run Local AI, Cloud AI, or Both**: Use local models privately via [Ollama](https://ollama.com) (`qwen3:8b`, `llama3.1:8b`, `gemma3:12b`, `nomic-embed-text`) or configure cloud APIs with machine-bound PBKDF2/HMAC-encrypted key storage, spending caps, quota tracking, and automatic provider failover.
- **Multi-Format Manuscript Engine**: Built on Meta's **Lexical** editor and a lossless **Canonical Document AST**, supporting rich formatting, document outlines, page/continuous layout modes, external conflict detection, crash draft recovery, soft-delete Trash retention, and 4 studio themes (`Studio Light`, `Studio Dark`, `Warm Paper`, `Soft Sage`).
- **Native Desktop + Browser Fallback**: Runs inside a lightweight **Tauri v2 (Rust)** desktop shell with native OS file access and bundled backend sidecar support, or runs seamlessly in Chromium browsers via the File System Access API.

---

## High-Level Architecture

```mermaid
flowchart LR
    UI["Desktop (Tauri v2) / Web UI<br/>React 19 · Lexical · Zustand"]
    FS["User Workspace Folder<br/>.md · .html · .docx · .rtf · .txt"]
    API["FastAPI Backend<br/>127.0.0.1:8000 (54 REST & SSE routes)"]
    DB["SQLite WAL + FTS5<br/>Chunks · Vectors · Canon · Conversations"]
    LocalAI["Local AI (Ollama)<br/>127.0.0.1:11434"]
    CloudAI["Cloud AI Providers<br/>OpenAI · Anthropic · Gemini · OpenRouter"]

    UI <-->|"Read / Save / Assets / Trash"| FS
    UI <-->|"REST + SSE Streaming"| API
    API <-->|"Incremental Index, RAG & Metadata"| DB
    API <-->|"Local Chat & Embeddings"| LocalAI
    API <-->|"Encrypted Keys & Failover"| CloudAI
```

For full architectural diagrams and subsystem breakdowns, see [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md).

---

## Quick Start

### Prerequisites

| Tool | Required? | Purpose |
| :--- | :---: | :--- |
| **Node.js `18+`** (`npm`) | Yes | Powers the React/Vite frontend and the unified cross-platform launcher |
| **Python `3.11+`** (`3.14` recommended via [`uv`](https://docs.astral.sh/uv/)) | Yes | Runs the FastAPI backend (`uv` recommended; standard `python -m venv` also works automatically) |
| **Rust & Cargo** ([rustup.rs](https://rustup.rs)) | Optional | Builds/runs the native Tauri desktop window; if missing, the launcher falls back to **Web Browser** mode automatically |
| **Ollama** ([ollama.com](https://ollama.com)) | Optional | Runs local chat & embedding models privately offline (skip if using only Cloud AI or offline writing) |

### 1. Clone & Launch in One Command

After cloning, a single launcher handles first-run setup (`.env`, `backend/.venv`, `frontend/node_modules`), port detection, backend startup, and frontend launch inside **one terminal window**:

- **Windows (Double-click or CMD):**
  ```bat
  run-desktop.bat
  ```
- **Windows (PowerShell):**
  ```powershell
  .\run-desktop.ps1
  ```
- **macOS / Linux:**
  ```bash
  chmod +x run-desktop.sh
  ./run-desktop.sh
  ```

**What the unified launcher automates:**
- Copies `.env.example` to `backend/.env` if missing, provisions `backend/.venv` (`uv sync` or `pip`), and runs `npm install` in `frontend/` if needed.
- Merges `[backend]` and `[desktop]` / `[web]` logs cleanly in a single console.
- Automatically selects an available backend port (`8000`–`8025` fallback) and wires Vite / Tauri to match.
- Falls back to Web Browser mode (`http://localhost:5173`) if Rust/Cargo is not installed or `--web` is passed.
- Cleanly terminates both frontend and backend processes on exit or `Ctrl+C`.

#### Launcher Flags

| Flag | Description |
| :--- | :--- |
| `--web` | Force Web Browser mode instead of the native Tauri desktop window |
| `--setup-only` | Verify/install `.env`, `backend/.venv`, and `frontend/node_modules`, then exit |
| `--port <N>` | Preferred backend port (default `8000`; auto-increments if occupied) |
| `--no-reload` | Start Uvicorn without `--reload` |
| `--no-open` | Skip auto-opening the browser in `--web` mode |

<details>
<summary>Alternative: Manual Two-Terminal Launch</summary>

```powershell
# Terminal 1 — Backend API
cd backend
uv run uvicorn app.main:app --reload --port 8000

# Terminal 2 — Desktop Window (or Web UI)
cd frontend
npm run tauri dev   # Native Tauri window
# or: npm run dev   # Browser UI at http://localhost:5173
```

</details>

---

## Setting Up AI: Local (Ollama) vs. Cloud Providers

You can run the studio completely offline with local models, use frontier cloud APIs, or configure both with automatic failover. All provider settings live in **Settings → AI Providers** (`Ctrl + ,`).

### Option A: 100% Local & Private AI (Ollama)

1. Install and start [Ollama](https://ollama.com) (default endpoint: `http://localhost:11434`).
2. Pull a writing/chat model and a local embedding model (for Hybrid RAG semantic search):
   ```bash
   # Recommended default local writing model
   ollama pull qwen3:8b

   # Alternative local models curated in the catalog
   ollama pull llama3.1:8b
   ollama pull gemma3:12b

   # Local semantic embedding model for Hybrid RAG & semantic routing (~274 MB)
   ollama pull nomic-embed-text
   ```
3. In the app, open **Settings → AI Providers**:
   - The default **Ollama (Local)** provider connects to `http://localhost:11434`.
   - Click **Test Connection** to verify health, or discover all locally installed Ollama models.
   - Optionally assign a lightweight utility model (e.g., for background chapter summaries and conversation titles) and inspect models currently loaded in VRAM.

### Option B: Cloud AI Providers (OpenAI, Anthropic, Gemini, OpenRouter, Custom)

1. Open **Settings → AI Providers → Add Provider** and pick a preset:
   - **OpenAI (GPT)** (`https://api.openai.com/v1`) — GPT-4.1, GPT-4.1 Mini, GPT-4o, GPT-4o Mini, o3, o4-mini
   - **Anthropic (Claude)** (`https://api.anthropic.com`) — Claude Sonnet 4, Claude Opus 4, Claude 3.7 Sonnet, Claude 3.5 Haiku
   - **Google Gemini** (`https://generativelanguage.googleapis.com`) — Gemini 2.5 Pro, Gemini 2.5 Flash, Gemini 2.5 Flash Lite
   - **OpenRouter** (`https://openrouter.ai/api/v1`) — Multi-model gateway with real-time credit balance syncing
   - **Custom OpenAI-Compatible** — Groq, DeepSeek, LM Studio, vLLM, or any OpenAI-compatible URL
2. Enter your API key and click **Test Connection**.
   - **Security:** API keys are never returned to the frontend or stored in plaintext; the backend encrypts keys at rest in SQLite using PBKDF2-HMAC-SHA256 + HMAC integrity checks (`enc:v1:`).
3. *(Optional)* Configure **Multi-Provider Failover & Spend Limits**:
   - Set per-provider fallback priority (`fallback_priority`), fallback mode (`auto`, `cheaper_or_local`, `ask`), and spending limits (`budget_type`, `budget_limit`, `budget_period`).
   - If a cloud provider hits a rate limit or exhausts credits, the backend can automatically fail over to a lower-cost model or local Ollama and notify the UI mid-stream.

See [`docs/PROVIDERS_AND_MODELS.md`](./docs/PROVIDERS_AND_MODELS.md) for full details on vault encryption, failover chains, quota tracking, and OpenRouter credit sync.

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Desktop Shell** | Tauri v2 (Rust), `tauri-plugin-fs`, `tauri-plugin-dialog` |
| **Frontend** | React 19, TypeScript 6, Vite 8, Tailwind CSS v4, Zustand 5, Lucide Icons |
| **Rich Editor & Formats** | Meta Lexical (`@lexical/react`), Canonical Document AST, `marked`, `docx`, `mammoth`, `diff` |
| **Backend API** | Python `>=3.14`, FastAPI, Uvicorn, Pydantic v2, HTTPX (async SSE streaming) |
| **Storage & Search** | SQLAlchemy Async + `aiosqlite`, SQLite WAL, FTS5 (`porter unicode61`), float32 vector search (RRF `k=60`) |
| **AI Backends** | Ollama (local chat + embeddings), OpenAI, Anthropic, Google Gemini, OpenRouter, OpenAI-compatible |
| **Testing & Linting** | Pytest, Ruff, Vitest, Happy DOM, Oxlint, Cargo |

---

## Repository Structure

```text
craftdesk/
├── backend/                  # FastAPI backend, RAG engine, AI gateway & SQLite persistence
│   ├── ai/
│   │   ├── capabilities/     # Universal capability registry & handlers
│   │   ├── providers/        # Ollama, OpenAI, Anthropic, Gemini, catalog & options
│   │   └── tools/            # 41 typed editor, file & memory tool specs + sanitizer
│   ├── api/                  # Dependency injection, Pydantic schemas & 7 route modules (54 routes)
│   ├── app/                  # FastAPI application factory & lifespan hooks (main.py)
│   ├── config/               # Pydantic settings & PBKDF2/HMAC credential vault
│   ├── database/             # Async SQLAlchemy engine, WAL pragmas & FTS5 triggers
│   ├── models/               # ORM models (projects, documents, chunks, chat, canon, usage)
│   ├── prompts/              # Inline AI operation templates (rewrite, expand, condense, grammar, describe)
│   ├── repositories/         # Provider persistence & encryption boundary
│   ├── retrieval/            # StructuralChunker, FTS5 BM25, float32 Vector search, Hybrid RRF & workers
│   ├── services/             # Orchestrator, ContextAssembler, PromptBudgeter, IntentEvaluator, Quotas, Storage
│   ├── tests/                # Pytest suite (23 test modules)
│   ├── pyproject.toml        # Backend dependencies & metadata
│   └── run_server.py         # Packaged sidecar ASGI entry point
├── frontend/                 # React + TypeScript + Tauri desktop/web client
│   ├── src/
│   │   ├── api/              # REST & SSE streaming clients
│   │   ├── components/       # Workspace UI, Lexical editor, Diff/Proposal panel, Chat, Settings
│   │   ├── core/             # Diffing, PathGuard, ToolExecutor, Format/FS adapters, Recovery, Storage
│   │   ├── features/         # Canonical AST & 5 format adapters (.md, .html, .docx, .rtf, .txt)
│   │   └── stores/           # 14 Zustand state stores
│   └── src-tauri/            # Rust Tauri v2 desktop wrapper & sidecar manager
├── docs/                     # System, architecture, AI/RAG, API & contributor documentation
├── scripts/                  # Unified launcher (launch.mjs), dev helpers & PyInstaller/Tauri build script
├── .env.example              # Sample environment configuration
├── run-desktop.bat           # Windows one-click single-terminal launcher
├── run-desktop.ps1           # Windows PowerShell launcher
└── run-desktop.sh            # macOS / Linux launcher
```

---

## Testing & Standalone Production Builds

### Running Tests & Checks

```powershell
# Backend tests & linter
cd backend
.\.venv\Scripts\python.exe -m pytest -q
.\.venv\Scripts\python.exe -m ruff check .

# Frontend tests, typecheck & linter
cd ../frontend
npm test
npx tsc -b --noEmit
npm run lint

# Rust / Tauri compilation check (optional, requires Cargo)
cargo check --manifest-path src-tauri/Cargo.toml
```

### Building a Standalone Desktop App (Windows `.exe` / `.msi`)

```powershell
.\scripts\build-production.ps1
```

This bundles the Python backend via PyInstaller (`prompts/` included) as a headless sidecar and compiles the Tauri desktop release installer into `frontend/src-tauri/target/release/bundle/msi/`.

---

## Documentation

Browse [`docs/README.md`](./docs/README.md) for the full documentation hub, or jump directly to any subsystem guide:

| Document | Covers |
| :--- | :--- |
| **[`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md)** | High-level system architecture, Tauri vs. Web runtime, data flows, launcher & packaging |
| **[`docs/AI_AND_RAG_PIPELINE.md`](./docs/AI_AND_RAG_PIPELINE.md)** | Indexing, Hybrid RRF retrieval, 5-tier context assembly, budgeting, intent routing, modes & 41 tools |
| **[`docs/PROVIDERS_AND_MODELS.md`](./docs/PROVIDERS_AND_MODELS.md)** | Local Ollama setup, Cloud APIs, encrypted vault, model discovery, failover & quota tracking |
| **[`docs/DATA_AND_STORAGE.md`](./docs/DATA_AND_STORAGE.md)** | Filesystem adapters, PathGuard, conflict recovery, Trash & full 11-table SQLite WAL + FTS5 schema |
| **[`docs/FRONTEND_AND_EDITOR.md`](./docs/FRONTEND_AND_EDITOR.md)** | Lexical editor, Canonical AST & 5 format adapters, diff UI, 14 Zustand stores, settings & shortcuts |
| **[`docs/API_REFERENCE.md`](./docs/API_REFERENCE.md)** | Complete reference for all 54 FastAPI endpoints, SSE streaming events & runtime settings bounds |
| **[`docs/DEVELOPMENT_AND_TESTING.md`](./docs/DEVELOPMENT_AND_TESTING.md)** | Environment variables, local dev workflows, test suites, production builds & extension guides |
