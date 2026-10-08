# Implementation Plan

Version: 2.0 (Updated 2026-10-08)

> **ARCHITECTURAL CHANGE NOTICE**
> The application architecture has shifted from a database-backed document model to a local filesystem-backed workspace model. The user's filesystem is the authoritative source of truth for all writing content.

## A. Core Technology Stack
- **Frontend:** React 19, TypeScript, Vite, TailwindCSS v4, Zustand, Lexical
- **Backend:** Python, FastAPI, SQLAlchemy, aiosqlite, HTTPX
- **Database:** SQLite (Metadata only)
- **Local AI Integration:** Ollama (default) / OpenAI-Compatible (LM Studio, vLLM)

## B. Application Architecture (Revised)
- **Filesystem Workspace:** The application acts as a local writing IDE. The user selects a local folder via the File System Access API (showDirectoryPicker()). This folder becomes the authoritative workspace.
- **SQLite Database:** Stores only application metadata (AI providers, settings).
- **Backend AI Layer:** Accepts explicit file context (context_files) and user prompts, compiles them using .md prompt templates, and streams responses back to the frontend.

## C. Implementation Phases

**Phase 1: Project Foundations (Completed)**
1. **Project Scaffolding:** Initialize FastAPI, SQLite, React, Vite, Tailwind.
2. **Database & API (Providers):** Implement AI Provider config storage.
3. **AI Abstraction Layer:** Build BaseAIProvider, OllamaProvider, OpenAICompatibleProvider, and PromptBuilder.
4. **Frontend Foundations:** Scaffold Zustand stores and Provider Settings UI.

**Phase 2: Filesystem Architecture Migration (Current)**
5. **Task 8: Filesystem Workspace Foundation:** 
   - Implement showDirectoryPicker() to select a workspace.
   - Persist the FileSystemDirectoryHandle in IndexedDB.
   - Refactor the Sidebar Explorer to recursively enumerate and display the local folder structure.
6. **Task 9: Filesystem-Backed Editor & Markdown Serialization:**
   - Update EditorWorkspace to open real .md/.txt files from the Explorer.
   - Implement robust Markdown <-> Lexical conversion logic.
   - Implement true File System Access API autosave (FileSystemFileHandle.createWritable()).
7. **Task 10: Unified AI Context Integration:**
   - Refactor RightPanel and context attachment to allow selecting any file from the workspace tree as explicit AI context.
   - Deprecate old SQLite Project/Document routes and models.

**Phase 3: AI Integration (Upcoming)**
8. **Task 11: Streaming AI Endpoints:** Create SSE routes that accept explicit file context, assemble prompts, and stream from the active provider.
9. **Task 12: Selection-Based AI Workflow:** Wire Editor text selection to AI rewrite endpoint, display inline/side-by-side diff.
10. **Task 13: AI Workspace:** Build chat UI allowing user to reference selected workspace files.
11. **Task 14: Error Handling & Polish:** Graceful degradation for offline/invalid models, connection validation.

## D. Database Design

Minimal SQLite Schema for MVP (using SQLAlchemy):

- **ai_providers**
  - id (UUID, PK)
  - 
ame (String)
  - provider_type (String)
  - ase_url (String, nullable)
  - pi_key (String, nullable)  *(Kept entirely in backend)*
  - default_model (String)
  - is_active (Boolean)
- **settings**
  - key (String, PK)
  - alue (String/JSON)

*(Note: The old projects and documents tables are officially deprecated and slated for removal).*

## E. API Implementation Plan

| Method | Route | Request Body | Response | Service |
|---|---|---|---|---|
| GET | /api/providers | - | List[ProviderDTO] | ProviderService |
| POST | /api/providers | CreateProvider | ProviderDTO | ProviderService |
| PUT | /api/providers/{id}/active | - | Success | ProviderService |
| POST | /api/ai/rewrite | { text, operation: "rewrite", context_files: [{name, content}] } | SSE Stream | AIService |
| POST | /api/ai/chat | { messages, context_files: [{name, content}] } | SSE Stream | AIService |

*(Note: Document saving happens entirely on the client-side via the File System Access API. The backend no longer handles document CRUD operations).*

## F. Local File / Workspace Model

1. **Workspace Folder**: The root folder selected by the user. Owns all files.
2. **Writing Documents**: .md and .txt files on disk. Loaded into Lexical for editing.
3. **AI Context**: Any file explicitly checked/attached by the user. Sent in the context_files array to the AI API.

## G. MVP Definition of Done

- [ ] User can select a local folder to open as the workspace.
- [ ] Sidebar Explorer accurately reflects the local filesystem tree.
- [ ] Workspace handle is persisted in IndexedDB and can be restored on reload (with permission).
- [ ] User can create, rename, and delete real files and folders.
- [ ] User can open .md files in Lexical and .txt files, and edits autosave back to disk.
- [ ] User can attach explicit workspace files as AI context.
- [ ] Lexical editor allows text selection -> trigger AI action.
- [ ] AI streams response back to a diff/review UI.
- [ ] "Accept" replaces only the specific selected text in the editor.

## H. What NOT to Build (Guardrails)

- Do **NOT** implement Qdrant, embeddings, or RAG.
- Do **NOT** implement automated recursive filesystem scanning by the AI.
- Do **NOT** store local File API blobs inside SQLite.
- Do **NOT** build Electron wrappers for filesystem access. Target modern web standards (Chromium File System Access API).
