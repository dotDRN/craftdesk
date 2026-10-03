# Implementation Plan (Milestone 1: MVP)

## A. Implementation Overview

The Local AI Writing Studio MVP is built on a strictly decoupled local client-server architecture:

1. **Frontend (React 19 + Vite):** A Single Page Application (SPA) responsible for the UI, Editor (Lexical), AI Workspace, local file selection, and state management (Zustand). It communicates with the backend via REST and Server-Sent Events (SSE) for streaming.
2. **Backend (Python + FastAPI):** A local server handling business logic, database transactions, provider credentials, and AI orchestration.
3. **Services:** Core business logic resides here (e.g., `DocumentService`, `AIService`), keeping API routes thin.
4. **Repositories:** Data access layer abstracting the SQLite database.
5. **AI Layer:** A provider-agnostic abstraction that supports local (Ollama) and cloud (OpenAI-compatible) models, handling dynamic prompt building from external Markdown files.

## B. Dependency Graph

### Data Flow
```text
SQLite (Database)
  +" Repository (Data Access)
    +" Service (Business Logic)
      +" FastAPI Route (HTTP Layer)
        +" React Query / Axios (Frontend Data Fetching)
          +" UI Components (Zustand State & React Views)
```

### AI & File Flow
```text
User Local Files (.txt, .md)
  +" Browser File System Access API (Frontend)
    +" Context Assembler (Frontend)
      +" FastAPI Streaming Route (Receives explicit context + prompt)
        +" AI Service (Backend)
          +" Provider Abstraction (Ollama / OpenAI-Compatible)
            +" LLM Inference
```

## C. Milestone Breakdown & D. Recommended Build Order

1. **Backend Foundations:** Set up FastAPI, SQLite via SQLAlchemy, CORS.
2. **Database & API (Documents):** Implement models, repositories, and APIs for native Projects and Documents.
3. **Database & API (AI Providers):** Implement models and APIs for dynamic AI Provider configuration (store credentials securely in backend).
4. **AI Abstraction Layer:** Build `BaseAIProvider`, `OllamaProvider`, `OpenAICompatibleProvider`, and `PromptBuilder`.
5. **Frontend Foundations:** Scaffold Vite, React, Tailwind, Zustand. Build UI for managing AI Providers.
6. **Basic Editor:** Implement Lexical editor and document switching.
7. **File Import & Context Assembly:** Implement File System Access API in React to select local `.md`/`.txt` files and hold them in state as explicit AI context.
8. **Streaming AI Endpoints:** Create SSE routes that accept explicit file context, assemble prompts, and stream from the active provider.
9. **Selection-Based AI Workflow:** Wire Editor text selection to AI rewrite endpoint, display inline/side-by-side diff.
10. **AI Workspace:** Build chat UI allowing user to reference selected imported files.
11. **Error Handling & Polish:** Graceful degradation for offline/invalid models, connection validation.

## E. Database Design

Minimal SQLite Schema for MVP (using SQLAlchemy):

- **projects**
  - `id` (UUID, PK)
  - `name` (String)
  - `created_at` (DateTime), `updated_at` (DateTime)
- **documents** *(Native application documents)*
  - `id` (UUID, PK)
  - `project_id` (UUID, FK -> projects.id)
  - `title` (String)
  - `content` (Text, storing Lexical state or markdown)
  - `created_at` (DateTime), `updated_at` (DateTime)
- **ai_providers** *(Dynamic provider configuration)*
  - `id` (UUID, PK)
  - `name` (String, e.g., "Local Ollama", "OpenAI")
  - `provider_type` (String, e.g., "ollama", "openai_compatible")
  - `base_url` (String, nullable)
  - `api_key` (String, nullable)  *(Kept entirely in backend)*
  - `default_model` (String)
  - `is_active` (Boolean)
- **settings**
  - `key` (String, PK)
  - `value` (String/JSON)

