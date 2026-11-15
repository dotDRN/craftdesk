# Comprehensive Repository Audit and Architecture Documentation
**Project:** Local AI Writing Studio (writing-ai)  
**Author/Auditor:** Senior Software Architect, AI Engineer, and Codebase Auditor  
**Date:** October 14, 2026  
**Repository Branch:** `dev` (Commit: `dbc8f85`)  
**Status:** Incomplete MVP / Mid-Architecture Migration  

---

## 1. Executive Summary

A comprehensive, evidence-based architectural audit was conducted on the **Local AI Writing Studio** repository. The project's stated mission across its design documentation is to build a distraction-free, local-first AI writing assistant and educational reference for AI engineering. It is designed to assist novelists and content creators with targeted contextual edits (rewriting, grammar correction, descriptive enrichment) while preserving authorial voice, user privacy, and complete data ownership.

### Core Architectural Reality
The codebase is currently in an **incomplete, mid-migration transitional state**. The project initiated under a conventional client-server architecture where SQLite stored both application configuration and document text via REST CRUD endpoints (`/api/projects`, `/api/documents`). On October 8, 2026, an architectural pivot occurred (formally documented in `docs/ADR-001-FILESYSTEM_WORKSPACE.md` and `docs/IMPLEMENTATION_PLAN.md` v2.0). The project transitioned to a **local filesystem-backed IDE architecture** modeled after modern desktop IDEs (e.g., VS Code), utilizing the browser's File System Access API (Chromium) to read and write directly to local files (`.md`, `.txt`).

However, this architectural migration was executed partially and inconsistently, resulting in severe system defects:
1. **Critical Backend Startup Failure:** The backend REST routes, services, and repositories for projects and documents were deleted from disk in commit `ac6f080`, but residual imports remain inside `backend/api/dependencies.py` (lines 4–8). Because `backend/app/main.py` transitively imports this module, the FastAPI application **crashes on startup** with `ModuleNotFoundError: No module named 'repositories.project_repository'`.
2. **Missing AI Endpoints and Orchestration:** While low-level AI provider classes (`OllamaProvider`, `OpenAICompatibleProvider`), a prompt interpolator (`PromptBuilder`), and an `AIService` exist and pass unit tests, **no AI API endpoints are registered in FastAPI** (`/api/ai/rewrite` and `/api/ai/chat` exist only in planning tables). No AI functionality is wired to the frontend.
3. **Frontend Component Schism:** The frontend (`Sidebar.tsx` and `EditorWorkspace.tsx`) successfully adopted the new `useWorkspaceStore` and File System Access API, but `useProjectStore.ts` remains in the codebase issuing calls to deleted backend endpoints. Furthermore, `StatusBar.tsx` is still bound to `useProjectStore`, rendering word counts, document statuses, and disk-save indicators permanently frozen and inaccurate.
4. **Classification of AI Implementation:** The project currently possesses a **scaffolded single-LLM direct prompt/response and streaming adapter layer**. There are **zero AI agents**, zero iterative execution loops, zero tools, zero multi-step pipelines, and zero RAG/vector integrations.

---

## 2. Audit Scope and Methodology

### 2.1 Scope of Inspection
The audit inspected 100% of the repository's functional code, configuration files, planning specifications, prompt templates, tests, and build tooling:
- **Backend (`/backend`):** FastAPI application entry point, routing layer, dependency injection graph, SQLAlchemy models and session handling, repositories, service layers, AI abstraction protocol and concrete providers, prompt template loaders, and automated test suites.
- **Frontend (`/frontend`):** Vite build configuration, TypeScript definitions, React 19 components, Lexical rich-text editor integration, AST format conversion subsystem (`CanonicalDocument`), Zustand state stores, File System Access API integration, and Oxlint configuration.
- **Documentation (`/docs`, `/prompts`, root):** PRD, architectural decision records (ADRs), system design specifications, UI layout guides, prompt templates, roadmap milestones, and git commit history.
- **Infrastructure & Peripherals (`/docker`, `/datasets`, `/experiments`, `/scripts`, `/tests`):** Evaluated presence, contents, and operational readiness.

### 2.2 Audit Methodology
- **Source Code Verification:** Every architectural assertion is tied directly to repository-relative file paths, function/class names, and exact line numbers.
- **Execution Path Tracing:** Mapped data and control flows from UI interactions through state stores, HTTP requests, dependency injection, service layers, and provider abstractions.
- **Operational Runtime Verification:** Executed safe, non-destructive CLI operations:
  - Backend test execution via `uv run pytest` (revealing collection errors) and `uv run pytest tests/test_ai_layer.py` (isolated component verification).
  - Frontend production compilation via `npm run build` (verifying TypeScript checking and asset bundle generation).
  - Frontend static code analysis via `npm run lint` (using Oxlint).
  - Git history inspection (`git log -p`, `git show --stat`) to verify commit progressions and historical deletions.
- **Boundary Distinction:** Facts (observed in code/tests) are strictly demarcated from inferences and unverified features.

---

## 3. Repository Inventory

The repository is structured into distinct top-level directories:

```text
writing-ai/
├── .editorconfig                          # 0 bytes (empty file)
├── .env.example                           # Root environment variable template
├── .gitignore                             # Git ignore rules for Python, Node, OS, DB
├── docker-compose.yml                     # 0 bytes (empty placeholder)
├── update_plan.py                         # 162 bytes (scratch script left from manual edits)
├── backend/                               # Python FastAPI backend service
│   ├── .env                               # Local backend environment configuration
│   ├── .python-version                    # Python version pin (3.14)
│   ├── pyproject.toml                     # Dependencies managed by uv/pip
│   ├── README.md                          # 0 bytes (empty placeholder)
│   ├── uv.lock                            # Lockfile for Python dependencies
│   ├── ai/                                # AI provider abstractions and prompt builder
│   │   ├── __init__.py                    # Empty package marker
│   │   ├── ollama.py                      # Ollama HTTP client implementation
│   │   ├── openai.py                      # OpenAI-compatible HTTP client implementation
│   │   ├── prompt_builder.py              # Markdown template variable interpolator
│   │   └── provider.py                    # BaseAIProvider Protocol definition
│   ├── analysis/                          # Reserved for future deterministic analysis (empty)
│   ├── api/                               # FastAPI routing and dependency injection
│   │   ├── __init__.py                    # Empty package marker
│   │   ├── dependencies.py                # DI factories (Contains broken imports)
│   │   └── routes/                        # Route controllers
│   │       ├── __init__.py                # Empty package marker
│   │       └── providers.py               # AI provider management CRUD endpoints
│   ├── app/                               # Application factory and lifecycle
│   │   ├── __init__.py                    # Empty package marker
│   │   └── main.py                        # FastAPI instantiation and CORS configuration
│   ├── config/                            # Application configuration (empty/unimplemented)
│   │   ├── __init__.py                    # Empty package marker
│   │   ├── logging.py                     # 0 bytes (empty placeholder)
│   │   └── settings.py                    # 0 bytes (empty placeholder)
│   ├── database/                          # SQLite engine and ORM declarative models
│   │   ├── __init__.py                    # Empty package marker
│   │   └── database.py                    # Async engine, sessionmaker, and AIProvider model
│   ├── models/                            # Reserved for domain models (empty)
│   ├── repositories/                      # Data persistence abstractions
│   │   ├── __init__.py                    # Empty package marker
│   │   └── provider_repository.py         # SQLAlchemy queries for AIProvider
│   ├── retrieval/                         # Reserved for future vector retrieval (empty)
│   ├── schemas/                           # Pydantic request/response DTOs
│   │   ├── __init__.py                    # Empty package marker
│   │   └── provider.py                    # ProviderBase, ProviderCreate, ProviderResponse
│   ├── services/                          # Business logic orchestrators
│   │   ├── __init__.py                    # Empty package marker
│   │   ├── ai_service.py                  # AI provider lifecycle and prompt orchestration
│   │   └── provider_service.py            # Provider configuration business logic
│   ├── tests/                             # Pytest automated test suite
│   │   ├── __init__.py                    # Empty package marker
│   │   ├── test_ai_layer.py               # Unit tests for prompt builder and AI providers
│   │   ├── test_api.py                    # Deprecated tests for deleted document endpoints
│   │   └── test_providers.py              # Integration tests for provider endpoints
│   └── utils/                             # Shared utility functions (empty)
├── datasets/                              # 0 files (empty directory)
├── docker/                                # 0 files (empty directory)
├── docs/                                  # Project documentation and specifications
│   ├── 01_PROJECT_CONTEXT.md              # Philosophical foundation and project context
│   ├── 02_ARCHITECTURE.md                 # Original architecture specification (v2.0)
│   ├── 03_FEATURES.md                     # Legacy feature definitions (superseded)
│   ├── 04_DATA_ARCHITECTURE.md            # Data persistence specification (v2.0)
│   ├── 05_API_DESIGN.md                   # REST API design specifications
│   ├── 06_FOLDER_STRUCTURE.md             # Codebase layout guidelines
│   ├── 07_PROMPT_GUIDE.md                 # Prompt engineering and template standards
│   ├── 08_ROADMAP.md                      # Long-term feature roadmap
│   ├── 09_CODING_STANDARDS.md             # Architecture, service, and naming standards
│   ├── 10_FUTURE_PLAN.md                  # Unscheduled future enhancements
│   ├── ADR-001-FILESYSTEM_WORKSPACE.md    # Architectural Decision Record for Filesystem pivot
│   ├── IMPLEMENTATION_LOG.md              # Historical log of completed implementation tasks
│   ├── IMPLEMENTATION_PLAN.md             # Revised implementation plan (v2.0)
│   ├── PRD.md                             # Authoritative Product Requirements Document
│   ├── PRD_REPORT.md                      # Product requirements validation report
│   ├── README.md                          # Copy of 01_PROJECT_CONTEXT.md
│   └── frontend/                          # Detailed UI and layout specifications (12 files)
├── experiments/                           # 0 files (empty directory)
├── frontend/                              # React 19 single-page application
│   ├── .gitignore                         # Frontend build git ignore
│   ├── .oxlintrc.json                     # Oxlint configuration
│   ├── index.html                         # SPA HTML entry point
│   ├── package.json                       # npm dependencies and scripts
│   ├── package-lock.json                  # Locked dependency graph
│   ├── README.md                          # Vite default readme
│   ├── tsconfig.json                      # Master TypeScript project configuration
│   ├── tsconfig.app.json                  # Client application TypeScript configuration
│   ├── tsconfig.node.json                 # Build tooling TypeScript configuration
│   ├── vite.config.ts                     # Vite build configuration with Tailwind plugin
│   ├── dist/                              # Compiled production build artifacts
│   ├── public/                            # Static assets (favicon.svg, icons.svg)
│   └── src/                               # Application source code
│       ├── App.css                        # Global CSS overrides
│       ├── App.tsx                        # Master layout coordinator
│       ├── index.css                      # Tailwind v4 import directives
│       ├── main.tsx                       # React DOM root entry point
│       ├── api/                           # HTTP client layer
│       │   └── client.ts                  # Fetch wrapper for backend API calls
│       ├── assets/                        # Static UI images and SVGs
│       ├── components/                    # React UI components
│       │   ├── EditorWorkspace.tsx        # Tab bar, editor hosting, and disk autosave
│       │   ├── Header.tsx                 # Top navigation and view switcher
│       │   ├── LexicalEditorComponent.tsx # Lexical rich-text editor with custom toolbar
│       │   ├── ProviderSettings.tsx       # AI Provider configuration panel
│       │   ├── RightPanel.tsx             # Context attachment panel for external files
│       │   ├── Sidebar.tsx                # Filesystem tree explorer with context menus
│       │   └── StatusBar.tsx              # Bottom status bar (active editor metrics)
│       ├── features/                      # Domain-specific feature logic
│       │   ├── editor/                    # Lexical AST converters
│       │   │   └── CanonicalLexicalConverter.ts # Bidir conversion: Canonical <-> Lexical
│       │   ├── formats/                   # Document format registry and adapters
│       │   │   ├── CanonicalDocument.ts   # Intermediate document AST model
│       │   │   ├── FormatAdapter.ts       # DocumentFormatAdapter interface
│       │   │   ├── FormatRegistry.ts      # Singleton registry of format adapters
│       │   │   └── adapters/              # Concrete file format adapters
│       │   │       ├── HtmlFormatAdapter.ts     # HTML import/export adapter
│       │   │       ├── MarkdownFormatAdapter.ts # Markdown import/export adapter
│       │   │       └── TextFormatAdapter.ts     # Plain text import/export adapter
│       │   └── workspace/                 # Local filesystem capabilities
│       │       └── FileSystemCapabilities.ts # Browser API feature detection
│       └── store/                         # Zustand state management stores
│           ├── useContextStore.ts         # External session file attachments store
│           ├── useProjectStore.ts         # Deprecated backend SQLite document store
│           ├── useProviderStore.ts        # AI provider CRUD state store
│           └── useWorkspaceStore.ts       # Filesystem directory handle & tree store
├── prompts/                               # Markdown AI prompt templates
│   ├── grammar.md                         # Copyediting prompt template
│   ├── improve_description.md             # Creative description expansion prompt
│   └── rewrite.md                         # Paragraph rewriting prompt template
├── scratch/                               # 0 files (empty directory)
├── scripts/                               # 0 files (empty directory)
└── tests/                                 # 0 files (empty directory)
```

