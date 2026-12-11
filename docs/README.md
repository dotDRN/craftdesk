# Documentation Hub — CraftDesk

Welcome to the technical and architectural documentation for **CraftDesk — Local-First Agentic Writing IDE**. Every document here reflects the current production architecture of the codebase across the Tauri/Rust desktop shell, React/Lexical frontend, FastAPI backend, Hybrid RAG engine, and SQLite/filesystem storage layer.

---

## Documentation Map

| Guide | Primary Topics | Audience |
| :--- | :--- | :--- |
| **[Architecture](./ARCHITECTURE.md)** | System boundaries, Tauri vs. Web runtime, document & AI request flows, `launch.mjs` & sidecar packaging | Everyone |
| **[AI & RAG Pipeline](./AI_AND_RAG_PIPELINE.md)** | Delta indexing, Structural Chunker, Hybrid FTS5 + Vector RRF, 5-tier context assembly, budgeting, 2-stage intent routing, chat modes, and 41 AI tools | AI / Backend Engineers |
| **[Providers & Models](./PROVIDERS_AND_MODELS.md)** | Local Ollama setup, Cloud providers (`OpenAI`, `Anthropic`, `Gemini`, `OpenRouter`, custom), PBKDF2/HMAC encrypted vault, failover chains, budgets & quotas | Writers & Backend Engineers |
| **[Data & Storage](./DATA_AND_STORAGE.md)** | Filesystem source-of-truth, `IFileSystemAdapter` (Tauri vs. Browser), `PathGuard`, conflict/crash recovery, Trash, and the 11-table SQLite WAL + FTS5 schema | Storage & Systems Engineers |
| **[Frontend & Editor](./FRONTEND_AND_EDITOR.md)** | App shell, 4 themes, Lexical editor, Canonical AST & 5 format adapters, word/hunk diff proposals, 14 Zustand stores, 11 Settings tabs & keyboard shortcuts | Frontend Engineers |
| **[API Reference](./API_REFERENCE.md)** | Full specification of all 54 FastAPI endpoints, SSE streaming events, `/api/context/extract`, and `/api/settings` validation bounds | API Consumers & Developers |
| **[Development & Testing](./DEVELOPMENT_AND_TESTING.md)** | Prerequisites, environment variables, unified launcher flags, running Pytest/Ruff/Vitest/Oxlint/Cargo, Windows `.msi` builds & extension guides | Contributors |

---

## Recommended Reading Paths

- **New User Setting Up the App & AI:**
  1. Start with the [root Quick Start](../README.md#quick-start) and [Setting Up AI](../README.md#setting-up-ai-local-ollama-vs-cloud-providers).
  2. Read [Providers & Models](./PROVIDERS_AND_MODELS.md) if configuring cloud APIs, custom OpenAI-compatible gateways, spending caps, or automatic failover.
  3. Check the Keyboard Shortcuts & Themes sections in [Frontend & Editor](./FRONTEND_AND_EDITOR.md).

- **Engineer Exploring the System Design:**
  1. [Architecture](./ARCHITECTURE.md) — understand the Desktop/Web split, IPC bridge, and core safety invariants.
  2. [Data & Storage](./DATA_AND_STORAGE.md) — understand why the local filesystem owns content while SQLite WAL + FTS5 indexes derived state.
  3. [AI & RAG Pipeline](./AI_AND_RAG_PIPELINE.md) — understand retrieval, strict token budgeting, tool gating, and proposal diffs.

- **Contributor Making Code Changes:**
  1. [Development & Testing](./DEVELOPMENT_AND_TESTING.md) — set up dev commands, tests, linters, and extension hooks.
  2. [API Reference](./API_REFERENCE.md) & [Frontend & Editor](./FRONTEND_AND_EDITOR.md) — locate exact route contracts, stores, and adapters.
