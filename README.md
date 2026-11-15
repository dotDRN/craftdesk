# Local AI Writing Studio

> **A privacy-first, filesystem-native writing IDE where AI acts as an editorial proposal engine, not an author.**

---

## Overview

**Local AI Writing Studio** is a desktop writing environment designed for fiction writers, novelists, and long-form creators who want intelligent editorial assistance without surrendering creative voice, privacy, or manuscript control.

Unlike conventional AI tools that silently alter text or operate inside proprietary cloud silos, Local AI Writing Studio adheres to the principle of **AI as a Proposal Engine**:
* **Filesystem-Native Single Source of Truth**: Your manuscript is simply a folder of Markdown/plain-text files on your hard drive. There is no cloud lock-in or proprietary database format.
* **Side-by-Side Proposal Workflow**: The AI produces proposals (diffs) that live outside your document. Nothing touches your manuscript until you explicitly review and accept it.
* **100% Local and Private**: Runs against local Large Language Models (LLMs) via [Ollama](https://ollama.com). Your drafts, notes, and story bibles never leave your machine.
* **Intentional Context Budgeting**: You choose exactly what context (chapters, character sheets, lore notes) the AI sees before generating suggestions.

---

## Tech Stack

| Component | Technology | Description |
| :--- | :--- | :--- |
| **Desktop Wrapper** | Tauri v2 (Rust) | Lightweight native desktop shell with direct OS file dialogs and filesystem integration. |
| **Frontend** | React 19, TypeScript, Vite | Modern single-page application built for speed and responsiveness. |
| **Editor** | Meta's Lexical (`@lexical/react`) | Extensible rich-text framework with clean Markdown import/export roundtripping. |
| **State & Styling** | Zustand, Tailwind CSS v4, Lucide Icons | Reactive state stores with atomic utility styling. |
| **Storage & Retrieval**| SQLite WAL, FTS5 BM25, Vector Embeddings | Local-first relational indexing, hybrid lexical/semantic search (RRF), and canon memory. |
| **Backend** | Python (>=3.14), FastAPI, Uvicorn | Asynchronous, lightweight API server managing AI providers, RAG assembler, and prompts. |
| **AI Gateway** | Ollama, HTTPX, Pydantic | Local streaming LLM inference, structured prompt assembly, and error resilience. |
| **Testing** | Vitest (Frontend), Pytest (Backend) | Comprehensive unit and integration test coverage. |

---

## Folder Structure

The repository is organized cleanly by system responsibility:

```
writing-ai/
├── backend/                  # FastAPI backend service
│   ├── ai/                   # AI prompt builder, context manager, and Ollama integration
│   ├── api/                  # API routes (AI endpoints, provider configurations)
│   ├── app/                  # Application factory, lifespan, and ASGI entry point (main.py)
│   ├── config/               # Settings management via Pydantic Settings
│   ├── database/             # SQLite connection and session management
│   ├── prompts/              # Backend copy of canonical prompt templates
│   ├── repositories/         # Database repositories for provider settings
│   ├── schemas/              # Pydantic schemas for request/response validation
│   ├── services/             # Core business logic services
│   └── tests/                # Pytest test suite for the backend
├── frontend/                 # React + TypeScript client
│   ├── src/
│   │   ├── api/              # HTTP and streaming clients for the backend API
│   │   ├── components/       # UI components (Editor, Toolbar, Sidebar, Diff Panels)
│   │   ├── core/             # Diffing algorithms, operations, and file adapters
│   │   ├── features/         # Specialized format handlers (Markdown, plain text)
│   │   └── stores/           # Zustand stores (chat, context, documents, UI state)
│   └── public/               # Static assets
├── docs/                     # Architectural documentation, ADRs, PRD, and design specs
├── prompts/                  # Canonical system prompts and task instructions (.md)
├── scripts/                  # Development automation scripts (PowerShell & Bash)
├── datasets/                 # Datasets, writing samples, and evaluation benchmarks
├── docker/                   # Container definitions and docker-compose configurations
├── experiments/              # AI experimentation notebooks and prompt prototypes
├── tests/                    # Top-level end-to-end and integration tests
├── .env.example              # Sample environment configuration template
└── README.md                 # Project documentation
```

---

## Prerequisites

Before running the application, ensure the following are installed:

1. **Python**: Version `3.14` or newer (or version compatible with project dependencies). Recommended: [`uv`](https://docs.astral.sh/uv/) or standard `venv`.
2. **Node.js**: Version `18.x` or `20.x+` with `npm`.
3. **Rust & Cargo**: Required for running and building the native desktop app via Tauri (`curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh` or install via [rustup.rs](https://rustup.rs) on Windows).
4. **Ollama**: Download and install [Ollama](https://ollama.com). Ensure the daemon is active locally (`http://localhost:11434`).
5. **Browser (Optional Fallback)**: A Chromium-based browser (Chrome, Edge, Brave) if you choose to run in Web Browser mode rather than the native desktop shell.

---

## How to Run the App

### 1. Launch Ollama & Pull Models

Make sure Ollama is active and pull the recommended generation model and semantic embedding model:

```bash
# Writing & chat model (e.g., qwen2.5 or qwen3)
ollama pull qwen3:8b

# Local semantic embeddings for Hybrid RAG search (274 MB)
ollama pull nomic-embed-text
```

---

### 2. Option A: Native Desktop App (Recommended)

Local AI Writing Studio runs as a native desktop application powered by **Tauri v2** with direct OS file dialogs and local filesystem access (no browser URL bar or sandbox prompts).

#### One-Click Launch (Windows):
Double-click `run-desktop.bat` in File Explorer, or run in PowerShell:
```powershell
.\run-desktop.ps1
```
*This launches the Python FastAPI backend in the background and opens the native **Writing Studio** desktop window.*

#### Manual Two-Terminal Launch:
If you prefer running services in separate terminal windows:

**Terminal 1 — Backend API:**
```powershell
cd backend
uv run uvicorn app.main:app --reload --port 8000
# or with standard venv:
# .\backend\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --app-dir backend --reload
```

**Terminal 2 — Native Tauri Window:**
```powershell
cd frontend
npm run tauri dev
```

#### Packaging a Standalone Desktop Binary / Installer (`.exe` / `.msi`):
To compile an optimized production desktop release for your device:
```bash
cd frontend
npm run tauri build
```
The compiled output will be generated in:
* **Standalone Executable:** `frontend/src-tauri/target/release/writing_studio.exe`
* **Windows Installer:** `frontend/src-tauri/target/release/bundle/msi/`

---

### 3. Option B: Web Browser Mode (Alternative)

If you prefer to run the application in a web browser tab:

#### Development Scripts:
- **Windows (PowerShell):** `.\scripts\dev.ps1`
- **Linux / macOS (Bash):** `./scripts/dev.sh`

#### Manual Steps:
1. Start backend:
   ```bash
   cd backend && uv run uvicorn app.main:app --reload --port 8000
   ```
2. Start frontend:
   ```bash
   cd frontend && npm run dev
   ```
3. Open `http://localhost:5173` in a Chromium-based browser. Interactive API documentation is available at `http://localhost:8000/docs`.

---

## Environment Configuration

Backend configuration can be customized via a `.env` file placed in the `backend/` directory or root folder:

```env
APP_NAME=Local AI Writing Studio
ENVIRONMENT=development
HOST=127.0.0.1
PORT=8000

# Ollama local inference endpoint
OLLAMA_URL=http://localhost:11434
MODEL_NAME=qwen3:8b

# Embedding model for semantic search (when enabled)
EMBEDDING_MODEL=nomic-embed-text

# Database configuration
DATABASE_URL=sqlite+aiosqlite:///./writing_studio.db
```

---

## Running Tests

### Backend Tests (Pytest)
```bash
cd backend
uv run pytest
```

### Frontend Tests (Vitest)
```bash
cd frontend
npm test
```

To run format adapter tests specifically:
```bash
cd frontend
npm run test:adapters
```

---

## Documentation & Architecture

For in-depth architectural design, decisions, and standards, explore the [`docs/`](./docs) folder:
* **[`docs/01_PROJECT_CONTEXT.md`](./docs/01_PROJECT_CONTEXT.md)**: Product mission, engineering philosophy, and design principles.
* **[`docs/02_ARCHITECTURE.md`](./docs/02_ARCHITECTURE.md)**: High-level architectural specification and component boundaries.
* **[`docs/ADR-001-FILESYSTEM_WORKSPACE.md`](./docs/ADR-001-FILESYSTEM_WORKSPACE.md)**: Architecture Decision Record for the filesystem-native workspace model.
* **[`docs/07_PROMPT_GUIDE.md`](./docs/07_PROMPT_GUIDE.md)**: Guidelines for prompt engineering, style definitions, and AI behavior.