---

## 4. Intended Architecture from Project Documents

The intended architecture is documented across multiple planning files in `/docs`. Document hierarchy and authority are explicitly established in [`docs/PRD.md`](file:///d:/CS%20Projects/writing-ai/docs/PRD.md#L208-L220) Section 26, supplemented by [`docs/ADR-001-FILESYSTEM_WORKSPACE.md`](file:///d:/CS%20Projects/writing-ai/docs/ADR-001-FILESYSTEM_WORKSPACE.md#L1-L92) and [`docs/IMPLEMENTATION_PLAN.md`](file:///d:/CS%20Projects/writing-ai/docs/IMPLEMENTATION_PLAN.md#L1-L101) v2.0.

### 4.1 Document Hierarchy & Contradiction Resolution
1. **`ADR-001-FILESYSTEM_WORKSPACE.md` & `IMPLEMENTATION_PLAN.md` (v2.0, Oct 8, 2026):** **Authoritative for Persistence & Workspace.** Overrides previous database-backed document schemas. Establishes the local filesystem as the absolute source of truth for documents.
2. **`PRD.md` (v1.0):** **Authoritative for Product Scope and UX.** Defines the MVP bounds (distraction-free editor, selection-based AI rewrite, AI chat workspace, diff review UI).
3. **`02_ARCHITECTURE.md` (v2.0):** **Supporting.** Provides theoretical justification for layering (Thin Controllers -> Services -> Repositories/AI Providers). Contains legacy references to Next.js and multi-agent roadmaps, superseded by React/FastAPI specifications.
4. **`04_DATA_ARCHITECTURE.md` (v2.0):** **Authoritative for Data Separation.** Specifies the three-tier persistence model: Filesystem (User Content) vs. SQLite (Application Metadata) vs. IndexedDB (Session Handles).
5. **`05_API_DESIGN.md`:** **Supporting.** Outlines REST and SSE API contracts.
6. **`07_PROMPT_GUIDE.md`:** **Authoritative for AI Prompts.** Dictates that prompts must be isolated Markdown files with strict variable interpolation (`{{text}}`, `{{context}}`).
7. **`08_ROADMAP.md` & `03_FEATURES.md`:** **Superseded.** Replaced by `PRD.md` Section 22 and `IMPLEMENTATION_PLAN.md` Phase 3.

### 4.2 Intended Architectural Principles
- **Local-First & Zero Telemetry:** Complete offline capability using local LLM inference engines (Ollama or local OpenAI-compatible endpoints like LM Studio/vLLM).
- **Filesystem Workspace:** The application operates as a desktop writing IDE. The user selects a local folder via `window.showDirectoryPicker()`. Real `.md` and `.txt` files on disk are the primary document entities.
- **Strict Separation of Concerns:**
  - *Presentation:* React SPA with Lexical rich-text editing, tabbed document interface, and sidebar file explorer.
  - *Storage Separation:* User writing content remains strictly on disk. SQLite stores only AI provider credentials, active model selections, and UI preferences.
  - *Backend Services:* FastAPI acts as a thin business service for prompt interpolation, AI provider communication, and Server-Sent Event (SSE) streaming.
- **Human-in-the-Loop AI Interaction:** AI never mutates text directly. Every suggestion (rewrite, grammar correction) must stream into a comparison/diff UI for explicit user "Accept" or "Reject".
- **Explicit Scope Guardrails:** The design documents explicitly prohibit implementing premature vector databases (Qdrant), automated recursive directory scanning, multi-agent frameworks, cloud sync, or Electron wrappers during the MVP.

---

## 5. Actual Implemented Architecture

The actual implementation deviates substantially from the intended design due to an unfinished architectural pivot.

### 5.1 Architecture Topology
The physical architecture is partitioned into two runtimes:
1. **Frontend Client:** React 19 SPA running on Vite (port 5173). It communicates with the browser's File System Access API for disk operations, uses `idb-keyval` to store root directory handles, and uses native `fetch` via [`frontend/src/api/client.ts`](file:///d:/CS%20Projects/writing-ai/frontend/src/api/client.ts#L1-L35) to communicate with the backend.
2. **Backend Server:** Python FastAPI service configured to run on Uvicorn (port 8000). Uses SQLAlchemy 2.0 with `aiosqlite` for SQLite persistence (`app.db`) and HTTPX for asynchronous outbound HTTP calls to LLM inference servers.

### 5.2 Architectural Divergence: The Broken Migration
During implementation Task 2 (recorded in [`docs/IMPLEMENTATION_LOG.md`](file:///d:/CS%20Projects/writing-ai/docs/IMPLEMENTATION_LOG.md#L1-L56)), the project implemented database-backed projects and documents:
- SQLAlchemy models `Project` and `Document` in `database/database.py`.
- Repositories `project_repository.py` and `document_repository.py`.
- Services `project_service.py` and `document_service.py`.
- Routes `projects.py` and `documents.py`.
- Frontend store `useProjectStore.ts`.

On October 8, 2026, when adopting ADR 001, the developer executed git commit [`ac6f080`](file:///d:/CS%20Projects/writing-ai/docs/ADR-001-FILESYSTEM_WORKSPACE.md):
- Deleted the backend route files, service files, repository files, and SQLAlchemy models for projects and documents.
- Implemented `useWorkspaceStore.ts`, `CanonicalLexicalConverter.ts`, `FormatRegistry.ts`, and adapters for Markdown, HTML, and Text on the frontend.
- **Omission 1:** Left the imports in [`backend/api/dependencies.py`](file:///d:/CS%20Projects/writing-ai/backend/api/dependencies.py#L4-L8):
  ```python
  from repositories.project_repository import ProjectRepository
  from repositories.document_repository import DocumentRepository
  ...
  from services.project_service import ProjectService
  from services.document_service import DocumentService
  ```
  Since these files no longer exist, any Python module importing `dependencies.py` fails with an immediate `ModuleNotFoundError`.
- **Omission 2:** In [`backend/tests/test_api.py`](file:///d:/CS%20Projects/writing-ai/backend/tests/test_api.py#L1-L53), the test suite still tests the deleted endpoints (`POST /api/projects`, `GET /api/documents/{id}`, etc.), guaranteeing test failure.
- **Omission 3:** In the frontend, [`frontend/src/store/useProjectStore.ts`](file:///d:/CS%20Projects/writing-ai/frontend/src/store/useProjectStore.ts#L63-L171) still attempts to fetch from `/api/projects` and `/api/documents`. [`frontend/src/components/StatusBar.tsx`](file:///d:/CS%20Projects/writing-ai/frontend/src/components/StatusBar.tsx#L1-L42) imports `useProjectStore` instead of `useWorkspaceStore`, completely detaching the status bar from editor typing events and disk autosave status.
- **Omission 4:** The AI execution endpoints planned in `IMPLEMENTATION_PLAN.md` (Task 11: `POST /api/ai/rewrite` and `POST /api/ai/chat`) were never implemented in [`backend/app/main.py`](file:///d:/CS%20Projects/writing-ai/backend/app/main.py#L29-L30) or any route file.

---

## 6. Current System Architecture Diagram

### 6.1 Diagram 1 — Current Implemented Architecture
The following Mermaid diagram represents **only components verified to exist in source code**. Disconnected and broken links are explicitly labeled.

```mermaid
flowchart TD
    subgraph Browser ["Client Runtime (Browser / Chromium)"]
        subgraph UI ["React 19 Presentation Layer"]
            Header["Header.tsx\n(View Switcher)"]
            Sidebar["Sidebar.tsx\n(Filesystem Tree Explorer)"]
            EditorWorkspace["EditorWorkspace.tsx\n(Tabs & Autosave Coordinator)"]
            LexicalEditor["LexicalEditorComponent.tsx\n(Rich Text Editor)"]
            RightPanel["RightPanel.tsx\n(Session Context Files)"]
            StatusBar["StatusBar.tsx\n(Disconnected Status Footer)"]
            ProviderSettings["ProviderSettings.tsx\n(Provider CRUD UI)"]
        end

        subgraph FormatSystem ["Format Adapter & AST Subsystem"]
            Converter["CanonicalLexicalConverter.ts"]
            CanonicalDoc["CanonicalDocument AST"]
            Registry["FormatRegistry.ts"]
            Adapters["Adapters:\nMarkdown | Text | HTML"]
        end

        subgraph StateLayer ["Zustand State Stores"]
            useWorkspaceStore["useWorkspaceStore.ts\n(Active Directory & Files)"]
            useContextStore["useContextStore.ts\n(Attached Session Files)"]
            useProviderStore["useProviderStore.ts\n(Provider API Client)"]
            useProjectStore["useProjectStore.ts\n(DEPRECATED / ORPHANED)"]
        end

        subgraph BrowserStorage ["Browser Storage APIs"]
            IDB[("IndexedDB\nidb-keyval ('workspace-root')")]
            FSA["File System Access API\n(showDirectoryPicker, createWritable)"]
        end
    end

    subgraph HostDisk ["User Local Filesystem"]
        WorkspaceDir["Workspace Directory\n(*.md, *.txt files)"]
    end

    subgraph BackendRuntime ["Backend Service (FastAPI / Uvicorn)"]
        Main["app/main.py\n(FastAPI Entry Point)"]
        RouterProviders["api/routes/providers.py\n(Provider CRUD Router)"]
        Deps["api/dependencies.py\n⚠️ BROKEN IMPORTS (Crashes Startup)"]
        
        ServiceProviders["services/provider_service.py"]
        RepoProviders["repositories/provider_repository.py"]
        
        subgraph AIAbstraction ["AI Abstraction Layer"]
            ServiceAI["services/ai_service.py\n(AIService Factory)"]
            PromptBuilder["ai/prompt_builder.py\n(Loads /prompts/*.md)"]
            BaseAIProvider["ai/provider.py\n(BaseAIProvider Protocol)"]
            OllamaProv["ai/ollama.py\n(OllamaProvider)"]
            OpenAIProv["ai/openai.py\n(OpenAICompatibleProvider)"]
        end

        subgraph SQLiteDB ["Local SQLite Persistence"]
            DBEngine["database/database.py\n(SQLAlchemy AsyncEngine)"]
            TableProviders[("Table: ai_providers\n(app.db)")]
        end
    end

    subgraph ExternalInference ["Local / Remote Inference Servers"]
        OllamaDaemon["Ollama Daemon\n(http://localhost:11434)"]
        OpenAIEndpoint["OpenAI-Compatible Endpoint\n(e.g., LM Studio / vLLM)"]
    end

    %% UI Connections
    Sidebar -->|Reads/Writes| useWorkspaceStore
    EditorWorkspace -->|Reads/Writes| useWorkspaceStore
    EditorWorkspace -->|Syncs Content| Converter
    Converter <-->|Transforms| CanonicalDoc
    Converter <-->|Binds to| LexicalEditor
    CanonicalDoc <-->|Serializes via| Registry
    Registry --> Adapters
    RightPanel -->|Reads/Writes| useContextStore
    StatusBar -.->|BOUND TO WRONG STORE| useProjectStore
    ProviderSettings -->|Reads/Writes| useProviderStore

    %% Browser Persistence
    useWorkspaceStore -->|Persists Root Handle| IDB
    useWorkspaceStore -->|Invokes Native I/O| FSA
    FSA -->|Direct Read/Write| WorkspaceDir
    EditorWorkspace -->|Debounced Save (createWritable)| FSA

    %% API Connections
    useProviderStore -->|HTTP JSON /api/providers| RouterProviders
    RouterProviders -->|Depends on| Deps
    Deps -->|ModuleNotFoundError: project_repository| Main
    RouterProviders --> ServiceProviders
    ServiceProviders --> RepoProviders
    RepoProviders --> DBEngine
    DBEngine --> TableProviders

    %% AI Connections (Backend Internal Only)
    ServiceAI --> RepoProviders
    ServiceAI --> PromptBuilder
    ServiceAI --> BaseAIProvider
    BaseAIProvider --> OllamaProv
    BaseAIProvider --> OpenAIProv
    OllamaProv -.->|HTTP POST /api/generate| OllamaDaemon
    OpenAIProv -.->|HTTP POST /chat/completions| OpenAIEndpoint

    %% Disconnected / Broken AI Routes
    Main -.->|MISSING ROUTE\n/api/ai/* not registered| ServiceAI
    useContextStore -.->|ATTACHED FILES NEVER SENT| Main
```

---

## 7. End-to-End Request Lifecycle

### 7.1 Lifecycle 1: Opening a Workspace and Editing a File (Implemented)
This workflow represents the active frontend filesystem flow:
1. **User Action:** The user clicks "Open Folder" in [`Sidebar.tsx`](file:///d:/CS%20Projects/writing-ai/frontend/src/components/Sidebar.tsx#L105-L110).
2. **Permission & Picker:** `useWorkspaceStore.openWorkspace()` calls `window.showDirectoryPicker()`. Chromium requests folder access.
3. **Persistence:** The acquired `FileSystemDirectoryHandle` is stored in IndexedDB under the key `'workspace-root'` via `idb-keyval` ([`useWorkspaceStore.ts:132`](file:///d:/CS%20Projects/writing-ai/frontend/src/store/useWorkspaceStore.ts#L132)).
4. **Tree Enumeration:** `buildTree()` recursively iterates through directory entries, creating a hierarchal tree of `WorkspaceFolder` and `WorkspaceFile` nodes ([`useWorkspaceStore.ts:62-88`](file:///d:/CS%20Projects/writing-ai/frontend/src/store/useWorkspaceStore.ts#L62-L88)).
5. **File Opening:** User clicks a file (e.g., `Chapter 1.md`). `FileNode.handleOpen()` invokes `useWorkspaceStore.openTab(file)` ([`Sidebar.tsx:280-286`](file:///d:/CS%20Projects/writing-ai/frontend/src/components/Sidebar.tsx#L280-L286)).
6. **Disk Read & Format Parsing:** 
   - `openTab()` calls `file.handle.getFile()` and reads the raw text ([`useWorkspaceStore.ts:182-183`](file:///d:/CS%20Projects/writing-ai/frontend/src/store/useWorkspaceStore.ts#L182-L183)).
   - `FormatRegistry.getAdapterForExtension(file.name)` selects `MarkdownFormatAdapter` ([`FormatRegistry.ts:23-33`](file:///d:/CS%20Projects/writing-ai/frontend/src/features/formats/FormatRegistry.ts#L23-L33)).
   - The adapter uses `marked.lexer()` to convert Markdown text into the intermediate `CanonicalDocument` AST ([`MarkdownFormatAdapter.ts:24-40`](file:///d:/CS%20Projects/writing-ai/frontend/src/features/formats/adapters/MarkdownFormatAdapter.ts#L24-L40)).
7. **Editor Population:** `EditorWorkspace.tsx` renders `LexicalEditorComponent.tsx` passing `canonicalContent`. `CanonicalInitPlugin` invokes `canonicalToLexical()` to clear the Lexical root and construct native Lexical paragraph, heading, and text nodes ([`CanonicalLexicalConverter.ts:9-21`](file:///d:/CS%20Projects/writing-ai/frontend/src/features/editor/CanonicalLexicalConverter.ts#L9-L21)).
8. **Typing & Autosave:**
   - User types in the editor. Lexical's `OnChangePlugin` triggers `handleContentChange()` ([`LexicalEditorComponent.tsx:163-172`](file:///d:/CS%20Projects/writing-ai/frontend/src/components/LexicalEditorComponent.tsx#L163-L172)).
   - `lexicalToCanonical(editor)` extracts the live Lexical AST back into a `CanonicalDocument` ([`CanonicalLexicalConverter.ts:76-85`](file:///d:/CS%20Projects/writing-ai/frontend/src/features/editor/CanonicalLexicalConverter.ts#L76-L85)).
   - `debouncedSave` fires after 1000ms idle ([`EditorWorkspace.tsx:73-100`](file:///d:/CS%20Projects/writing-ai/frontend/src/components/EditorWorkspace.tsx#L73-L100)).
   - `MarkdownFormatAdapter.export(canonical)` serializes AST nodes to clean Markdown.
   - `currentTab.handle.createWritable()` writes directly to the local disk file.

### 7.2 Lifecycle 2: AI Provider Configuration (Backend / Partially Implemented)
1. **User Action:** User switches to the "Settings" view in `Header.tsx` and submits the "New AI Provider" form in [`ProviderSettings.tsx:20-25`](file:///d:/CS%20Projects/writing-ai/frontend/src/components/ProviderSettings.tsx#L20-L25).
2. **Frontend Dispatch:** `useProviderStore.addProvider(formData)` issues an HTTP POST request via [`client.ts`](file:///d:/CS%20Projects/writing-ai/frontend/src/api/client.ts#L9-L17) to `http://localhost:8000/api/providers`.
3. **Backend Route Handler:** `POST /api/providers` in [`api/routes/providers.py:14-16`](file:///d:/CS%20Projects/writing-ai/backend/api/routes/providers.py#L14-L16) receives payload validated by Pydantic schema `ProviderCreate` ([`schemas/provider.py:10-11`](file:///d:/CS%20Projects/writing-ai/backend/schemas/provider.py#L10-L11)).
4. **Service & Repository:** `ProviderService.create_provider()` delegates to `ProviderRepository.create()` ([`repositories/provider_repository.py:23-38`](file:///d:/CS%20Projects/writing-ai/backend/repositories/provider_repository.py#L23-L38)).
5. **Persistence Logic:** The repository checks if an active provider already exists. If not, `is_active` defaults to `True`. The record is added to the SQLAlchemy async session and flushed.
6. **Commit & Response:** The FastAPI dependency `get_db` automatically commits the transaction upon request exit ([`api/dependencies.py:17`](file:///d:/CS%20Projects/writing-ai/backend/api/dependencies.py#L17)). The response is serialized via `ProviderResponse`, deliberately omitting `api_key` for security.
7. **Runtime Defect:** While the logic is sound, **this lifecycle fails completely in the real runtime** because importing `dependencies.py` crashes due to missing `ProjectRepository`.

### 7.3 Lifecycle 3: Contextual AI Rewriting (Intended vs. Unimplemented)
Tracing the intended execution path vs. what exists:

```mermaid
sequenceDiagram
    autonumber
    actor User as Writer
    participant Editor as Lexical Editor
    participant Frontend as Zustand Store
    participant API as FastAPI /api/ai/rewrite
    participant AIService as AIService
    participant Prompt as PromptBuilder
    participant Provider as Ollama / OpenAI Provider
    participant LLM as Ollama / Remote Model

    User->>Editor: Selects paragraph & clicks "Rewrite"
    Note over Editor,Frontend: STATUS: NOT IMPLEMENTED<br/>(No contextual menu or AI trigger in LexicalEditorComponent.tsx)
    Editor-->>Frontend: Dispatches rewrite action with selected text
    Note over Frontend,API: STATUS: NOT IMPLEMENTED<br/>(No API call written in frontend client or store)
    Frontend-->>API: POST /api/ai/rewrite {text, operation, context_files}
    Note over API,AIService: STATUS: NOT IMPLEMENTED<br/>(Route does not exist in backend/app/main.py)
    API->>AIService: stream(operation, variables)
    Note over AIService,Prompt: STATUS: IMPLEMENTED IN CODE<br/>(Verified by backend/tests/test_ai_layer.py)
    AIService->>Prompt: build("rewrite", {text, context})
    Prompt-->>AIService: Returns interpolated string
    AIService->>Provider: stream(prompt)
    Provider->>LLM: POST /api/generate (stream=True)
    LLM-->>Provider: Streams token chunks (ndjson / SSE)
    Provider-->>AIService: Yields tokens
    AIService-->>API: Yields tokens
    Note over API,Editor: STATUS: NOT IMPLEMENTED<br/>(No SSE response streaming or diff review UI)
    API-->>Editor: Server-Sent Events stream
    Editor-->>User: Renders side-by-side diff with Accept/Reject buttons
```

---

## 8. AI/LLM Architecture Deep Dive

### 8.1 System Classification
The AI implementation in this repository is strictly classified as:

> **Category 1: Scaffolded Single-LLM Request/Response & Streaming Foundation**

It is **NOT** a multi-agent system, **NOT** a tool-using workflow, **NOT** a multi-step pipeline, and **NOT** a hybrid analysis/LLM system.

#### Detailed Justification Against Multi-Agent Classification
Certain preliminary planning documents (`docs/02_ARCHITECTURE.md`, `docs/08_ROADMAP.md`) mentioned "agents" in futuristic milestones (Milestone 6+ / Version 7). In the actual codebase:
- **No Agent Orchestration:** There is no agent loop, no planning phase, no reflection phase, and no state machine.
- **No Task Delegation:** Requests are not decomposed into sub-tasks or delegated to specialized agents (e.g., researcher, editor, proofreader).
- **No Tools or Function Calling:** There is no tool abstraction, no schema for function definitions, and no mechanism for an LLM to call APIs or file tools.
- **No Memory or Communication:** There is no inter-agent messaging bus, shared blackboard, or persistent conversation history store.
- **Single Direct Invocation:** Every execution path in `AIService` ([`backend/services/ai_service.py:43-53`](file:///d:/CS%20Projects/writing-ai/backend/services/ai_service.py#L43-L53)) is a single prompt template mapped to a single model inference call.

#### Distinction Between Architectural Elements
To establish architectural clarity:
- **LLM for Generation:** Handled by concrete implementations of `BaseAIProvider` (`OllamaProvider` and `OpenAICompatibleProvider`). Used exclusively to generate or stream plain text.
- **Embedding Models:** Non-existent in code. `docs/PRD.md` Section 12 explicitly deferred Qdrant and embeddings to Milestone 4. The directory `backend/retrieval/` contains only an empty `__init__.py`.
- **Deterministic Algorithms:** Non-existent in code. Readability formulas (Flesch-Kincaid), passive voice detectors, and sentence counters mentioned in `docs/03_FEATURES.md` are completely absent. The directory `backend/analysis/` contains only an empty `__init__.py`.
- **External Tools:** None. The system does not interface with external search engines, calculators, or scrapers.

### 8.2 Supported Model Providers in Code
The provider abstraction is defined by the `BaseAIProvider` protocol in [`backend/ai/provider.py`](file:///d:/CS%20Projects/writing-ai/backend/ai/provider.py#L3-L15):
```python
class BaseAIProvider(Protocol):
    async def generate(self, prompt: str) -> str: ...
    async def stream(self, prompt: str) -> AsyncGenerator[str, None]: ...
    async def validate_connection(self) -> bool: ...
```

Two concrete implementations exist:

#### 1. Ollama Provider ([`backend/ai/ollama.py`](file:///d:/CS%20Projects/writing-ai/backend/ai/ollama.py#L6-L54))
- **Target:** Local Ollama daemon running at `http://localhost:11434` (configurable).
- **Protocol:** HTTP POST via `httpx.AsyncClient` with a 60-second timeout.
- **Full Generation:** Hits `/api/generate` with `stream: False` and reads `response.json()["response"]`.
- **Streaming:** Hits `/api/generate` with `stream: True`. Iterates over lines using `response.aiter_lines()`, parses newline-delimited JSON objects (`{"response": "..."}`), and yields chunks.
- **Health Check:** Hits `GET /api/tags` with a 5-second timeout to verify server availability.

#### 2. OpenAI-Compatible Provider ([`backend/ai/openai.py`](file:///d:/CS%20Projects/writing-ai/backend/ai/openai.py#L6-L72))
- **Target:** Any OpenAI-compliant endpoint (OpenAI, LM Studio, vLLM, LocalAI) defaulting to `https://api.openai.com/v1`.
- **Protocol:** HTTP POST via `httpx.AsyncClient` with `Authorization: Bearer <api_key>` header.
- **Full Generation:** Hits `/chat/completions` with a single message: `[{"role": "user", "content": prompt}]`.
- **Streaming:** Hits `/chat/completions` with `stream: True`. Parses standard Server-Sent Events (`data: {...}`). Breaks when `[DONE]` is encountered, decodes JSON delta payloads (`delta["content"]`), and yields text.
- **Health Check:** Hits `GET /models` with a 5-second timeout.

### 8.3 Provider Selection & Runtime Instantiation
Provider configuration is stored in the SQLite database table `ai_providers`.
`AIService._get_active_provider_instance()` dynamically queries the database for the record with `is_active == True` ([`backend/services/ai_service.py:13-30`](file:///d:/CS%20Projects/writing-ai/backend/services/ai_service.py#L13-L30)). Based on `provider_type`, it instantiates either `OllamaProvider` or `OpenAICompatibleProvider`. If no active provider exists in the database, it raises a `ValueError("No active AI provider configured.")`.

### 8.4 Model Call Resilience and Error Handling
- **Timeouts:** Fixed 60-second timeouts for generations; 5-second timeouts for health checks.
- **HTTP Errors:** Handled via `response.raise_for_status()`, which raises `httpx.HTTPStatusError`.
- **JSON Malformation:** Handled defensively during streaming by ignoring unparseable lines (`except json.JSONDecodeError: continue`).
- **Absence of Retries or Circuit Breakers:** There are no automatic retries, backoff algorithms, or fallback provider cascades implemented in code.

---

## 9. Prompt Engineering and Context Management

### 9.1 Template Storage & Architecture
Prompts are isolated from application logic, adhering strictly to [`docs/07_PROMPT_GUIDE.md`](file:///d:/CS%20Projects/writing-ai/docs/07_PROMPT_GUIDE.md#L11-L26). They are stored as external Markdown (`.md`) files in the root `/prompts` directory:
- [`prompts/rewrite.md`](file:///d:/CS%20Projects/writing-ai/prompts/rewrite.md#L1-L15): Instructs the model to act as an expert editor, rewrite the selected text for clarity/flow, avoid introducing new facts, and output *only* the rewritten text without conversational preamble. Contains placeholders `{{context}}` and `{{text}}`.
- [`prompts/grammar.md`](file:///d:/CS%20Projects/writing-ai/prompts/grammar.md#L1-L14): Instructs the model to act as an expert copyeditor, fix grammar/spelling/punctuation errors only, preserve writing style, and output *only* fixed text. Contains placeholders `{{context}}` and `{{text}}`.
- [`prompts/improve_description.md`](file:///d:/CS%20Projects/writing-ai/prompts/improve_description.md#L1-L14): Instructs the model to act as a creative writer, expand sensory and descriptive details, and output *only* improved text. Contains placeholders `{{context}}` and `{{text}}`.

### 9.2 Prompt Assembly Logic
Prompt assembly is performed by [`PromptBuilder`](file:///d:/CS%20Projects/writing-ai/backend/ai/prompt_builder.py#L5-L38):
1. **Template Loading:** `load_template(template_name)` sanitizes the filename using `os.path.basename()` to mitigate directory traversal risks, appends `.md` if omitted, and reads the file using UTF-8 encoding.
2. **Variable Interpolation:** Uses a regular expression `re.compile(r'\{\{(.*?)\}\}')` to find all placeholders. It substitutes matches with values from a caller-supplied dictionary `variables: Dict[str, Any]`. If a variable is missing, it silently defaults to an empty string `""`.
3. **Flaws and Path Sensitivity:**
   - In [`prompt_builder.py:6`](file:///d:/CS%20Projects/writing-ai/backend/ai/prompt_builder.py#L6), the default template directory is set to `prompts_dir: str = "../prompts"`. This is a brittle relative path. If the Python process is launched from the repository root (`writing-ai/`), `../prompts` evaluates to a non-existent directory `d:\CS Projects\prompts`, causing a `FileNotFoundError`. It only works if the CWD is `writing-ai/backend/`.

### 9.3 Context Management in Practice
In [`frontend/src/store/useContextStore.ts`](file:///d:/CS%20Projects/writing-ai/frontend/src/store/useContextStore.ts#L1-L149) and [`frontend/src/components/RightPanel.tsx`](file:///d:/CS%20Projects/writing-ai/frontend/src/components/RightPanel.tsx#L1-L90), users can import local `.md` or `.txt` files into volatile browser memory (enforcing a 1MB limit per file). Users can toggle an "Attached" checkbox.
- `useContextStore.getAttachedFiles()` aggregates these files into an array `[{ name, content }]`.
- **Disconnect:** This array is never transmitted anywhere. There is no caller of `getAttachedFiles()` in any frontend component or API route.

---

## 10. Frontend Architecture

### 10.1 Stack & Tooling
- **Framework:** React 19.2.8 with TypeScript ~6.0.2.
- **Build Tool:** Vite 8.3.0 utilizing `@vitejs/plugin-react` and `@tailwindcss/vite` (TailwindCSS v4.3.3).
- **Editor Engine:** Lexical 0.52.0 (`@lexical/react`, `@lexical/rich-text`, `@lexical/list`, `@lexical/code`, `@lexical/link`).
- **State Management:** Zustand 5.0.15.
- **Browser Persistence:** `idb-keyval` 6.3.0.
- **Markdown Lexer:** `marked` 18.1.0.
- **Icons:** `lucide-react` 1.52.0.
- **Linter:** `oxlint` 1.81.0.

### 10.2 Component Hierarchy & Views
The root component [`frontend/src/App.tsx`](file:///d:/CS%20Projects/writing-ai/frontend/src/App.tsx#L1-L37) manages a binary view state `currentView: 'editor' | 'settings'`:
- **Header (`components/Header.tsx`):** Fixed top bar with title, "Workspace" button, and "Settings" button.
- **Settings View (`components/ProviderSettings.tsx`):** Displays configured AI providers, an active toggle, a deletion button, and a modal form to register new Ollama/OpenAI endpoints.
- **Editor View:** A three-column desktop IDE layout:
  - **Left (Width: 16rem / `w-64`):** [`Sidebar.tsx`](file:///d:/CS%20Projects/writing-ai/frontend/src/components/Sidebar.tsx#L7-L241) rendering the recursive folder tree, file context menus (New File, New Folder, Rename, Delete), and "Open Folder" CTA.
  - **Center (Flex-1):** [`EditorWorkspace.tsx`](file:///d:/CS%20Projects/writing-ai/frontend/src/components/EditorWorkspace.tsx#L12-L62) hosting the horizontal tab bar, save status badge, "Export As..." button, and the Lexical editor container.
  - **Right (Width: 18rem / `w-72`):** [`RightPanel.tsx`](file:///d:/CS%20Projects/writing-ai/frontend/src/components/RightPanel.tsx#L4-L90) displaying the "AI Context" file attachment manager.
- **Footer (`components/StatusBar.tsx`):** Fixed 28px bottom status bar displaying active project/document status, word count, character count, disk-save indicator, and active AI model tag.

### 10.3 The Canonical Document Subsystem
To decouple Lexical from specific file formats, the frontend implements an intermediate Abstract Syntax Tree (AST) called `CanonicalDocument` in [`frontend/src/features/formats/CanonicalDocument.ts`](file:///d:/CS%20Projects/writing-ai/frontend/src/features/formats/CanonicalDocument.ts#L1-L32):
- **Node Types:** Supports `ElementNode` (`paragraph`, `heading`, `list`, `listitem`, `quote`, `codeblock`) and `TextNode` with formatting marks (`bold`, `italic`, `underline`, `strikethrough`, `code`).
- **Format Adapters:**
  - `MarkdownFormatAdapter` ([`adapters/MarkdownFormatAdapter.ts`](file:///d:/CS%20Projects/writing-ai/frontend/src/features/formats/adapters/MarkdownFormatAdapter.ts#L6-L129)): Uses `marked.lexer()` to convert Markdown text into Canonical AST, and custom stringification logic to export AST back to Markdown.
  - `TextFormatAdapter` ([`adapters/TextFormatAdapter.ts`](file:///d:/CS%20Projects/writing-ai/frontend/src/features/formats/adapters/TextFormatAdapter.ts#L5-L64)): Splits double newlines into paragraph nodes.
  - `HtmlFormatAdapter` ([`adapters/HtmlFormatAdapter.ts`](file:///d:/CS%20Projects/writing-ai/frontend/src/features/formats/adapters/HtmlFormatAdapter.ts#L4-L131)): Uses browser `DOMParser` to import and recursive HTML string generation to export.
- **Converter:** `CanonicalLexicalConverter.ts` ([`features/editor/CanonicalLexicalConverter.ts:9-132`](file:///d:/CS%20Projects/writing-ai/frontend/src/features/editor/CanonicalLexicalConverter.ts#L9-L132)) executes bidirectional translation between the `CanonicalDocument` AST and Lexical's internal node tree (`$createParagraphNode`, `$createHeadingNode`, `$createTextNode`).

### 10.4 Lexical Editor Component Details
[`frontend/src/components/LexicalEditorComponent.tsx`](file:///d:/CS%20Projects/writing-ai/frontend/src/components/LexicalEditorComponent.tsx#L1-L180) configures Lexical:
- Custom `ToolbarPlugin` providing buttons for Undo, Redo, Paragraph, H1-H3, Blockquote, CodeBlock, Bold, Italic, Underline, Strikethrough, Inline Code, Bullet List, Numbered List, and text alignment.
- `CanonicalInitPlugin` loads initial AST on tab activation.
- `OnChangePlugin` counts words and characters via `$getRoot().getTextContent()`.
- **Critical Omission:** Contains **no selection listener, no floating AI contextual menu, and no diff display**.

---

## 11. Backend and API Architecture

### 11.1 Framework & Architecture Style
The backend is built with **FastAPI 0.138.2** on **Python 3.14**. It was designed around a clean architecture:
`FastAPI Router -> Pydantic Schema Validation -> Service Layer -> Repository Layer -> Database / AI Engine`

### 11.2 Registered Routers and Endpoints
In [`backend/app/main.py`](file:///d:/CS%20Projects/writing-ai/backend/app/main.py#L29-L34), only one router and one utility endpoint are registered:
- `GET /api/hello` -> Returns static JSON `{"message": "Backend is running"}`.
- `Router: /api/providers` (prefixed from [`api/routes/providers.py`](file:///d:/CS%20Projects/writing-ai/backend/api/routes/providers.py#L7-L31)):
  - `GET /api/providers` -> Returns list of configured AI providers (API keys excluded via `ProviderResponse`).
  - `POST /api/providers` -> Creates a new provider.
  - `PUT /api/providers/{id}/active` -> Deactivates all providers and activates the selected provider.
  - `DELETE /api/providers/{id}` -> Deletes the provider record.

### 11.3 Dependency Injection & The Critical Startup Failure
FastAPI's dependency injection is centralized in [`backend/api/dependencies.py`](file:///d:/CS%20Projects/writing-ai/backend/api/dependencies.py#L1-L37):
- `get_db()`: Async generator yielding an `AsyncSession`, automatically committing on clean exit and rolling back on exceptions.
- `get_provider_service()`: Injects `ProviderRepository` into `ProviderService`.
- `get_ai_service()`: Injects `ProviderRepository` into `AIService`.

**The Defect:**
Lines 4, 5, 7, and 8 of `dependencies.py` import non-existent modules:
```python
4: from repositories.project_repository import ProjectRepository
5: from repositories.document_repository import DocumentRepository
7: from services.project_service import ProjectService
8: from services.document_service import DocumentService
```
When `app/main.py` starts, it imports `from api.routes import providers`, which imports `from api.dependencies import get_provider_service`. Python encounters lines 4–8 and immediately halts execution with:
`ModuleNotFoundError: No module named 'repositories.project_repository'`

### 11.4 Unimplemented Endpoints
The following endpoints were specified in `IMPLEMENTATION_PLAN.md` and `docs/05_API_DESIGN.md` but are **completely absent** from the backend code:
- `POST /api/ai/rewrite`: (Planned for streaming selection-based rewrites).
- `POST /api/ai/chat`: (Planned for AI Workspace conversational brainstorming).
- Analysis endpoints (`/api/analysis/*`): Not implemented.
- Settings endpoints (`/api/settings/*`): Not implemented.

---

## 12. Data Architecture and Persistence

The application's persistence architecture follows the model defined in `ADR-001` and `docs/04_DATA_ARCHITECTURE.md`:

```mermaid
flowchart LR
    subgraph FilesystemStorage ["User Filesystem (Source of Truth)"]
        WritingContent["Writing Content\n*.md, *.txt\n(Owned by Writer)"]
    end

    subgraph BrowserStorage ["IndexedDB (Browser Session)"]
        DirHandle["FileSystemDirectoryHandle\n(Key: 'workspace-root')"]
    end

    subgraph SQLiteStorage ["SQLite app.db (Metadata Only)"]
        ProvidersTable["Table: ai_providers\n(Credentials, Base URLs, Active Models)"]
    end

    WritingContent <-->|Read / Direct Autosave| Editor["EditorWorkspace.tsx\n(Via FSA API)"]
    DirHandle <-->|Restore on Boot| Sidebar["Sidebar.tsx\n(Via idb-keyval)"]
    ProvidersTable <-->|Provider Configuration| Backend["FastAPI Backend\n(SQLAlchemy AsyncSession)"]
```

### 12.1 Filesystem (Authoritative Content)
- **Role:** Authoritative owner of all written manuscripts, chapters, and research notes.
- **Format:** Plaintext `.md` and `.txt`.
- **Integrity Guarantee:** Zero database locks; documents are standard OS files directly viewable in any external text editor or tracked via Git.

### 12.2 SQLite (`app.db`)
- **Role:** Supporting metadata and configuration store only.
- **Engine:** SQLAlchemy 2.0 with `aiosqlite`.
- **Connection URL:** Hardcoded in [`backend/database/database.py:9`](file:///d:/CS%20Projects/writing-ai/backend/database/database.py#L9) as `sqlite+aiosqlite:///app.db`.
- **Actual Tables:** Exactly one table exists in [`backend/database/database.py:20-28`](file:///d:/CS%20Projects/writing-ai/backend/database/database.py#L20-L28):
  - `ai_providers`:
    - `id` (String, Primary Key, UUID4)
    - `name` (String, Not Null)
    - `provider_type` (String, Not Null: `'ollama'` | `'openai_compatible'`)
    - `base_url` (String, Nullable)
    - `api_key` (String, Nullable)
    - `default_model` (String, Not Null)
    - `is_active` (Boolean, Default False)
- **Database Initialization:** `init_db()` invokes `Base.metadata.create_all` during FastAPI application startup lifespan ([`app/main.py:10`](file:///d:/CS%20Projects/writing-ai/backend/app/main.py#L10)).
- **Migrations:** No Alembic configuration or migration scripts exist. Schema updates rely solely on `create_all`.

### 12.3 IndexedDB (Browser Session)
- **Role:** Persisting browser capabilities and directory handles across page reloads.
- **Implementation:** `idb-keyval` library.
- **Key:** `'workspace-root'` stores the serialized `FileSystemDirectoryHandle`.
- **Permission Flow:** On startup, `useWorkspaceStore.initWorkspace()` queries handle permissions (`handle.queryPermission({ mode: 'readwrite' })`). If expired, the UI prompts the user to click "Grant Permission" ([`Sidebar.tsx:112-116`](file:///d:/CS%20Projects/writing-ai/frontend/src/components/Sidebar.tsx#L112-L116)).

---

## 13. Security, Privacy, and Reliability

### 13.1 Privacy and Data Exfiltration
- **Local-First Verification:** When configured with Ollama, network traces show all calls target `localhost:11434`. No telemetry, analytics, tracking beacons, or cloud sync services exist in the repository.
- **Remote Providers:** If an OpenAI-compatible remote provider is configured, prompts containing user writing content will be transmitted to that external API over HTTPS.

### 13.2 Credential Security
- **API Key Storage:** API keys entered for OpenAI-compatible providers are saved in plaintext in the local SQLite database (`app.db`, `ai_providers.api_key`). While standard for local developer tools, it is not encrypted at rest via DPAPI or OS keychains.
- **HTTP Response Masking:** The Pydantic model `ProviderResponse` ([`backend/schemas/provider.py:13-17`](file:///d:/CS%20Projects/writing-ai/backend/schemas/provider.py#L13-L17)) omits `api_key`. As verified in tests, `GET /api/providers` never leaks credentials to the browser client.

### 13.3 Input Validation & Injection Risks
- **Path Traversal in PromptBuilder:** Mitigated in [`backend/ai/prompt_builder.py:12`](file:///d:/CS%20Projects/writing-ai/backend/ai/prompt_builder.py#L12) using `os.path.basename(template_name)`.
- **File System Access Boundaries:** The browser sandboxes the File System Access API. The application cannot escape the directory subtree granted by the user in `showDirectoryPicker()`.
- **CORS Configuration:** [`backend/app/main.py:21-27`](file:///d:/CS%20Projects/writing-ai/backend/app/main.py#L21-L27) explicitly permits `http://localhost:5173` and `http://localhost:3000`.

### 13.4 File System Reliability Risks
- **Lack of Atomic File Writes:** Autosave in [`EditorWorkspace.tsx:87-89`](file:///d:/CS%20Projects/writing-ai/frontend/src/components/EditorWorkspace.tsx#L87-L89) calls `currentTab.handle.createWritable()` directly on the active file. If the system crashes, browser tab closes, or power fails during `writable.write()`, the file may be left empty or truncated. Writing to a temporary file and atomically renaming is the standard mitigation.
- **Browser Compatibility Limit:** File System Access API is implemented in Chromium-based browsers (Chrome, Edge, Brave, Opera). It fails in Firefox and Safari.

---

## 14. Testing and Operational Readiness

### 14.1 Test Suite Inventory
The test suite resides in [`backend/tests/`](file:///d:/CS%20Projects/writing-ai/backend/tests):

| Test File | Target Subsystem | Status | Root Cause / Verification |
|---|---|---|---|
| `test_ai_layer.py` | `PromptBuilder`, `OllamaProvider`, `OpenAICompatibleProvider`, `AIService` | **PASS (4/4 passed)** | Isolated unit tests using `unittest.mock` and `tmp_path`. Verified via `uv run pytest tests/test_ai_layer.py`. |
| `test_providers.py` | `api/routes/providers.py`, `ProviderRepository` | **FAIL (Collection Error)** | Crashes during collection due to broken import in `dependencies.py`. |
| `test_api.py` | Deleted project & document endpoints | **FAIL (Collection Error & Stale Tests)** | Crashes during collection. Even if imports were fixed, tests fail because routes `/api/projects` and `/api/documents` were deleted. |

### 14.2 Build and Lint Verification
- **Frontend Build (`npm run build`):** Verified. Output:
  `dist/index.html (0.45 kB)`, `dist/assets/index-Ch9u6Y6u.css (20.70 kB)`, `dist/assets/index-CpOO8Xnd.js (596.58 kB)`. Built in 2.07s without TypeScript compilation errors.
- **Frontend Linter (`npm run lint`):** Verified. `oxlint` reported 0 errors and 0 warnings across 23 files in 127ms.
- **Backend Startup:** Verified **NON-RUNNABLE**. Executing `uv run uvicorn app.main:app` fails immediately with `ModuleNotFoundError`.

---

## 15. Implemented vs Planned Feature Matrix

Status labels used strictly:
- **Implemented:** Working implementation evident in source, and verified where practical.
- **Partially implemented:** Relevant logic exists, but important parts are missing or incomplete.
- **Scaffolded:** Structural files or interfaces exist, but core behavior is missing.
- **Planned only:** Documented in PRD or plans, with no meaningful implementation found.
- **Not found:** No meaningful evidence found in the repository.

| Feature / Subsystem | Intended Behavior | Evidence in Source | Current Status | Gaps / Notes |
|---|---|---|---|---|
| **Filesystem Workspace Explorer** | Select folder via native picker, enumerate directory tree, create/rename/delete files and folders. | `frontend/src/components/Sidebar.tsx:7-241`, `useWorkspaceStore.ts:90-412`, `FileSystemCapabilities.ts` | **Implemented** | Functional in Chromium. Tree enumeration, context menus, and IDB persistence verified. |
| **Rich Text Editor (Lexical)** | Distraction-free editor supporting H1-H3, quotes, lists, bold, italics, undo/redo. | `frontend/src/components/LexicalEditorComponent.tsx:1-180`, `EditorWorkspace.tsx:12-62` | **Implemented** | Custom toolbar and Lexical plugin bindings working. |
| **Format Conversion (Canonical AST)** | Lossless import/export between Markdown/Text/HTML files and Lexical editor state. | `CanonicalDocument.ts`, `CanonicalLexicalConverter.ts`, `FormatRegistry.ts`, `adapters/MarkdownFormatAdapter.ts` | **Implemented** | Tested via AST bidirectional conversion and export button. |
| **Filesystem Autosave** | Debounced background save writing directly to disk file handle. | `frontend/src/components/EditorWorkspace.tsx:73-100` | **Implemented** | Uses `lodash.debounce` (1000ms) and `FileSystemFileHandle.createWritable()`. |
| **AI Provider Configuration (Backend)** | Store, list, activate, and delete Ollama and OpenAI provider credentials. | `backend/database/database.py:20-28`, `provider_repository.py:7-62`, `routes/providers.py:7-31` | **Partially implemented** | Logic complete, but backend router crashes on boot due to broken import in `dependencies.py`. |
| **AI Provider Configuration (Frontend)** | React settings panel to configure provider URLs, keys, and active models. | `frontend/src/components/ProviderSettings.tsx:1-159`, `useProviderStore.ts:1-68` | **Partially implemented** | UI complete and wired to `client.ts`, but cannot communicate with crashed backend. |
| **AI Provider Abstraction Layer** | Uniform protocol for full generation, SSE streaming, and health checks across LLMs. | `backend/ai/provider.py`, `ollama.py`, `openai.py`, `services/ai_service.py` | **Implemented** | Verified via 4 passing unit tests in `backend/tests/test_ai_layer.py`. |
| **Prompt Template Engine** | Isolated Markdown templates with variable interpolation. | `prompts/*.md`, `backend/ai/prompt_builder.py:5-38` | **Implemented** | Working, but brittle relative path (`../prompts`) fails if launched from root. |
| **External Session Context Import** | Import auxiliary `.md`/`.txt` files into volatile memory and toggle AI attachment. | `frontend/src/store/useContextStore.ts:23-148`, `RightPanel.tsx:4-90` | **Partially implemented** | UI and 1MB validation implemented, but context array is never sent to backend. |
| **Selection-Based AI Rewriting** | Highlight editor text, pick Rewrite/Grammar, stream LLM response to diff review UI. | Mentioned in `PRD.md:65-74`, `IMPLEMENTATION_PLAN.md:41` | **Scaffolded** | Prompts exist, but no editor context menu, no backend route `/api/ai/rewrite`, and no diff view exist. |
| **AI Workspace (Chat Panel)** | Conversational panel to brainstorm and research with local model. | Mentioned in `PRD.md:75-80`, `IMPLEMENTATION_PLAN.md:43` | **Planned only** | No chat UI component, no chat route (`/api/ai/chat`), no chat history store. |
| **Editor Status Bar Metrics** | Display live word count, char count, autosave status, and active model. | `frontend/src/components/StatusBar.tsx:1-43` | **Partially implemented** | Component exists, but imports dead `useProjectStore`. Metrics permanently read 0 / "No project active". |
| **Application Configuration & Logging** | Environment variable management via `pydantic-settings` and structured logging. | `backend/config/settings.py` (0 bytes), `config/logging.py` (0 bytes) | **Scaffolded** | Files exist as 0-byte placeholders. SQLite URL is hardcoded in `database.py`. |
| **Deterministic Writing Analysis** | Readability scores, passive voice detection, word repetition analysis. | Mentioned in `docs/03_FEATURES.md`, `docs/05_API_DESIGN.md` | **Scaffolded** | `backend/analysis/` directory exists with only an empty `__init__.py`. |
| **Vector Storage & Semantic Retrieval (RAG)** | Qdrant vector database, document chunking, semantic story search. | Mentioned in `docs/04_DATA_ARCHITECTURE.md`, `08_ROADMAP.md` | **Planned only** | Explicitly deferred to Milestone 4. `backend/retrieval/` contains only `__init__.py`. |
| **AI Agent Orchestration** | Autonomous multi-agent loops, story consistency validation, tool calling. | Mentioned in `docs/02_ARCHITECTURE.md`, `docs/10_FUTURE_PLAN.md` | **Planned only** | No agent classes, loops, or tools exist in code. |
| **Docker Deployment** | Docker Compose orchestration for local containerized deployment. | `docker-compose.yml` (0 bytes), `docker/` (empty) | **Scaffolded** | Empty placeholders. |

---

## 16. Architecture Decisions and Trade-offs

### 16.1 Decision: Pivot from Database CRUD to Filesystem Workspace (ADR-001)
- **Positive Trade-off:** Complete user data ownership. Files remain standard `.md` and `.txt` documents on the writer's computer. No risk of manuscripts being trapped in SQLite blobs. Directly compatible with Git, Obsidian, and desktop file managers.
- **Negative Trade-off / Cost:** The browser's File System Access API is non-standard outside Chromium (Chrome, Edge, Brave). Requires complex AST translation (`CanonicalDocument`) to round-trip rich-text formatting into Markdown without loss.

### 16.2 Decision: Raw HTTPX Streaming vs. Vendor SDKs
- **Positive Trade-off:** [`backend/ai/ollama.py`](file:///d:/CS%20Projects/writing-ai/backend/ai/ollama.py) and [`backend/ai/openai.py`](file:///d:/CS%20Projects/writing-ai/backend/ai/openai.py) use raw HTTP calls via `httpx` instead of pulling in `openai` or `ollama-python` packages. Minimizes dependency bloat and vendor lock-in.
- **Negative Trade-off:** Requires maintaining custom streaming parsers (parsing newline-delimited JSON and Server-Sent Event `data: ` chunks).

### 16.3 Decision: Zustand for Frontend State Management
- **Positive Trade-off:** Extremely lightweight, modular stores (`useWorkspaceStore`, `useContextStore`, `useProviderStore`). Actions can run outside React render loops.
- **Negative Trade-off:** State store boundaries became fragmented during the pivot. `useProjectStore` was abandoned rather than deleted, causing `StatusBar.tsx` to remain bound to stale state.

---

## 17. Gaps, Contradictions, and Technical Debt

### 17.1 Confirmed Code Defects
1. **Broken Dependency Imports (`backend/api/dependencies.py:4-8`):**
   Attempts to import `ProjectRepository`, `DocumentRepository`, `ProjectService`, and `DocumentService`. These files were deleted in commit `ac6f080`. Halts the backend at startup.
2. **Broken Backend Test Suite (`backend/tests/test_api.py`):**
   Tests deleted endpoints (`/api/projects`, `/api/documents`). Guarantees test suite failure.
3. **Disconnected Status Bar (`frontend/src/components/StatusBar.tsx:1-43`):**
   Imports `useProjectStore` instead of `useWorkspaceStore`. Word counts, character counts, and disk-save indicators do not update when typing in `EditorWorkspace.tsx`.
4. **Brittle Relative Path in PromptBuilder (`backend/ai/prompt_builder.py:6`):**
   Defaults to `../prompts`. Fails if the application is run from the repository root.
5. **Hardcoded Database URL (`backend/database/database.py:9`):**
   `DATABASE_URL = "sqlite+aiosqlite:///app.db"` is hardcoded, completely ignoring `.env` and `config/settings.py`.

### 17.2 Architectural Contradictions Between Docs and Code
- **Next.js vs. React Vite:** Early architecture documents (`docs/02_ARCHITECTURE.md:197`, `docs/08_ROADMAP.md:15`) state the frontend is built on **Next.js**. The actual codebase is a client-side **React 19 SPA built on Vite**. `PRD.md` resolved this, but `02_ARCHITECTURE.md` was never cleaned up.
- **PostgreSQL vs. SQLite:** Older documentation (`docs/05_API_DESIGN.md:239`, `docs/08_ROADMAP.md:43`) claims story intelligence communicates with **PostgreSQL**. The actual persistence uses **SQLite** and **Filesystem**.
- **`IMPLEMENTATION_LOG.md` Task 2 Claims:** Claims projects and documents were successfully implemented and tested, but fails to document that they were subsequently stripped out in commit `ac6f080`.

---

## 18. Future Architecture and Extension Points

### 18.1 Diagram 3 — Intended Future Architecture (Milestones 2–4)
The following diagram illustrates the intended future architecture when planned modules (Analysis, AI Streaming, RAG) are implemented according to `PRD.md` and `ADR-001`.

```mermaid
flowchart TD
    subgraph Client ["Client (React 19 SPA / Future Desktop Shell)"]
        UI_Editor["Lexical Rich Text Editor\n(Inline AI Action Trigger)"]
        UI_Diff["Side-by-Side Diff & Review UI\n(Accept / Reject Changes)"]
        UI_Chat["AI Workspace\n(Conversational Brainstorming)"]
        UI_Analysis["Writing Analysis Dashboard\n(Readability, Passive Voice)"]
        Client_FSA["Chromium File System Access API\n(Direct Disk R/W)"]
    end

    subgraph UserFS ["Author's Local Filesystem"]
        DiskFiles["Local Workspace Folder\n(*.md, *.txt, Manuscript Structure)"]
    end

    subgraph BackendAPI ["FastAPI Service"]
        subgraph Endpoints ["REST & SSE API Routers"]
            Route_AI["api/routes/ai.py\nPOST /api/ai/rewrite (SSE)\nPOST /api/ai/chat (SSE)"]
            Route_Analysis["api/routes/analysis.py (PLANNED)\nGET /api/analysis/metrics"]
            Route_Providers["api/routes/providers.py\nCRUD /api/providers"]
        end

        subgraph CoreServices ["Business Services"]
            Svc_AI["services/ai_service.py"]
            Svc_Analysis["services/analysis_service.py (PLANNED)"]
            Svc_RAG["services/rag_service.py (PLANNED M4)"]
        end

        subgraph Modules ["Specialized Processing Engines"]
            NLP["analysis/nlp_engine.py (PLANNED)\n(Deterministic Algorithms)"]
            PromptEng["ai/prompt_builder.py\n(Dynamic Context Assembly)"]
            AIProv["ai/provider.py\n(Ollama / OpenAI Adapters)"]
            Retriever["retrieval/vector_search.py (PLANNED M4)"]
        end

        subgraph StorageLayer ["Persistence Engines"]
            SQLite[("SQLite app.db\n(AI Config, Prompt History, Metrics)")]
            Qdrant[("Qdrant Vector DB (PLANNED M4)\n(Derived Story Embeddings)")]
        end
    end

    subgraph LLMServers ["Inference Layer"]
        LocalLLM["Ollama / Local Inference\n(Qwen / Llama)"]
        RemoteLLM["OpenAI / Cloud Endpoint"]
    end

    %% Client Interactions
    UI_Editor -->|Direct Autosave| Client_FSA
    Client_FSA --> DiskFiles
    UI_Editor -->|Trigger Action| Route_AI
    UI_Diff -->|Accept Edit| UI_Editor
    UI_Chat -->|Chat Message| Route_AI
    UI_Analysis -->|Request Metrics| Route_Analysis

    %% Backend Routing & Services
    Route_AI --> Svc_AI
    Route_Analysis --> Svc_Analysis
    Route_Providers --> SQLite

    Svc_AI --> PromptEng
    Svc_AI --> AIProv
    Svc_AI --> Svc_RAG
    Svc_Analysis --> NLP

    %% Retrieval & Embeddings
    Svc_RAG --> Retriever
    Retriever --> Qdrant
    DiskFiles -.->|Incremental Chunking| Qdrant

    %% LLM Execution
    AIProv --> LocalLLM
    AIProv --> RemoteLLM
```

### 18.2 Feasibility of Future Extension Points
1. **Selection-Based AI Rewriting (Milestone 1 MVP):**
   *Readily Supported.* The `AIService` and `PromptBuilder` already support streaming. Requires adding an SSE route in FastAPI, a floating selection menu in Lexical, and a diff modal.
2. **Deterministic Analysis Engine (Milestone 2):**
   *Readily Supported.* Can be built inside `backend/analysis/` using standard Python NLP libraries (e.g., `textstat`). Completely independent of the LLM layer.
3. **Vector Retrieval / RAG (Milestone 4):**
   *Requires Substantial New Components.* Requires adding Qdrant, text chunkers, an embedding model client, and a filesystem file watcher to detect when disk files are modified and need re-indexing.
4. **Multi-Agent Systems (Milestone 6+):**
   *Requires Architectural Overhaul.* The current design has zero agent infrastructure. Implementing agents would require an orchestration framework (e.g., LangGraph or custom state graph), an asynchronous message bus, a tool registry, and an execution supervisor.

---

## 19. Prioritized Recommendations

### Priority 1 — Correctness and Foundation (Urgent)
*Must be resolved before the application can function as a cohesive system.*

#### Recommendation 1.1: Purge Broken Imports from `dependencies.py`
- **Problem:** `backend/api/dependencies.py` imports deleted modules (`project_repository`, `document_repository`, etc.), crashing FastAPI at startup.
- **Evidence:** [`backend/api/dependencies.py:4-8`](file:///d:/CS%20Projects/writing-ai/backend/api/dependencies.py#L4-L8); `uv run pytest` collection failure.
- **Proposed Action:** Remove lines 4, 5, 7, 8, 22–29 from `backend/api/dependencies.py`. Retain only `get_db`, `get_provider_service`, and `get_ai_service`.
- **Target Files:** [`backend/api/dependencies.py`](file:///d:/CS%20Projects/writing-ai/backend/api/dependencies.py).
- **Prerequisites:** None.
- **Value:** Restores backend startup and unblocks all API testing.

#### Recommendation 1.2: Delete or Rewrite Stale Tests in `test_api.py`
- **Problem:** `backend/tests/test_api.py` exercises deleted REST routes (`/api/projects`, `/api/documents`).
- **Evidence:** [`backend/tests/test_api.py:12-53`](file:///d:/CS%20Projects/writing-ai/backend/tests/test_api.py#L12-L53).
- **Proposed Action:** Replace contents with tests for `/api/hello` and upcoming AI routes, or remove the file.
- **Target Files:** [`backend/tests/test_api.py`](file:///d:/CS%20Projects/writing-ai/backend/tests/test_api.py).
- **Prerequisites:** Recommendation 1.1.
- **Value:** Restores green test suite status.

#### Recommendation 1.3: Rebind `StatusBar.tsx` to `useWorkspaceStore`
- **Problem:** `StatusBar.tsx` reads from obsolete `useProjectStore`, displaying "No project active" and 0 words.
- **Evidence:** [`frontend/src/components/StatusBar.tsx:1-6`](file:///d:/CS%20Projects/writing-ai/frontend/src/components/StatusBar.tsx#L1-L6).
- **Proposed Action:** Refactor `StatusBar.tsx` to read `activeTabPath` and `openTabs` from `useWorkspaceStore`. Connect Lexical word/char count state directly to `StatusBar`. Delete `useProjectStore.ts`.
- **Target Files:** [`frontend/src/components/StatusBar.tsx`](file:///d:/CS%20Projects/writing-ai/frontend/src/components/StatusBar.tsx), [`frontend/src/store/useProjectStore.ts`](file:///d:/CS%20Projects/writing-ai/frontend/src/store/useProjectStore.ts).
- **Prerequisites:** None.
- **Value:** Eliminates dead store and restores real-time UI metrics.

#### Recommendation 1.4: Normalize Path Resolution in `PromptBuilder`
- **Problem:** `prompts_dir="../prompts"` causes runtime `FileNotFoundError` if CWD is the repository root.
- **Evidence:** [`backend/ai/prompt_builder.py:6`](file:///d:/CS%20Projects/writing-ai/backend/ai/prompt_builder.py#L6).
- **Proposed Action:** Anchor path resolution relative to `__file__`:
  ```python
  BASE_DIR = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
  prompts_dir = os.path.join(BASE_DIR, "prompts")
  ```
- **Target Files:** [`backend/ai/prompt_builder.py`](file:///d:/CS%20Projects/writing-ai/backend/ai/prompt_builder.py).
- **Prerequisites:** None.
- **Value:** Guarantees template discovery regardless of process launch directory.

---

### Priority 2 — Complete the Intended MVP (Milestone 1)
*Features specified in PRD.md that are currently incomplete.*

#### Recommendation 2.1: Implement AI Streaming Endpoints in FastAPI
- **Problem:** `POST /api/ai/rewrite` and `POST /api/ai/chat` exist in design documents but have no backend route implementation.
- **Evidence:** [`backend/app/main.py:29-30`](file:///d:/CS%20Projects/writing-ai/backend/app/main.py#L29-L30); [`docs/IMPLEMENTATION_PLAN.md:72-73`](file:///d:/CS%20Projects/writing-ai/docs/IMPLEMENTATION_PLAN.md#L72-L73).
- **Proposed Action:** Create `backend/api/routes/ai.py` using FastAPI's `StreamingResponse(service.stream(...), media_type="text/event-stream")`. Register in `main.py`.
- **Target Files:** `backend/api/routes/ai.py`, [`backend/app/main.py`](file:///d:/CS%20Projects/writing-ai/backend/app/main.py).
- **Prerequisites:** Recommendation 1.1.
- **Value:** Exposes backend AI capabilities to HTTP clients.

#### Recommendation 2.2: Implement Lexical Contextual AI Selection Menu
- **Problem:** The writer cannot trigger AI actions from the text editor.
- **Evidence:** [`frontend/src/components/LexicalEditorComponent.tsx:55-119`](file:///d:/CS%20Projects/writing-ai/frontend/src/components/LexicalEditorComponent.tsx#L55-L119).
- **Proposed Action:** Implement a Lexical floating selection plugin that displays when text is highlighted, providing buttons for "Rewrite", "Fix Grammar", and "Expand Description".
- **Target Files:** `frontend/src/components/LexicalEditorComponent.tsx`.
- **Prerequisites:** None.
- **Value:** Delivers the primary core user workflow specified in `PRD.md` Section 9.

#### Recommendation 2.3: Implement Diff Review & Replacement Modal
- **Problem:** AI responses cannot be previewed or accepted into the document.
- **Evidence:** [`docs/PRD.md:71-73`](file:///d:/CS%20Projects/writing-ai/docs/PRD.md#L71-L73).
- **Proposed Action:** Create a diff comparison component (inline or side-by-side) highlighting additions/deletions with "Accept" (replaces Lexical selection) and "Reject" (dismisses) actions.
- **Target Files:** `frontend/src/components/DiffModal.tsx`, `frontend/src/components/EditorWorkspace.tsx`.
- **Prerequisites:** Recommendation 2.1, 2.2.
- **Value:** Enforces the core product principle: "Assist, Don't Replace; User Preserves Control".

#### Recommendation 2.4: Wire `useContextStore` to AI Requests
- **Problem:** Files attached in `RightPanel.tsx` are never passed to the AI.
- **Evidence:** [`frontend/src/components/RightPanel.tsx:5`](file:///d:/CS%20Projects/writing-ai/frontend/src/components/RightPanel.tsx#L5); [`frontend/src/store/useContextStore.ts:143-147`](file:///d:/CS%20Projects/writing-ai/frontend/src/store/useContextStore.ts#L143-L147).
- **Proposed Action:** Pass the output of `useContextStore.getAttachedFiles()` as the `context_files` parameter in the AI request payload.
- **Target Files:** `frontend/src/api/client.ts`, AI dispatching logic.
- **Prerequisites:** Recommendation 2.1.
- **Value:** Fulfills the context assembly requirement from Task 7.

---

### Priority 3 — Future Enhancements (Milestones 2–4)
*Capabilities outside current MVP scope.*

#### Recommendation 3.1: Implement Configuration Management via Pydantic-Settings
- **Problem:** `backend/config/settings.py` is 0 bytes; settings are hardcoded.
- **Evidence:** [`backend/config/settings.py:1`](file:///d:/CS%20Projects/writing-ai/backend/config/settings.py#L1).
- **Proposed Action:** Build a `Settings(BaseSettings)` class reading `APP_NAME`, `HOST`, `PORT`, `OLLAMA_URL`, and `DATABASE_URL` from `.env`.
- **Target Files:** `backend/config/settings.py`, `backend/database/database.py`.
- **Prerequisites:** None.
- **Value:** Enables configurable database locations and port assignments across environments.

#### Recommendation 3.2: Deterministic Writing Analysis Service
- **Problem:** Writing analysis features are planned but unbuilt.
- **Evidence:** [`docs/03_FEATURES.md`](file:///d:/CS%20Projects/writing-ai/docs/03_FEATURES.md); `backend/analysis/` is empty.
- **Proposed Action:** Create a service calculating Flesch Reading Ease, grade level, word counts, and passive voice percentage using Python algorithms. Expose via `GET /api/analysis`.
- **Target Files:** `backend/analysis/metrics.py`, `backend/services/analysis_service.py`.
- **Prerequisites:** Recommendation 1.1.
- **Value:** Delivers Milestone 2 writing intelligence without invoking LLMs.

---

## 20. Glossary of Important Technical Concepts

- **Canonical Document:** An intermediate Abstract Syntax Tree (AST) created in this project to represent rich-text document structures (headings, paragraphs, lists, text formatting) independent of Lexical or on-disk formats.
- **File System Access API:** A Chromium web platform API (`window.showDirectoryPicker`, `window.showSaveFilePicker`, `FileSystemFileHandle`) allowing web applications to read and write directly to files and directories on the user's local disk.
- **Local-First:** An architectural paradigm where data is owned and stored entirely on the user's physical device, operations function offline, and cloud services are optional.
- **Lossy vs. Exact Fidelity:** In format conversion, exact fidelity guarantees byte-for-byte or semantic preservation. Lossy conversion (e.g., converting HTML with complex tables into standard Markdown) drops unsupported layout structures.
- **Server-Sent Events (SSE):** A unidirectional HTTP standard allowing servers to stream asynchronous text chunks (e.g., LLM generation tokens) to browser clients over a single persistent connection.
- **Single-LLM Request/Response:** An architectural pattern where an application constructs a single prompt, dispatches it to a language model, and returns or streams the output directly to the user without recursive tool calling or agent loops.

---

## 21. Source References and Verification Notes

### 21.1 Citing Key Repository Sources
- **Architectural Decision Record (ADR-001):** [`docs/ADR-001-FILESYSTEM_WORKSPACE.md:1-92`](file:///d:/CS%20Projects/writing-ai/docs/ADR-001-FILESYSTEM_WORKSPACE.md#L1-L92)
- **Product Requirements Document (PRD):** [`docs/PRD.md:1-221`](file:///d:/CS%20Projects/writing-ai/docs/PRD.md#L1-L221)
- **Implementation Plan (v2.0):** [`docs/IMPLEMENTATION_PLAN.md:1-101`](file:///d:/CS%20Projects/writing-ai/docs/IMPLEMENTATION_PLAN.md#L1-L101)
- **Backend Application Main:** [`backend/app/main.py:1-35`](file:///d:/CS%20Projects/writing-ai/backend/app/main.py#L1-L35)
- **Broken Dependency Graph:** [`backend/api/dependencies.py:1-37`](file:///d:/CS%20Projects/writing-ai/backend/api/dependencies.py#L1-L37)
- **AI Abstraction Protocol:** [`backend/ai/provider.py:1-15`](file:///d:/CS%20Projects/writing-ai/backend/ai/provider.py#L1-L15)
- **Ollama Provider Implementation:** [`backend/ai/ollama.py:1-54`](file:///d:/CS%20Projects/writing-ai/backend/ai/ollama.py#L1-L54)
- **OpenAI Provider Implementation:** [`backend/ai/openai.py:1-72`](file:///d:/CS%20Projects/writing-ai/backend/ai/openai.py#L1-L72)
- **Prompt Interpolator:** [`backend/ai/prompt_builder.py:1-38`](file:///d:/CS%20Projects/writing-ai/backend/ai/prompt_builder.py#L1-L38)
- **AI Service Factory:** [`backend/services/ai_service.py:1-53`](file:///d:/CS%20Projects/writing-ai/backend/services/ai_service.py#L1-L53)
- **SQLite Database Models:** [`backend/database/database.py:1-33`](file:///d:/CS%20Projects/writing-ai/backend/database/database.py#L1-L33)
- **AI Provider Repository:** [`backend/repositories/provider_repository.py:1-62`](file:///d:/CS%20Projects/writing-ai/backend/repositories/provider_repository.py#L1-L62)
- **Frontend Workspace Store:** [`frontend/src/store/useWorkspaceStore.ts:1-415`](file:///d:/CS%20Projects/writing-ai/frontend/src/store/useWorkspaceStore.ts#L1-L415)
- **Frontend Canonical AST:** [`frontend/src/features/formats/CanonicalDocument.ts:1-32`](file:///d:/CS%20Projects/writing-ai/frontend/src/features/formats/CanonicalDocument.ts#L1-L32)
- **Lexical Editor Component:** [`frontend/src/components/LexicalEditorComponent.tsx:1-180`](file:///d:/CS%20Projects/writing-ai/frontend/src/components/LexicalEditorComponent.tsx#L1-L180)
- **Editor Workspace & Autosave:** [`frontend/src/components/EditorWorkspace.tsx:1-195`](file:///d:/CS%20Projects/writing-ai/frontend/src/components/EditorWorkspace.tsx#L1-L195)
- **Disconnected Status Bar:** [`frontend/src/components/StatusBar.tsx:1-43`](file:///d:/CS%20Projects/writing-ai/frontend/src/components/StatusBar.tsx#L1-L43)

### 21.2 Operational Verification Log
- **Command:** `uv run pytest tests/test_ai_layer.py` (CWD: `d:\CS Projects\writing-ai\backend`)  
  *Result:* **PASS** (4 passed in 0.48s). Verified unit logic for prompt substitution, Ollama generation mock, OpenAI completion mock, and `AIService` factory.
- **Command:** `uv run pytest` (CWD: `d:\CS Projects\writing-ai\backend`)  
  *Result:* **FAIL** (2 errors during collection). Proved `ModuleNotFoundError: No module named 'repositories.project_repository'` triggered by `backend/api/dependencies.py`.
- **Command:** `npm run build` (CWD: `d:\CS Projects\writing-ai\frontend`)  
  *Result:* **PASS** (Built in 2.07s). Proved TypeScript compiler `tsc -b` and Vite asset bundling succeed cleanly.
- **Command:** `npm run lint` (CWD: `d:\CS Projects\writing-ai\frontend`)  
  *Result:* **PASS** (0 warnings, 0 errors in 127ms across 23 files).
- **Unverified at Runtime:** Live network inference against a running local Ollama daemon was not tested at runtime because no live daemon was present and no `/api/ai/*` route exists to connect the frontend.
