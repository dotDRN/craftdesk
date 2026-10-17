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
| **Frontend** | React 19, TypeScript, Vite | Modern single-page application built for speed and responsiveness. |
| **Editor** | Meta's Lexical (`@lexical/react`) | Extensible rich-text framework with clean Markdown import/export roundtripping. |
| **State & Styling** | Zustand, Tailwind CSS v4, Lucide Icons | Reactive state stores with atomic utility styling. |
| **Storage & API** | File System Access API, IndexedDB | Direct local file handle management and crash-resilient draft recovery. |
| **Backend** | Python (>=3.14), FastAPI, Uvicorn | Asynchronous, lightweight API server managing AI providers and prompts. |
| **Database** | SQLite + SQLAlchemy (`aiosqlite`) | Local metadata storage for application preferences and provider configs. |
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

1. **Python**: Version `3.14` or newer (or version compatible with project dependencies). Recommended: [`uv`](https://docs.astral.sh/uv/) for fast Python packaging.
2. **Node.js**: Version `18.x` or `20.x+` with `npm`.
3. **Ollama**: Download and install [Ollama](https://ollama.com). Ensure the Ollama daemon is running locally (`http://localhost:11434`).
4. **Browser**: A Chromium-based browser (Google Chrome, Microsoft Edge, Brave, Opera) is recommended for full support of the [File System Access API](https://developer.mozilla.org/en-US/docs/Web/API/File_System_API).

---

## How to Run the App

### 1. Launch Ollama & Pull a Model

Make sure Ollama is active and pull your desired writing model:

```bash
# Pull your preferred model (e.g., qwen2.5 or qwen3)
ollama pull qwen3:8b
# or
ollama pull qwen2.5:7b
```

---

### 2. Quick Start (Development Scripts)

Convenient one-step development scripts are provided in the `scripts/` folder to launch both backend and frontend simultaneously:

#### On Windows (PowerShell):
```powershell
.\scripts\dev.ps1
```

#### On Linux / macOS (Bash):
```bash
chmod +x ./scripts/dev.sh
./scripts/dev.sh
```

These scripts start:
* **Backend API**: `http://localhost:8000`
* **Frontend Web App**: `http://localhost:5173`

---

### 3. Manual Step-by-Step Setup

If you prefer running each service independently:

#### A. Backend Setup

```bash
cd backend

# 1. (Optional) Create environment file if custom settings are needed
cp .env.example .env    # On Windows: copy .env.example .env

# 2. Install dependencies using uv (recommended):
uv sync

# Or using standard pip in a virtual environment:
# python -m venv .venv
# source .venv/bin/activate  # Windows: .venv\Scripts\activate
# pip install -e .

# 3. Start the FastAPI development server:
uv run uvicorn app.main:app --reload --port 8000
```

The backend API will be available at `http://localhost:8000` (interactive API documentation at `http://localhost:8000/docs`).

#### B. Frontend Setup

In a separate terminal window:

```bash
cd frontend

# 1. Install dependencies:
npm install

# 2. Start the Vite development server:
npm run dev
```

Open your browser and navigate to `http://localhost:5173`.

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
