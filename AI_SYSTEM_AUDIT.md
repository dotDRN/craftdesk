# Comprehensive AI System Audit: Local AI Writing Studio

**Auditor:** Senior AI Systems Engineer, RAG Architect, Backend Architect & Software Auditor  
**Date:** October 19, 2026  
**Repository Branch:** `dev` (Commit: `68776aa`)  
**Audit Target:** End-to-End AI System Pipeline, Context Assembly, Retrieval, SQLite Persistence, and Model Integration  

---

## A. Executive Summary

A comprehensive, evidence-based architectural audit of the **Local AI Writing Studio** repository was conducted. The audit traced the complete AI request and data pipeline—from Lexical editor UI events and Zustand state stores through HTTP transport, FastAPI controllers, prompt builders, database repositories, provider abstractions, and local inference models.

### Primary Architectural Findings

1. **AI Pipeline Reality — Working Direct Single-Turn LLM Gateway:**
   The repository contains a functioning, local-first single-turn LLM generation and streaming pipeline. The frontend (`ProposalPanel.tsx`, `ChatContainer.tsx`, `aiClient.ts`) connects via Server-Sent Events (SSE) to FastAPI backend routes (`/api/ai/rewrite`, `/api/ai/chat`), which invoke a hardened `OllamaProvider` (or `OpenAICompatibleProvider`). This was **verified in live runtime against local Ollama running `qwen3:8b`**.
2. **Context Assembly Reality — Naive Explicit Slicing, Zero Automatic Discovery:**
   AI context does not automatically inspect the workspace or manuscript. The AI only receives:
   - For Rewrites: The selected text (from Lexical selection) plus up to 500 characters of surrounding text (`contextBefore`/`contextAfter`), plus any files explicitly pinned by the user in `useContextStore`.
   - For Workspace Chat: The active conversation history from `localStorage` plus explicitly pinned files in `useContextStore`. **The currently active editor document is NOT automatically sent to AI Chat.**
3. **Retrieval, Search, and RAG Reality — Completely Absent:**
   There are **zero embeddings, zero vector databases, zero SQLite FTS5 full-text indexes, zero BM25 implementations, and zero semantic retrieval mechanisms** in application code. Semantic search, document indexing, chunking algorithms, entity extraction, and story intelligence are entirely nonexistent.
4. **SQLite Persistence Reality — Provider Config Table Only:**
   SQLite is configured via SQLAlchemy (`async_session`, `aiosqlite`) pointing to `writing_studio.db`. However, **it contains exactly one table: `ai_providers`**. SQLite does not store manuscripts, documents, projects, conversations, messages, context attachments, proposals, or memory. Manuscripts live on the user's local disk via the Chromium File System Access API; conversations live in browser `localStorage`; workspace handles and unsaved drafts live in browser `IndexedDB`.
5. **Prompting & Provider Framing Flaws:**
   - In `ProposalPanel.tsx`, the instruction is hardcoded to `'Improve phrasing, prose rhythm, and sensory details.'`, ignoring user customization.
   - In `/api/ai/chat`, multi-turn conversations are flattened into a single text blob (`User: ... \n\n Assistant: ...`) and sent to Ollama's raw `/api/generate` endpoint rather than `/api/chat`, forfeiting chat templates and native role framing.
   - For `OpenAICompatibleProvider`, multi-turn conversations are packed into a single user message (`{"role": "user", "content": prompt}`), breaking the OpenAI conversation schema.

---

## B. Actual Architecture Diagram

