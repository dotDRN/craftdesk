# Target Architecture & System Design

**Project:** Local AI Writing Studio  
**Version:** 2.0 (Authoritative)  
**Date:** 2026-10-14  

---

## 1. Non-Negotiable Architectural Principles

1. **The user's local filesystem is the sole source of truth for manuscript content.**  
   Manuscript text (`.md`, `.txt`) lives exclusively in the user's workspace folder on their local disk. SQLite stores application configuration and metadata only. The backend never stores manuscript content or acts as a shadow database.
2. **AI proposes; the writer disposes.**  
   The AI generates reviewable *proposals* that live outside the manuscript. The application never modifies text automatically. Every AI edit requires an explicit user "Accept" action.
3. **Atomic and safe editor transactions.**  
   Accepting an AI proposal updates the editor in a single transaction that can be undone with a single `Undo` command. If the user edits the underlying text while generation is running, the proposal is marked stale and cannot be applied blindly.
4. **Local-first and privacy by default.**  
   The application runs completely offline using local inference (Ollama or local OpenAI-compatible servers). Zero telemetry. No network egress occurs unless the user explicitly configures a remote provider and gives informed consent.
5. **Deterministic code surrounds every AI call.**  
   Selection capture, context budgeting, prompt assembly, output validation, diffing, and editor mutations are handled by ordinary software code, not models.
6. **No agents in the MVP.**  
   The system uses single-call LLM invocations with task-specific prompt templates and streaming responses. It does not use autonomous agent loops, tool-calling chains, or multi-agent societies.

---

## 2. Document Authority Table

When repository documents conflict, the following precedence order is absolute:

| Priority | Document | Authority Scope | Notes |
|---|---|---|---|
| **1 (Highest)** | `docs/ADR-001-FILESYSTEM_WORKSPACE.md` | Persistence & Data Architecture | Establishes filesystem-backed workspace. Replaces database-backed document schemas. |
| **2** | `Local AI Writing Studio — Architectural Concept.md` | Product Identity & Interaction Model | Authoritative design rationale: AI as proposal engine, no agents, fixed cited pipelines. |
| **3** | `docs/PRD.md` (Sections 1–25) | Product Scope & Functional Requirements | Defines MVP scope and user workflows. |
| **4** | `docs/07_PROMPT_GUIDE.md` | Prompt Engineering & Templates | Templates must be versioned Markdown files with `{{var}}` placeholders outside Python code. |
| **5 (Supporting)**| `docs/04_DATA_ARCHITECTURE.md` (v2.0) | Data Layer Boundaries | Reflects three-tier model: Filesystem, SQLite, IndexedDB. |
| **6 (Supporting)**| `docs/05_API_DESIGN.md` | REST & SSE Contracts | Requires updating to omit deleted document routes and include `/api/ai/*`. |
| **7 (Superseded)**| `docs/02_ARCHITECTURE.md`, `08_ROADMAP.md`, `03_FEATURES.md` | Legacy Architecture | References to Next.js, PostgreSQL, Qdrant, and early agents are officially superseded. |

---

## 3. Subsystem Responsibilities

```mermaid
flowchart TD
    subgraph FrontendApp ["Frontend Application (Browser / Chromium)"]
        UI_Explorer["Workspace File Explorer\n(Recursive Tree, CRUD)"]
        UI_Editor["Lexical Rich Text Editor\n(Formatting, Typing)"]
        UI_Proposal["Proposal & Diff Engine\n(Word-level diff, Accept/Reject)"]
        UI_Context["Context Manifest Inspector\n(Attached files, token estimates)"]
        UI_Chat["AI Workspace (Chat)\n(Conversational Brainstorming)"]
        
        Store_Workspace["useWorkspaceStore\n(Directory & File Handles)"]
        Store_Proposal["useProposalStore\n(Active Proposal State Machine)"]
        Store_Context["useContextStore\n(Explicit Context Attachments)"]
        
        Adapter_Format["Format Registry & Adapters\n(Markdown <-> CanonicalDocument AST)"]
        FSA_IO["File System Access API\n(showDirectoryPicker, createWritable)"]
    end

    subgraph UserStorage ["Host Filesystem"]
        DiskFiles["Workspace Folder\n(*.md, *.txt files)"]
    end

    subgraph BackendAPI ["FastAPI Local Service (Port 8000)"]
        Route_Providers["/api/providers\n(Provider Configuration)"]
        Route_AI["/api/ai/rewrite & /api/ai/chat\n(SSE Streaming Endpoints)"]
        
        Svc_AIService["AIService\n(Provider Lifecycle & Streaming)"]
        Svc_PromptBuilder["PromptBuilder\n(Markdown Template Interpolation)"]
        
        Prov_Ollama["OllamaProvider\n(Local http://localhost:11434)"]
        Prov_OpenAI["OpenAICompatibleProvider\n(Local or Remote Endpoints)"]
        
        DB_SQLite[("SQLite app.db\n(ai_providers table only)")]
    end

    %% Storage Connections
    Store_Workspace --> FSA_IO
    FSA_IO <--> DiskFiles
    UI_Editor <--> Adapter_Format
    Adapter_Format <--> Store_Workspace

    %% Proposal Flow
    UI_Editor -->|1. Capture Selection| Store_Proposal
    Store_Context -->|2. Assemble Context| Store_Proposal
    Store_Proposal -->|3. POST SSE Request| Route_AI
    Route_AI --> Svc_AIService
    Svc_AIService --> Svc_PromptBuilder
    Svc_AIService --> Prov_Ollama
    Svc_AIService --> Prov_OpenAI
    Route_AI -->>|4. Stream Tokens| Store_Proposal
    Store_Proposal -->|5. Render Diff| UI_Proposal
    UI_Proposal -->|6. Atomic Accept| UI_Editor
    UI_Editor -->|7. Debounced Autosave| Store_Workspace

    %% Provider Config
    Route_Providers <--> DB_SQLite
```

