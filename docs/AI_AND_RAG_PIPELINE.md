# AI & Hybrid RAG Pipeline

CraftDesk combines **heading-aware structural chunking**, **hybrid lexical + dense vector retrieval**, **strict token budgeting**, **two-stage intent routing**, and **permission-gated tool execution** so local models with tight context windows (`4K`–`12K` tokens) behave reliably over multi-chapter manuscripts.

---

## 1. Workspace Indexing & Delta Sync

To avoid re-indexing an entire book on every keystroke, workspace synchronization uses SHA-256 content hashes:

1. **Change Detection (`POST /api/projects/{project_id}/index/check`):**
   - `WorkspaceIndexSync.ts` collects `(relative_path, content_hash, word_count, last_modified_ms)` from the workspace folder and sends the manifest to the backend.
   - The backend compares hashes against `workspace_documents` in SQLite and returns only `stale_or_missing_paths` and `deleted_paths`.
2. **Structural Chunking (`backend/retrieval/chunker.py` — `StructuralChunker`):**
   - Extracts document headings (`outline_json`) and splits text along headings (`#`..`######`) and scene breaks (`---`, `***`, `* * *`, `___`), then subdivides long sections by paragraph boundaries while tracking `start_char_offset` / `end_char_offset` and `heading_breadcrumb`.
   - Default sizing comes from runtime settings: `chunk_target_tokens = 350`, `chunk_max_tokens = 500`, using the cross-provider token estimator `ceil((len(text) / 3.2) * 1.15)`.
   - Inserts into `document_chunks`, automatically updating the `chunks_fts` SQLite FTS5 virtual table via database triggers.
3. **Foreground-Yielding Background Workers:**
   - `BackgroundAbstractWorker` (`backend/retrieval/abstract_worker.py`) generates concise document abstracts (`summary_text`) when hashes change.
   - `BackgroundEmbeddingWorker` (`backend/retrieval/embedding_worker.py`) computes float32 embeddings for `document_chunks` and `project_memories`.
   - Both yield to foreground user streams via `ActiveStreamTracker` (`wait_until_idle()`) so local GPU/CPU inference never slows down active typing or chat replies.

---

## 2. Hybrid RAG Retrieval (`backend/retrieval/hybrid_retriever.py`)

```mermaid
flowchart LR
    Q["User Query"] --> BM25["FTS5 BM25 Search<br/>(porter unicode61)"]
    Q --> Embed["Query Embedding<br/>(nomic-embed-text)"] --> Vec["Vector Cosine Similarity<br/>(float32 blobs in SQLite)"]
    BM25 -->|"Ranked Lexical Hits"| RRF["Reciprocal Rank Fusion<br/>score = sum(w / (60 + rank))"]
    Vec -->|"Ranked Semantic Hits"| RRF
    RRF --> Final["Merged Ranked Chunks +<br/>Canon Memories + Past Messages"]
```

- **Lexical Path (`fts5_service.py`):** SQLite FTS5 (`porter unicode61` tokenizer) excels at exact names, places, lore terms, and cross-chapter references.
- **Semantic Path (`vector_service.py`):** Compares normalized query embeddings against stored chunk and memory float32 blobs using cosine similarity, catching paraphrases with zero shared keywords.
- **Reciprocal Rank Fusion (`reciprocal_rank_fusion`, `k=60`):** Combines both ranked lists into a unified ordering without fragile score normalization.
- **Canon & Cross-Thread Recall:** Searches `memories_fts` (`project_memories`) and `messages_fts` (`messages`), subject to `cross_thread_memory_enabled` and `cross_thread_max_age_days` runtime settings.

---

## 3. Five-Tier Context Assembly & Prompt Budgeting

`ContextAssembler` (`backend/services/context_assembler.py`) builds a `StructuredContextPacket` from five ordered sources:

1. **Active Document Window:** Current file path, cursor/selection anchor, and surrounding blocks (`ActiveDocumentWindow`).
2. **Explicitly Attached & Pinned Files:** Workspace files attached to the turn or pinned in `project_context_pins` (`AttachedSourceItem`).
3. **Story Canon (`project_memories`):** World rules, character facts, plot constraints, and author preferences (`CanonRuleItem`), separated into always-present core constraints vs. query-retrieved canon.
4. **Hybrid Retrieved Passages:** Top-ranked workspace chunks (`RetrievedPassageItem`) with overlap suppression against already-included active/attached text and section citations.
5. **Conversation Memory:** Rolling conversation summary (`rolling_summary`), recent message window, and gated cross-thread message hits (`RetrievedChatMessage`).

**Safety & Reliability Guards:**
- **`sanitize_chat_history_for_attachments`:** Neutralizes stale assistant *"I cannot access your files"* turns in conversation history when files *are* attached in the current turn so smaller LLMs do not parrot prior refusals.
- **`PromptBudgeter` (`backend/services/prompt_budgeter.py`):** Computes remaining input tokens (`context_window`, reserving space for system prompts, tool schemas, safety margin `token_safety_margin=1.15`, and completion tokens), truncating lower-priority context chunks cleanly with header/suffix accounting so assembled prompts stay strictly within budget (**0% overflow**).
- **`TokenCalibrator`:** Uses an Exponential Moving Average (`ema_alpha=0.25`, clamped `0.75..1.50`) to tune estimated vs. actual provider `prompt_tokens` per `(provider_type, model)`.

---

## 4. Intent Evaluation, Chat Modes & Inline Operations