```mermaid
flowchart TD
    subgraph Browser ["Frontend (React 19 / TypeScript / Vite)"]
        subgraph EditorUI ["Lexical Editor & Selection"]
            Lexical["Lexical Rich-Text Editor"]
            SelPlugin["SelectionMenuPlugin.tsx"]
            FloatMenu["FloatingActionMenu.tsx"]
            PropPanel["ProposalPanel.tsx"]
        end

        subgraph ChatUI ["AI Workspace Chat"]
            ChatContainer["ChatContainer.tsx"]
            ChatSidebar["ChatSidebar.tsx"]
        end

        subgraph ContextState ["In-Memory Context Store"]
            ContextStore["useContextStore.ts<br/>(attachedFiles in memory)"]
            ManifestUI["ContextManifest.tsx<br/>(Pinned chips & token bar)"]
        end

        subgraph FrontendStores ["Browser Persistence"]
            WorkspaceStore["useWorkspaceStore.ts"]
            IndexedDB[("Browser IndexedDB<br/>• workspace-root handle<br/>• DraftManager backups")]
            LocalStorage[("Browser localStorage<br/>• writing-studio-conversations<br/>• UI & theme settings")]
            LocalDisk[("Local Filesystem<br/>(.md, .txt, .docx via<br/>File System Access API)")]
        end

        subgraph HTTPClient ["Frontend API Layer"]
            AIClient["aiClient.ts<br/>(fetch + readEventStream SSE reader)"]
        end
    end

    subgraph Backend ["Backend (FastAPI / Python 3.14)"]
        subgraph Routes ["FastAPI Routers"]
        MainApp["app/main.py"]
        AIRoute["api/routes/ai.py<br/>• POST /api/ai/rewrite<br/>• POST /api/ai/chat"]
        ProvRoute["api/routes/providers.py<br/>• GET/POST/PUT/DELETE /api/providers"]
    end

    subgraph Services ["Service & Repo Layer"]
        AIService["services/ai_service.py"]
        PromptBuilder["ai/prompt_builder.py<br/>(loads prompts/*.md & regex replaces)"]
        ProvRepo["repositories/provider_repository.py"]
    end

    subgraph DB ["SQLite Engine"]
        SQLiteEngine[("SQLite: writing_studio.db<br/>• ai_providers ONLY")]
    end

    subgraph Adapters ["AI Provider Adapters"]
        OllamaAdapter["ai/providers/ollama_provider.py<br/>(httpx -> /api/generate)"]
        OpenAIAdapter["ai/providers/openai_provider.py<br/>(httpx -> /chat/completions)"]
    end
end

    subgraph Inference ["Local / Remote Inference"]
        LocalOllama["Local Ollama daemon (:11434)<br/>• qwen3:8b (completion)<br/>• nomic-embed-text (unused)"]
        RemoteOpenAI["OpenAI-Compatible Remote Endpoint<br/>(Optional / Configured)"]
    end

    %% Wiring
    Lexical --> SelPlugin
    SelPlugin --> FloatMenu
    FloatMenu --> PropPanel
    PropPanel --> AIClient
    ChatContainer --> AIClient

    ContextStore --> ManifestUI
    ContextStore -.->|getCompiledContext()| PropPanel
    ContextStore -.->|getCompiledContext()| ChatContainer

    WorkspaceStore <--> LocalDisk
    WorkspaceStore <--> IndexedDB
    ChatContainer <--> LocalStorage

    AIClient -->|POST /api/ai/rewrite SSE| AIRoute
    AIClient -->|POST /api/ai/chat SSE| AIRoute

    MainApp --> AIRoute
    MainApp --> ProvRoute
    AIRoute --> AIService
    ProvRoute --> ProvRepo

    AIService --> PromptBuilder
    AIService --> ProvRepo
    ProvRepo <--> SQLiteEngine

    AIService --> OllamaAdapter
    AIService --> OpenAIAdapter

    OllamaAdapter <-->|POST /api/generate SSE| LocalOllama
    OpenAIAdapter <-->|POST /chat/completions SSE| RemoteOpenAI

    %% Highlight Missing Components
    subgraph AbsentSubsystems ["COMPLETELY ABSENT / DISCONNECTED"]
        VectorDB["❌ Vector Database / sqlite-vec / Qdrant"]
        FTS["❌ SQLite FTS5 / Full-Text Index"]
        RAG["❌ Document Chunker & Semantic Retrieval"]
        StoryBrain["❌ Manuscript-Wide Story Intelligence / Memory"]
    end
    style AbsentSubsystems fill:#ffebee,stroke:#c62828,stroke-dasharray: 5 5
```

---

## C. AI Workflow Traces

### Workflow 1: Selection-Based Rewriting (`rewrite`, `expand`, `condense`)

1. **User Interaction:** User highlights text in Lexical editor (`LexicalEditorComponent.tsx`).
2. **Frontend State & Snapshot:**
   - `SelectionMenuPlugin.tsx` (lines 26–97) listens for `SELECTION_CHANGE_COMMAND`.
   - Extracts `selectedText`, `startOffset`, `endOffset`, and calls `extractSurroundingContext` to grab up to 500 characters of `contextBefore` and `contextAfter`.
   - Records current buffer version (`useProposalStore.getState().currentBufferVersion`).
   - Renders `FloatingActionMenu.tsx`. User selects "Rewrite" (or Expand / Condense).
3. **Context Assembly:**
   - `ProposalPanel.tsx` (lines 84–112) is mounted.
   - Reads `compiledContext = useContextStore.getState().getCompiledContext()`.
   - Merges surrounding text and pinned notes into `fullContext`:
     `[Surrounding Text]:\n{contextBefore}\n[Selection]\n{contextAfter}\n\n[Attached Reference Notes]:\n{compiledContext}`.
4. **API Transport:**
   - Calls `aiClient.streamRewrite()` (`frontend/src/api/aiClient.ts` line 167).
   - Issues `POST /api/ai/rewrite` with body:
     ```json
     {
       "selection": "Selected text",
       "operation": "rewrite",
       "instruction": "Improve phrasing, prose rhythm, and sensory details.",
       "context": "...",
       "temperature": 0.7
     }
     ```
5. **Backend Processing:**
   - `backend/api/routes/ai.py` (lines 15–79) receives `RewriteRequest`.
   - Fetches active provider from `AIService` -> `ProviderRepository` -> SQLite `ai_providers`.
   - Calls `PromptBuilder.build_prompt('rewrite', selection=..., instruction=..., context=...)`.
   - `PromptBuilder` (`ai/prompt_builder.py` lines 86–93) applies `truncate_context(max_chars=12000)` to the context.
   - Loads markdown template `backend/prompts/rewrite.md` and substitutes `{{instruction}}`, `{{selection}}`, `{{context}}`.