### 3.1 Frontend Responsibilities
The browser application owns the interactive user experience and all manuscript content:
- **Filesystem Workspace:** Handles directory selection via `showDirectoryPicker()`, recursive tree enumeration, file and folder CRUD, and IndexedDB persistence.
- **Document Editing:** Manages active tabs, editor state via Lexical, and bidirectional AST conversions via `CanonicalDocument` format adapters.
- **File Integrity:** Implements last-modified timestamp checks before writing, dirty-state tracking, debounced autosave, and conflict detection.
- **Selection Capture:** Extracts selected text, surrounding paragraph context, and immutable snapshot buffers.
- **Proposal Review:** Renders streamed LLM proposals into a dedicated review panel with deterministic word-level diffs and explicit "Accept", "Reject", and "Edit" controls.
- **Safe Mutation:** Applies accepted proposals as a single transactional editor update.

### 3.2 Backend Responsibilities
The FastAPI service is a stateless execution gateway for AI operations:
- **Provider Management:** Stores and validates provider configurations in SQLite (`app.db`), securely omitting API keys from client responses.
- **Prompt Assembly:** Discovers versioned `.md` prompt templates and interpolates variables deterministically.
- **Context Budgeting:** Validates request payload sizes against the model's context window.
- **Streaming Execution:** Dispatches prompts to Ollama or OpenAI-compatible endpoints via HTTPX and streams responses via Server-Sent Events (SSE).
- **Error Normalization:** Maps connection failures, timeouts, and model errors to predictable, machine-readable error codes.

---

## 4. The AI Editing Lifecycle

Every contextual AI edit must strictly follow this sequential lifecycle:

```text
[Writer Selects Text in Editor]
       │
       ▼
[Capture Selection Snapshot] ────────► Records { text, nodeKeys, offsets, surroundingWindow, timestamp }
       │
       ▼
[Assemble Context Manifest]  ────────► Gathers explicitly attached files & local window; calculates budget
       │
       ▼
[Dispatch Streaming Request] ────────► POST /api/ai/rewrite (SSE)
       │
       ▼
[Receive Proposal Stream]    ────────► Tokens render in Proposal Panel only; manuscript remains untouched
       │
       ▼
[Generate Deterministic Diff] ───────► Word-level diff computed against original selection snapshot
       │
       ▼
[Writer Decision Point]
       ├── Reject  ──────────────────► Proposal discarded; manuscript unchanged
       ├── Cancel  ──────────────────► In-flight stream aborted via AbortController
       └── Accept  ──────────────────► Validate snapshot == current editor text at anchor
                                             │
                                             ├─ If modified: Disable Accept ("Selection changed"); offer re-run
                                             └─ If identical: Apply atomic editor transaction -> Trigger Autosave
```

---

## 5. File Integrity Contract

1. **Write Only on Dirty Edits:** Opening, reading, or navigating files must never rewrite the file to disk.
2. **Byte-Stable Round-Trip Fidelity:** Standard Markdown formatting (headings, lists, bold, italics, blockquotes, code blocks) must round-trip through Lexical without unexpected normalizations or content loss.
3. **Pre-Save Timestamp Validation:** Compare disk `lastModified` against buffer load time before writing. If external modifications occurred while the buffer is clean, reload silently; if the buffer is dirty, present a conflict resolution modal (Keep Mine vs. Take Disk vs. Save Copy).
4. **Offline Resilience:** If the backend is offline or crashes, document editing, local file browsing, and disk autosave continue operating completely uninterrupted.

---

## 6. Deferred Capabilities (Out of Scope for MVP)

The following capabilities are explicitly deferred and must not be implemented during MVP milestones:
- Multi-agent orchestration, agent loops, or autonomous manuscript browsing.
- Semantic retrieval, vector databases (Qdrant), document chunking, and embeddings (Milestone 4+).
- PostgreSQL migrations or cloud database hosting.
- Desktop application packaging (Electron / Tauri) until the web IDE is stable.
- DOCX, PDF, or binary document format editing.
- Automatic full-manuscript background context injection.