### Two-Stage Intent Evaluator (`backend/services/intent_evaluator.py`)

When a user sends a request to `/api/ai/interact`, `IntentEvaluator` classifies the `ActionKind` and `TargetScope`:
- **Stage 1a (Deterministic Fast Path):** Regex/heuristic checks classify clear read-only questions (`READ_ONLY_STARTERS_REGEX`), explicit document clearing (`CLEAR_DOCUMENT_REGEX`), file management (`FILE_MANAGE_REGEX`), formatting requests (`FORMAT_ACTION_REGEX`), selection edits, and bulk replacements in sub-millisecond time.
- **Stage 1b (Semantic Fallback):** For ambiguous prompts when an embedding provider is available, computes cosine similarity against curated intent prototypes to separate Q&A from edits/creation.

### Four Chat Modes (`backend/services/chat_modes.py`)

`resolve_chat_mode()` configures assistant behavior and temperature:

| Mode | Default Temp | Web Search | Purpose |
| :--- | :---: | :---: | :--- |
| **`ask`** | `0.25` (explicit) / `0.7` (auto) | No | Direct, grounded answers to story or workspace questions |
| **`brainstorm`** | `0.8` | No | Generates 3–5 concrete twists, angles, or alternatives with tonal implications |
| **`plan`** | `0.5` | No | Organizes story goals into numbered beats, dependencies, and chronology checkpoints |
| **`research`** | `0.3` | Yes (when explicit or web-triggered) | Strict continuity & factual verification with evidence quotes and optional `web_search_service.py` lookup |

### Inline Rewrite Operations (`backend/ai/operations.py` & `backend/prompts/`)

`POST /api/ai/rewrite` streams targeted prose transformations backed by canonical Markdown prompt templates:

| Operation ID | Default Temp | Prompt Template | Purpose |
| :--- | :---: | :--- | :--- |
| `rewrite` | `0.7` | `backend/prompts/rewrite.md` | General prose polish |
| `grammar` | `0.2` | `backend/prompts/grammar.md` | Fix grammar and typos |
| `improve_description` | `0.7` | `backend/prompts/improve_description.md` | Enrich sensory details |
| `expand` | `0.8` | `backend/prompts/expand.md` | Flesh out scenes and interiority |
| `condense` | `0.5` | `backend/prompts/condense.md` | Tighten sentences and cut fluff |

---

## 5. Orchestrator, Tool Registry (41 Tools) & Permission Presets

`OrchestratorService` (`backend/services/orchestrator_service.py`) coordinates tool-calling loops across:
- **Server-side read tools (`ServerToolExecutor`):** `search_past_chats`, `get_document_outline`, and `read_indexed_document` execute directly against SQLite and feed results into `POST /api/ai/interact/continue` (`AgentSessionService`).
- **Client-side editor & workspace tools:** Returned to the frontend `ToolExecutorRegistry`, validated through `PathGuard` (`assertSafeRelativePath`) and user permission policy before touching editor state or disk.
- **Remember prefix (`remember:` / `save to canon:`):** Extracts structured `ProjectMemory` rules directly into SQLite Story Canon.

### Complete Tool Inventory (`backend/ai/tools/registry.py` — 41 Tools)

| Category | Count | Registered Tools | Risk / Gate |
| :--- | :---: | :--- | :--- |
| **`editor_read`** | 3 | `read_document_blocks`, `search_document`, `list_bookmarks` | Read-only |
| **`editor_write`** | 17 | `replace_selection`, `replace_block`, `replace_block_range`, `insert_blocks`, `delete_blocks`, `find_and_replace`, `format_blocks`, `format_inline`, `insert_table`, `update_table`, `manage_bookmark`, `insert_link`, `insert_special_block`, `toggle_checklist_item`, `reorder_blocks`, `replace_document`, `clear_document` | Subject to `inFileEdits` (`auto_apply` / `review_first` / `disabled`) |
| **`file_read`** | 3 | `list_workspace_files`, `read_file`, `read_file_blocks` | Read-only (sandboxed via `PathGuard`) |
| **`file_write`** | 13 | `create_file`, `create_folder`, `open_file`, `close_file`, `rename_file`, `rename_folder`, `move_file`, `move_folder`, `duplicate_file`, `duplicate_folder`, `convert_file_format`, `pin_file_to_context`, `edit_other_file` | Subject to `fileCreateAndOpen`, `fileRenameAndMove`, `editOtherFiles` |
| **`file_destructive`** | 2 | `delete_file`, `delete_folder` | **Confirmation-gated** (`ask` by default; `AIConfirmationModal`) |
| **`memory_read`** | 3 | `search_past_chats`, `get_document_outline`, `read_indexed_document` | Executed server-side (read-only) |

### AI Permission Presets (`frontend/src/stores/useAIPermissionsStore.ts`)

| Preset | In-File Edits | Create / Open | Rename / Move / Edit Other | Delete File / Folder | Default Max Steps |
| :--- | :--- | :--- | :--- | :--- | :---: |
| **`standard`** *(default)* | `auto_apply` | `allow` | `allow` | **`ask`** | `6` |
| **`review_first`** | `review_first` | `ask` | `ask` | **`ask`** | `6` |
| **`turbo`** | `auto_apply` | `allow` | `allow` | `allow` | `6` *(configurable `1–25`)* |
| **`custom`** | User-configured per domain | User-configured | User-configured | User-configured | `1–25` |