6. **Inference Execution:**
   - Invokes `provider.generate_stream(prompt, options=AIRequestOptions(temperature=0.7, think=False))`.
   - In `OllamaProvider` (`ai/providers/ollama_provider.py` lines 103–171), sends `POST http://localhost:11434/api/generate` with `stream=True`.
7. **Streaming & Frontend Delivery:**
   - Yields Server-Sent Events: `data: {"type": "start"}\n\n`, then tokens `data: {"type": "token", "content": "..."}\n\n`, then `data: {"type": "done"}\n\n`.
   - `aiClient.ts` parses chunks via `readEventStream()`.
   - `appendToken()` updates `useProposalStore.proposedText`.
8. **Review & Persistence:**
   - `WordDiffView.tsx` computes a word-level diff (`diffWordsWithSpace`) comparing `originalText` to `proposedText`.
   - User clicks "Accept Proposal":
     - `ProposalPlugin.tsx` checks if `store.currentBufferVersion === snapshot.bufferVersion`.
     - If unstale, dispatches `APPLY_PROPOSAL_COMMAND`, calls `restoreSnapshotSelection(snapshot)` and `$insertNodes([$createTextNode(proposedText)])`.
     - The editor marks the workspace tab dirty (`isDirty = true`).
     - Auto-save timer persists modified text back to the local `.md` file on disk via `BrowserFileSystemAdapter`.
     - SQLite is **never touched**.

---

### Workflow 2: Grammar Correction & Description Improvement

1. **User Interaction:** User selects text; selects "Fix Grammar" or "Improve Description" from `FloatingActionMenu`.
2. **Frontend State:** `useProposalStore.setSnapshot(snapshot, 'grammar')` or `'improve_description'`.
3. **Context Assembly:** Same surrounding text + pinned context assembled in `ProposalPanel.tsx`.
4. **API Request:** Same endpoint `POST /api/ai/rewrite`, with `operation: "grammar"` or `operation: "improve_description"`.
5. **Backend Processing Differences:**
   - `backend/api/routes/ai.py` (lines 22–35, 50–55) resolves `op_def = get_operation('grammar')`.
   - Sets temperature to `op_def.default_temperature` (`0.2` for grammar, `0.7` for improve_description).
   - Loads `grammar.md` or `improve_description.md`.
   - **Crucial difference:** For non-rewrite operations, `instruction` is omitted from template arguments. Only `{{selection}}` and `{{context}}` are interpolated.
6. **Inference & Application:** Identical SSE stream -> WordDiffView -> Accept/Reject via `ProposalPlugin.tsx`.

---

### Workflow 3: AI Workspace Chat

1. **User Interaction:** User navigates to Right Panel "AI Workspace / Chat" tab (`ChatContainer.tsx`), types query, presses Enter.
2. **Frontend State:**
   - User message added to `useChatStore` via `addMessage({ role: 'user', content: trimmed })`.
   - Persisted immediately to browser `window.localStorage` under key `writing-studio-conversations`.
3. **Context Assembly:**
   - Reads `useContextStore.getState().getCompiledContext()`.
   - **CRITICAL OMISSION:** Does NOT read the active Lexical editor buffer or active workspace file. If no files are pinned in `ContextManifest`, context is `undefined`.
4. **API Transport:**
   - `aiClient.streamChat()` sends `POST /api/ai/chat` with:
     ```json
     {
       "messages": [
         { "role": "user", "content": "How do I describe this castle?" }
       ],
       "context": "=== FILE: notes.md ===\nCastle description notes...",
       "temperature": 0.7
     }
     ```
5. **Backend Processing:**
   - `backend/api/routes/ai.py` (lines 82–140) receives `ChatRequest`.
   - Context handling:
     ```python
     if req.context:
         bounded_context = ai_service.prompt_builder.truncate_context(req.context)
         system_parts.append(f"Context:\n{bounded_context}")
     ```
   - System messages in `req.messages` are appended to `system_parts`.
   - Multi-turn conversation flattening:
     ```python
     non_system = [m for m in req.messages if m.role != "system"]
     prompt = "\n\n".join(f"{m.role.capitalize()}: {m.content}" for m in non_system)
     ```
6. **Model Invocation:**
   - In `OllamaProvider.generate_stream(prompt, system_prompt=system_prompt, options=...)`:
     - Calls Ollama's raw `/api/generate` with `prompt` set to the concatenated text, and `system` set to `system_prompt`.
     - **Does NOT invoke `/api/chat`**.
7. **Frontend Streaming & Proposal Insertion:**
   - Tokens stream into `useChatStore.appendStreamToken()`.
   - When done, `finishStream()` appends the assistant message to `useChatStore.messages` and serializes to `localStorage`.
   - User can click "Insert as Proposal" on the assistant message:
     - Dispatches `mountProposal(snapshot, message.content)` in `useProposalStore`.
     - Opens `ProposalPanel.tsx` to insert the response into the active editor buffer at the cursor.

---