*(Note: Imported external files are intentionally NOT stored in SQLite to respect the user's filesystem as the source of truth).*

## F. API Implementation Plan

| Method | Route | Request Body | Response | Service |
|---|---|---|---|---|
| GET | `/api/projects` | - | `List[Project]` | `ProjectService` |
| POST | `/api/projects` | `CreateProject` | `Project` | `ProjectService` |
| GET | `/api/projects/{id}/documents` | - | `List[Document]` | `DocumentService` |
| POST | `/api/projects/{id}/documents` | `CreateDocument` | `Document` | `DocumentService` |
| GET | `/api/documents/{id}` | - | `Document` | `DocumentService` |
| PUT | `/api/documents/{id}` | `UpdateDoc` | `Document` | `DocumentService` |
| DELETE | `/api/documents/{id}` | - | `Success` | `DocumentService` |
| GET | `/api/providers` | - | `List[ProviderDTO]` (No API keys) | `ProviderService` |
| POST | `/api/providers` | `CreateProvider` | `ProviderDTO` | `ProviderService` |
| PUT | `/api/providers/{id}/active` | - | `Success` | `ProviderService` |
| POST | `/api/ai/rewrite` | `{ text, operation: "rewrite", context_files: [{name, content}] }` | SSE Stream | `AIService` |
| POST | `/api/ai/chat` | `{ messages, context_files: [{name, content}] }` | SSE Stream | `AIService` |

*(Note: The frontend requests semantic operations like `operation: "rewrite"`. The backend maps this to `rewrite.md` prompt files.)*

## G. AI Architecture & Provider Configuration

- **`BaseAIProvider`**: Protocol with `generate()`, `stream()`, `validate_connection()`.
- **`OllamaProvider`**: Native integration for local Ollama instances.
- **`OpenAICompatibleProvider`**: Generic provider for LM Studio, vLLM, OpenAI, Groq, etc. Uses standard `Authorization: Bearer` and chat completion endpoints.
- **`AIService`**: Looks up the `is_active=True` provider from the database, instantiates the correct concrete provider, constructs the prompt using `PromptBuilder`, and streams the result.
- **Security:** API keys and Base URLs are stored in the SQLite database and never returned to the React frontend in plaintext. Backend strictly acts as a proxy/adapter.

## H. Local File / Document Model

The application strictly distinguishes three concepts:
1. **Native Documents**: Stored in SQLite, managed by the Editor.
2. **Imported External Files**: Read from the user's OS via browser APIs. They are NOT duplicated into SQLite.
3. **AI Context**: Explicitly selected text or external files explicitly attached by the user to an AI request.

**File Access Architecture (MVP):**
- **Formats:** `.md` and `.txt`. (DOCX and PDF are deferred as they require heavy backend parsing that disrupts the simple local-read workflow).
- **Import UX:** The frontend uses the standard File API (`<input type="file" multiple>`) or File System Access API (`showOpenFilePicker`) to let the user select files.
- **Persistence:** In MVP, imported files act as temporary, read-only session references. If the user refreshes, they must re-select external reference files.
- **Context Injection:** When the user selects an external file as context and asks the AI a question, the frontend reads the file contents into memory and attaches it to the `context_files` array in the API request. The AI strictly reads ONLY what is provided in this request. Unrestricted filesystem scanning is prohibited.

## I. Editor / AI Integration

- **Selection:** Lexical Plugin detects text selection and floats a toolbar.
- **Action:** Clicking "Rewrite", "Fix Grammar", or "Improve Description" sends the selected text (and any explicitly linked context files) to `/api/ai/rewrite`.
- **Diff/Review UI:** The proposed change is displayed in a floating Dialog or Side-Panel.
- **Accept/Reject:** If Accepted, the frontend executes a Lexical `REPLACE_TEXT_COMMAND` precisely on the original selection bounds. If Rejected, the modal closes. (Naive global text replacement is explicitly prohibited to prevent overwriting duplicate paragraphs).

## J. Technical Spikes

1. **Lexical Selection Replacement:**
   - *Question:* Can Lexical reliably replace a specific selected range asynchronously without losing node identity?
   - *Experiment:* Simulate a 2-second delay, then apply a text replacement to the previously recorded selection bounds.
2. **File System Access API vs input type="file":**
   - *Question:* Does `showOpenFilePicker()` provide a significantly better UX for holding file references than a standard file input?
   - *Experiment:* Implement a tiny React component that opens a file, stores the handle in state, and reads the text on demand.

## K. Error Handling

- **Provider Connection Failure:** Caught in `validate_connection()`. Returns 400 Bad Request to frontend.
- **Context Overflow:** Backend truncates context intelligently or returns a 413 Payload Too Large with a user-friendly error.
- **Editor Resilience:** The application is fundamentally a local text editor. AI timeouts or provider misconfigurations will never prevent the user from typing or saving native documents.

## L. Configuration

- Settings are largely moved to the SQLite database (AI Providers, active models).
- `.env` strictly contains structural variables:
  - `DATABASE_URL` (default: `sqlite+aiosqlite:///app.db`)
  - `VITE_API_URL` (default: `http://localhost:8000`)

## M. Repository/File Plan

**Create:**
- `backend/models/provider.py` (AI Provider DB model)
- `backend/services/ai_service.py` (Provider factory and orchestration)
- `backend/ai/providers/` (Base, Ollama, OpenAI)
- `backend/ai/prompt_builder.py`
- `prompts/rewrite.md`, `prompts/grammar.md`, `prompts/improve_description.md`
- `frontend/src/features/files/` (File picker logic)

## N. MVP Definition of Done

- [ ] Backend initializes SQLite with `projects`, `documents`, and `ai_providers` tables.
- [ ] User can add, configure, and switch AI providers (Ollama or OpenAI-compatible) from the UI.
- [ ] Provider API keys are secured in the backend.
- [ ] User can create native projects and documents that autosave to SQLite.
- [ ] User can open local `.md`/`.txt` files from their OS without them saving to the DB.
- [ ] User can explicitly select an imported file to be used as AI context.
- [ ] Lexical editor allows text selection -> trigger AI action (Rewrite, Grammar, Description).
- [ ] Backend dynamically reads `.md` prompt templates and maps the request to the correct template.
- [ ] AI streams response back to a diff/review UI.
- [ ] "Accept" replaces only the specific selected text in the editor.
- [ ] The AI system only ever reads the files explicitly passed in the HTTP request.

## O. Risks and Decisions

- **Decision (File Persistence):** We will not store imported file contents or metadata in SQLite. Browser security models make tracking absolute local paths impossible without native desktop bindings (Electron). For MVP, imported files are held in browser memory as session-based context.
- **Decision (File Parsing):** Restricted to `.md` and `.txt`. PDF/DOCX require either complex WASM parsers in the browser or uploading full files to the backend. This violates the lightweight MVP scope and is deferred.
- **Decision (Prompt Abstraction):** Frontend requests semantic actions (`operation: "rewrite"`). Backend owns the mapping to physical files (`prompts/rewrite.md`).

## P. What NOT to Build (Guardrails)

- Do **NOT** implement Qdrant, embeddings, or RAG.
- Do **NOT** implement automated recursive filesystem scanning.
- Do **NOT** send project data to a cloud provider unless the user explicitly configured and activated that provider.
- Do **NOT** store local File API blobs inside SQLite.
- Do **NOT** hardcode `qwen` or `ollama` in the AI Service logic (they can be seed data in the DB, but not hardcoded in Python).
- Do **NOT** build Electron wrappers for filesystem access.