### Workflow 4: Manuscript-Wide Analysis or Story Intelligence Functionality

- **Trace Result: NOT IMPLEMENTED / ABSENT.**
- Inspection across all backend and frontend files reveals:
  - No chapter aggregation routes.
  - No scene analysis, narrative arc tracker, or character consistency checker.
  - The backend has zero visibility into workspace folders.
  - The frontend can only send files that fit into the in-memory `useContextStore` (max 8,192 tokens budget). A manuscript exceeding ~30,000 words cannot even be pinned without triggering hard safety errors (`File exceeds 50,000 word safety limit`).

---

### Workflow 5: Summarization, Memory, Retrieval, or Indexing Workflow

- **Trace Result: NOT IMPLEMENTED / ABSENT.**
- Inspection confirms:
  - `backend/retrieval/` contains only an empty `__init__.py`.
  - `backend/analysis/` contains only an empty `__init__.py`.
  - No background indexing tasks, workers, or Celery/RQ jobs exist.
  - No summarization prompts or memory rollups exist.
  - No FTS5 or vector database exists.

---

## D. Context-Source Matrix

| Context Source | Status | Collection Method | Storage & Persistence | Inclusion Conditions | Reaches Prompt? | Evidence |
|---|---|---|---|---|---|---|
| **Currently selected text** | Implemented | Lexical range selection | In-memory (`useProposalStore.activeSnapshot`) | When user selects text in editor | Yes (`{{selection}}`) | `SelectionMenuPlugin.tsx#L82-96`, `ai/routes/ai.py#L46-55` |
| **Surrounding text** | Implemented | `extractSurroundingContext()` (500 chars before/after) | In-memory (`SelectionSnapshot.contextBefore/After`) | When user initiates rewrite proposal | Yes (prepended to `context`) | `types/selection.ts#L22-55`, `ProposalPanel.tsx#L102-111` |
| **Active document (entire)** | **Unsupported** | None | Local filesystem / Lexical state | Never automatically included | No | Verified: `ChatContainer.tsx#L109` only calls `getCompiledContext()` |
| **Other open workspace tabs** | **Unsupported** | None | Local filesystem / IndexedDB | Never automatically included | No | Verified: `openTabs` in `useWorkspaceStore` not referenced in AI payload |
| **Explicitly pinned files** | Implemented | User clicks pin icon in `Sidebar.tsx` or imports in `ContextManifest.tsx` | In-memory Zustand (`useContextStore.attachedFiles`) — **Lost on refresh** | Attached files in `useContextStore` | Yes (`{{context}}` / `Context:\n...`) | `Sidebar.tsx#L144-169`, `useContextStore.ts#L87-127`, `ai/routes/ai.py#L48` |
| **Project writing rules** | **Unsupported** | None | None | None | No | No rule entities exist in SQLite or frontend |
| **Character & worldbuilding notes** | Manual only | Only if manually pinned as a file in sidebar | Same as attached files | When user pins file | Yes (if pinned) | Treated purely as generic attached text |
| **Previous chapters / scenes** | Manual only | Only if manually pinned as a file in sidebar | Same as attached files | When user pins file | Yes (if pinned) | No automatic chapter ordering or retrieval |
| **Conversation history** | Implemented (Chat only) | Loaded from `useChatStore.messages` | Browser `localStorage` (`writing-studio-conversations`) | Included in `POST /api/ai/chat` | Yes (flattened) | `useChatStore.ts#L55-69`, `ai/routes/ai.py#L112-114` |
| **Conversation summaries** | **Unsupported** | None | None | None | No | No summarization logic exists |
| **Persisted project memory** | **Unsupported** | None | None | None | No | No memory store exists |
| **Search results / retrieved passages** | **Unsupported** | None | None | None | No | No search engine or RAG retriever exists |
| **Automatically discovered workspace files** | **Unsupported** | None (Backend has no filesystem access) | Local disk via Chromium file handles | None | No | Backend cannot access browser file handles |

---

## E. Retrieval Capability Matrix

| Technique | Code Found | Called in Prod Path | Runtime Verified | Storage | Audit Finding |
|---|---|---|---|---|---|
| **Explicit Context Attachments** | Yes | Yes | **Verified** | In-memory Zustand (`useContextStore`) | Files pinned by user in sidebar or imported via file picker are concatenated into prompt `context`. Reset on page reload. |
| **Active-Document Context** | Partial | Partial | **Verified** | In-memory Lexical snapshot | Only 500 characters of surrounding text are sent for rewrites. Entire active document is never sent to chat. |
| **Full-Text Search (FTS5 / SQLite)** | **No** | No | No | None | No `MATCH`, no FTS virtual tables, no full-text search indexing in SQLite. |
| **Semantic Search** | **No** | No | No | None | No semantic search code exists in frontend or backend. |
| **Embeddings Generation** | **No** | No | No | None | No embedding calls exist. Local Ollama has `nomic-embed-text:latest` installed, but application never invokes `/api/embeddings`. |
| **Vector Storage** | **No** | No | No | None | No vector extension (`sqlite-vec`, `sqlite-vss`), no Qdrant, no Chroma, no FAISS. |
| **Text Chunking** | Partial | Yes | **Verified** | In-memory | Naive string slicing only: `compileContextFiles` truncates at `maxTokens`, `PromptBuilder.truncate_context` truncates at 12,000 characters. No chunk overlap or semantic splitting. |
| **RAG Prompt Injection** | **No** | No | No | None | No retrieval-augmented generation pipeline. The `{{context}}` variable only receives manually pinned files. |
| **Conversation Summaries** | **No** | No | No | None | Conversations grow unbounded in `localStorage`. No sliding window or summary generation. |
| **Persistent Project Memory** | **No** | No | No | None | No memory models or tables exist. |
| **Entity / Relationship Extraction** | **No** | No | No | None | No NER or character extraction logic. |
| **Story Timeline Analysis** | **No** | No | No | None | No temporal or narrative pacing analysis. |

---

## F. SQLite and Data Persistence Audit

### 1. Database Configuration & Lifecycle

- **Engine & Session:** Configured in `backend/database/database.py` using `create_async_engine(settings.database_url)` and `async_sessionmaker(class_=AsyncSession, expire_on_commit=False)`.
- **Database Path Resolution:**
  `backend/config/settings.py` sets:
  ```python
  DEFAULT_DATABASE_URL = "sqlite+aiosqlite:///./writing_studio.db"
  ```
  > [!WARNING]
  > **Relative Path Vulnerability:** The database path `./writing_studio.db` is relative to the process's Current Working Directory (CWD). If the backend is started from `d:\CS Projects\writing-ai`, it connects to `d:\CS Projects\writing-ai\writing_studio.db`. If started from `d:\CS Projects\writing-ai\backend`, it connects to `d:\CS Projects\writing-ai\backend\writing_studio.db`.
- **Orphaned Database Discovered:** Static and runtime inspection revealed two database files in `backend/`:
  - `backend/writing_studio.db`: Size 24 KB. Contains table `ai_providers` with 1 active record (`Local Ollama`, `qwen3:8b`).
  - `backend/app.db`: Size 28 KB. Contains table `ai_providers` with 3 records (`Local Ollama`, `Cloud OpenAI`). Orphaned artifact from an earlier development phase.
- **Foreign Key Enforcement:** Foreign keys are **not enabled** (`PRAGMA foreign_keys = ON` is never issued). However, there is only one table, so no foreign keys exist anyway.
- **Migrations:** No Alembic or database migration system exists. Schema generation relies entirely on `Base.metadata.create_all` during FastAPI `lifespan` startup.

### 2. Real Tables and Schema Inventory

Inspection of the SQLite schema via `PRAGMA table_info` confirmed **exactly one table**:

```sql
CREATE TABLE ai_providers (
    id VARCHAR PRIMARY KEY,
    name VARCHAR NOT NULL,
    provider_type VARCHAR NOT NULL,  -- 'ollama' or 'openai_compatible'
    base_url VARCHAR,
    api_key VARCHAR,
    default_model VARCHAR NOT NULL,
    is_active BOOLEAN
);
```

### 3. Read / Write Path Audit

- **What SQLite Reads/Writes:**
  - `GET /api/providers`: Reads from `ai_providers` via `ProviderRepository.get_all()`.
  - `POST /api/providers`: Inserts into `ai_providers` via `ProviderRepository.create()`.
  - `PUT /api/providers/{id}/active`: Updates `is_active` flags.
  - `DELETE /api/providers/{id}`: Deletes provider; activates remaining provider if active was deleted.
  - `POST /api/ai/rewrite` & `POST /api/ai/chat`: Reads active provider configuration from `ai_providers`.
- **What SQLite NEVER Stores:**
  - Documents, manuscript chapters, scenes, revisions: **None**.
  - Chat conversations and messages: **None** (stored in `localStorage`).
  - Context attachments: **None** (stored in frontend memory).
  - Prompts: **None** (stored as filesystem markdown files in `prompts/`).

### 4. Source-of-Truth Separation

The repository strictly enforces a separation of concerns:
- **Local Filesystem:** Source of truth for writing documents (`.md`, `.txt`, `.docx`), accessed exclusively via Chromium File System Access API in the frontend.
- **Browser IndexedDB:** Source of truth for directory handles (`idb-keyval` under `'workspace-root'`) and crash-recovery drafts (`DraftManager`).
- **Browser localStorage:** Source of truth for multi-turn chat conversations (`'writing-studio-conversations'`) and UI layout preferences (`'writing-studio-ui-layout'`).
- **SQLite (`writing_studio.db`):** Source of truth for AI provider endpoints and default models.
- **Backend Codebase (`prompts/`):** Source of truth for prompt templates.

---

## G. AI Provider and Prompt Construction Audit

### 1. Provider Implementations

The system implements two concrete provider adapters adhering to `BaseAIProvider` protocol:

1. **`OllamaProvider` (`backend/ai/providers/ollama_provider.py`):**
   - Communicates with Ollama over HTTP using `httpx.AsyncClient`.
   - Endpoint used: `POST {base_url}/api/generate`.
   - Payload options mapped: `temperature`, `top_p`, `num_predict` (from `max_tokens`), `stop`, and `think=False`.
   - Diagnostic health check implemented via `GET {base_url}/api/tags`.
   - Error handling: Maps HTTP/network errors to `AIProviderConnectionError`, `AIProviderTimeoutError`, or `AIProviderError`.
2. **`OpenAICompatibleProvider` (`backend/ai/providers/openai_provider.py`):**
   - Communicates with OpenAI-compatible endpoints via `POST {base_url}/chat/completions`.
   - Diagnostic health check implemented via `GET {base_url}/models`.
   - Auth: Sends `Authorization: Bearer {api_key}` header.

### 2. Prompt Assembly & Variable Interpolation

`PromptBuilder` (`backend/ai/prompt_builder.py`):
- Resolves templates from `backend/prompts/` or root `prompts/`.
- Five editing templates exist: `rewrite.md`, `grammar.md`, `improve_description.md`, `expand.md`, `condense.md`.
- Substitution engine uses regex `\{\{\s*([a-zA-Z0-9_]+)\s*\}\}`.
- Validates that all required placeholders in the template are provided in `kwargs` (except `OPTIONAL_VARS = {"context"}`).
- Truncation rule: Context is hard-truncated to 12,000 characters (~3,000 tokens) via `truncate_context(max_chars=12000)`.

### 3. Prompt Construction Defects Identified

1. **Hardcoded Instruction in Frontend:**
   In `frontend/src/components/proposal/ProposalPanel.tsx` (line 117):
   ```typescript
   instruction: 'Improve phrasing, prose rhythm, and sensory details.'
   ```
   The user cannot provide custom rewrite instructions in the UI; the hardcoded string is always sent.
2. **Improper Role Framing for Multi-Turn Chat:**
   In `backend/api/routes/ai.py` (lines 112–114):
   ```python
   prompt = "\n\n".join(f"{m.role.capitalize()}: {m.content}" for m in non_system_messages)
   ```
   - For Ollama: `prompt` is sent to raw `/api/generate`. The model does not see native chat template tokens (e.g. `<|im_start|>user...<|im_end|>`).
   - For OpenAI: In `backend/ai/providers/openai_provider.py` (line 47), `messages.append({"role": "user", "content": prompt})`. The entire multi-turn transcript is shoved into a single user message rather than maintaining discrete `{"role": "user"}` and `{"role": "assistant"}` messages.
3. **No Unbounded Chat Token Protection:**
   The chat endpoint performs `truncate_context` on the pinned files, but **does not truncate or bound the conversation messages**. A user with 100 chat messages will eventually exceed the model's context window, causing inference crashes or silent context loss.
4. **Prompt Injection Risk:**
   Pinned reference documents are injected raw into `{{context}}`. While the templates include `# Rules` such as `Do NOT add new information not present in the original text`, there is no delimiter or sanitization isolating untrusted document content from instruction hierarchy.

---

## H. Test and Runtime Verification Results

### 1. Test Suite Verification

| Test Suite | Command | Total | Passed | Failed | Status | What It Proves | What It Does NOT Prove |
|---|---|:---:|:---:|:---:|:---:|---|---|
| **Backend Unit & Route Tests** | `uv run --project backend pytest` | 50 | 50 | 0 | **PASS** | Proves SSE formatting, prompt builder interpolation, provider serialization, and CRUD logic using mocks. | Does not test real Ollama/OpenAI network calls (mocks were used). |
| **Frontend Unit & Integration Tests** | `npm test` (`vitest run`) | 184 | 184 | 0 | **PASS** | Proves Lexical editor mounting, proposal review, word diff, conflict detection, format adapters, and chat store in happy-dom. | Does not test real browser File System Access API or live backend API. |

### 2. Live Runtime Verification (Safe Local Inference)

- **Local Ollama Daemon:** Verified running at `http://localhost:11434`.
- **Installed Models:** `qwen3:8b` (8.2B, context length 40,960) and `nomic-embed-text:latest` (137M).
- **Runtime Inference Smoke Test:**
  - Initialized `AIService` with active provider from `writing_studio.db` (`Local Ollama`, `qwen3:8b`).
  - Executed operation: `grammar` with input `"He go home yesterday."`.
  - Template loaded: `backend/prompts/grammar.md`.
  - Output returned from model: `"He goes home yesterday."` (Execution time: 1.28s, 0 errors).
  - **Verdict:** **Confirmed and verified at runtime.** The local AI generation path is fully functional.

---

## I. Prioritized Findings

### Finding 1: Multi-Turn Chat Flattening Breaks Model Conversation Framing
- **ID:** `AI-F01`
- **Severity:** High
- **Category:** AI Pipeline / Provider Integration
- **Description:** Multi-turn chat messages are concatenated into a single plain-text string and passed to completion endpoints rather than native chat completions.
- **Evidence:**
  - `backend/api/routes/ai.py` lines 112–114: `prompt = "\n\n".join(f"{m.role.capitalize()}: {m.content}" for m in non_system_messages)`.
  - `backend/ai/providers/ollama_provider.py` lines 36–40: Calls `/api/generate` instead of `/api/chat`.
  - `backend/ai/providers/openai_provider.py` lines 47–51: Adds only one `user` message with the concatenated prompt.
- **Actual Impact:** Degrades model conversational coherence, causes confusion between user and assistant turns, and ignores model-specific chat tokenizers.
- **Recommended Correction:** Refactor `BaseAIProvider` and concrete adapters to support native `chat(messages: list[ChatMessage], options)` calling `/api/chat` for Ollama and passing discrete message objects to OpenAI.
- **Risk:** Low; standardizes provider abstractions.

---

### Finding 2: Active Document Context is Never Provided to AI Workspace Chat
- **ID:** `AI-F02`
- **Severity:** High
- **Category:** Context Collection & Assembly
- **Description:** When the user chats in the AI Workspace, the system only sends pinned files from `useContextStore`. The active document currently open in the Lexical editor is completely invisible to the chat.
- **Evidence:**
  - `frontend/src/components/chat/ChatContainer.tsx` line 109:
    ```typescript
    const context = useContextStore.getState().getCompiledContext();
    ```
  - `ChatContainer.tsx` makes zero queries to `useWorkspaceStore.openTabs` or Lexical's active editor state.
- **Actual Impact:** Users asking "What should happen next in this chapter?" or "Critique my opening paragraph" receive generic hallucinations because the AI cannot see the text they are writing.
- **Recommended Correction:** Add an option (or automatic inclusion) to include the active tab's clean snapshot / editor text in the chat request payload under an `activeDocument` context block.
- **Risk:** Low; purely frontend context payload assembly.

---

### Finding 3: Hardcoded Rewrite Instruction in Frontend Proposal Panel
- **ID:** `AI-F03`
- **Severity:** Medium
- **Category:** Prompt Construction
- **Description:** The `ProposalPanel` hardcodes the rewrite instruction, preventing users from giving specific instructions to the model.
- **Evidence:**
  - `frontend/src/components/proposal/ProposalPanel.tsx` line 117:
    ```typescript
    instruction: 'Improve phrasing, prose rhythm, and sensory details.',
    ```
- **Actual Impact:** Users cannot prompt the AI to "Make this dialogue snappier" or "Translate to informal tone"; all general rewrites run with the same static instruction.
- **Recommended Correction:** Add a custom instruction input field to `ProposalPanel.tsx` or `FloatingActionMenu.tsx` and pass the user's custom string in `payload.instruction`.
- **Risk:** Low; UI input enhancement.

---

### Finding 4: Database Path CWD-Dependency and Orphaned Database Files
- **ID:** `AI-F04`
- **Severity:** Medium
- **Category:** SQLite Persistence
- **Description:** The SQLite database path is defined as `./writing_studio.db` relative to CWD. In addition, an orphaned `app.db` exists in `backend/` with stale configuration.
- **Evidence:**
  - `backend/config/settings.py` line 4: `DEFAULT_DATABASE_URL = "sqlite+aiosqlite:///./writing_studio.db"`.
  - Discovered files: `backend/writing_studio.db` (active) and `backend/app.db` (orphaned).
- **Actual Impact:** Launching the backend from different working directories creates multiple split SQLite databases, resetting provider configurations unexpectedly.
- **Recommended Correction:** Anchor `database_url` to an absolute path resolved relative to `settings.py` or a dedicated user app data directory (e.g. `Path(__file__).resolve().parent.parent / "writing_studio.db"`), and remove or archive `backend/app.db`.
- **Risk:** Low; configuration stability improvement.

---

### Finding 5: Plaintext API Key Storage in SQLite
- **ID:** `AI-F05`
- **Severity:** Medium
- **Category:** Security & Privacy
- **Description:** Remote provider API keys (such as OpenAI keys) are stored in plaintext in the SQLite `ai_providers` table.
- **Evidence:**
  - `backend/database/database.py` line 29: `api_key: Mapped[Optional[str]] = mapped_column(String, nullable=True)`.
  - Verified by inspection script: API keys are stored directly as plain strings.
- **Actual Impact:** Any local process or unauthorized user with read access to the database file can extract active API keys.
- **Recommended Correction:** Encrypt API keys using OS keyring/DPAPI or symmetric key encryption (e.g., `cryptography.fernet`) before writing to SQLite, or advise local-only inference.
- **Risk:** Low to Medium; key management refinement.

---

## J. Recommended Implementation Roadmap

### P0 — Correctness, Data Integrity, and Privacy Issues
1. **Fix Multi-Turn Chat Framing (`AI-F01`):** Update `OllamaProvider` to use `/api/chat` and `OpenAICompatibleProvider` to pass discrete role messages.
2. **Anchor SQLite Path to Absolute Location (`AI-F04`):** Prevent split database files across different terminal launch directories.
3. **Protect Unbounded Chat History:** Implement a sliding window or max token budget on chat history in `backend/api/routes/ai.py` so long conversations do not exceed model context limits.

### P1 — Complete and Stabilize Existing AI Workflows
1. **Inject Active Document Context into Chat (`AI-F02`):** Allow the user to toggle "Include active document" in AI Workspace chat so the assistant can see the manuscript.
2. **Enable Custom Rewrite Instructions (`AI-F03`):** Add an instruction input to the floating menu / proposal panel.
3. **Persist Attached Context References:** Save pinned file references in `localStorage` or `IndexedDB` so context attachments survive browser page reloads.

### P2 — Improve Context Collection, Search, and Retrieval
1. **Implement SQLite FTS5 Full-Text Search:**
   - Index workspace markdown documents into an FTS5 virtual table.
   - Allows instant keyword and phrase search across all chapters and notes without heavy AI infrastructure.
2. **Deterministic Document Metadata Index:**
   - Store chapter order, word counts, and modified timestamps in SQLite to support structured manuscript navigation.

### P3 — Add Semantic Retrieval and Story Intelligence (When Justified)
1. **Local Embeddings via Ollama (`nomic-embed-text`):**
   - Leverage the already installed `nomic-embed-text` model to embed scenes and character notes.
   - Store embeddings in an embedded vector format (`sqlite-vec` extension).
2. **Hybrid Retrieval (BM25 + Dense Cosine Similarity):**
   - Combine FTS5 keyword matching with vector embeddings for story search.
3. **Manuscript Intelligence Workflows:**
   - Automated timeline extraction and character relationship tracker.

---

## K. Architecture Decision: Retrieval & Vector Strategy

### Analysis of Current State & Manuscript Scale
- Typical fiction manuscripts range from 50,000 to 120,000 words (~200 to 500 KB of text across 20–50 chapter files).
- Modern local models (such as the installed `qwen3:8b`) feature context windows of **40,960 tokens** (~30,000 words).
- Currently, the application has **zero retrieval systems**; all context is manually pinned files passed as raw text.

### Architectural Recommendation
> [!IMPORTANT]
> **Decision: Defer Standalone Vector Databases (e.g. Qdrant / Chroma). Implement SQLite FTS5 First, followed by Embedded `sqlite-vec`.**

1. **Why NOT a standalone vector database (Qdrant / Chroma / Pinecone):**
   - Running a separate daemon (like Qdrant) violates the "zero-friction, distraction-free desktop app" requirement for writers.
   - Manuscript scale (under 1 MB of text) is several orders of magnitude below the threshold where external vector servers provide performance benefits.
2. **Step 1 (Immediate): SQLite FTS5 Full-Text Search:**
   - Zero additional dependencies; SQLite is already installed and running.
   - Provides sub-millisecond search across all manuscript scenes and world notes for exact keywords, dialogue phrases, character names, and locations.
3. **Step 2 (Future Semantic RAG): Embedded `sqlite-vec` + Local Ollama Embeddings:**
   - Use the already installed `nomic-embed-text:latest` model via Ollama.
   - Store vector embeddings directly inside the existing SQLite database using the lightweight `sqlite-vec` C extension.
   - Maintains a single-file portable database without extra background services or cloud dependencies.

---

## L. Overall Scorecard & Verdict

| Dimension | Rating | Confidence | Rationale |
|---|:---:|:---:|---|
| **AI Pipeline Completeness** | **Good** | High | Single-turn rewrite and chat streaming SSE work reliably. Verified with real local Ollama model. Multi-turn chat message framing needs structural improvement. |
| **Context Quality** | **Fair** | High | Pinned file attachment and surrounding text extraction work, but active document is excluded from chat, and context is lost on page reload. |
| **Retrieval Capabilities** | **None** | High | Completely absent. Zero search, zero embeddings, zero vector storage, zero semantic RAG. |
| **Persistence Reliability** | **Good** | High | Filesystem-first IDE approach works cleanly. Browser IndexedDB protects unsaved drafts and directory handles. LocalStorage protects chat history. |
| **SQLite Correctness** | **Fair** | High | Engine and session lifecycle work properly, but only one table (`ai_providers`) exists. Database path is relative to CWD, creating split-database risks. |
| **Prompt Construction** | **Good** | High | Clean markdown template engine with variable validation and context truncation. Hardcoded instruction in rewrite panel limits flexibility. |
| **Provider Integration** | **Good** | High | Clean abstraction protocol with robust timeout and connection diagnostics for both Ollama and OpenAI-compatible providers. |
| **Local Privacy** | **Excellent** | High | All inference and files remain local by default. No telemetry or unauthorized external calls detected. |
| **Performance & Reliability** | **Good** | High | Backend unit tests pass in 1.54s; frontend vitest suite (184 tests) passes in 18s; live Ollama response returned in 1.28s. |
| **Test Coverage** | **Good** | High | 50 backend tests and 184 frontend tests provide high coverage of UI state, formatting adapters, and mock streaming pipelines. |
| **Production Readiness** | **Fair (MVP)** | High | Ready as a local-first single-turn writing editor MVP; not ready for autonomous or manuscript-scale story intelligence. |

---

*Report saved to `AI_SYSTEM_AUDIT.md`. Audit completed without modifying application source code.*
