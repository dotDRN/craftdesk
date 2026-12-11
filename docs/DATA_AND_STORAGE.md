# Data Architecture, Filesystem Layer & SQLite Schema

CraftDesk separates **authoritative manuscript content** (stored directly in the user's workspace folder) from **derived indexing & application metadata** (stored in SQLite with WAL concurrency).

---

## 1. Data Ownership Matrix

| Storage Layer | Owns | Examples | Authoritative? |
| :--- | :--- | :--- | :---: |
| **User Filesystem** | Manuscript prose, folder tree, workspace assets, soft-deleted trash | `Chapters/Ch1.md`, `notes.docx`, `assets/map.png`, `.trash/` | **Yes (Source of Truth)** |
| **SQLite WAL + FTS5** | Project metadata, document hashes, structural chunks, float32 embeddings, Story Canon, chat threads, provider configs, usage logs, runtime settings | `projects`, `workspace_documents`, `document_chunks`, `chunks_fts`, `project_memories`, `ai_providers` | Supporting / Re-indexable |
| **Browser `IndexedDB` / `localStorage`** | Web directory handle persistence (`idb-keyval`), UI theme, AI permission preset, draft crash recovery snapshots | `writing-ai-theme`, `writing-studio-ai-permissions`, draft snapshots | Client Session State |

---

## 2. Filesystem Abstraction & Safety Guards (`frontend/src/core/filesystem/`)

Every file operation goes through `IFileSystemAdapter` (`IFileSystemAdapter.ts`) with automatic runtime dispatch:

- **`NativeFileSystemAdapter` (Desktop / Tauri v2):** Uses `@tauri-apps/plugin-fs` and `@tauri-apps/plugin-dialog` for direct OS disk access, instant project reopening, and zero browser permission prompts.
- **`BrowserFileSystemAdapter` (Web / Chromium):** Uses the File System Access API (`showDirectoryPicker`) and persists handles across reloads via `idb-keyval`.

### Protection & Resilience Subsystems

| Module | Responsibility |
| :--- | :--- |
| **`PathGuard.ts`** (`assertSafeRelativePath`) | Rejects `..` traversal segments, leading `/`, Windows drive letters (`C:`), and protected internal folders (`.git`, `.studio`, `node_modules`, `.trash`). |
| **`FileConflictError.ts` & `EditorWorkspace.tsx`** | Tracks `loadedLastModified` per open tab; compares disk timestamps on save and window focus to catch external edits and surface `ConflictResolutionDialog`. |
| **`DraftManager.ts` (`core/recovery/`)** | Captures crash-recovery draft snapshots and offers restoration via `DraftRecoveryDialog` if an editor session closes unexpectedly. |
| **`TrashManager.ts`** | Moves deleted workspace items into `.trash/` rather than erasing them permanently; supports restore and configurable retention pruning (`TrashModal`). |
| **`WorkspaceAssetManager.ts`** | Stores and loads workspace-local binary assets (e.g., pasted or inserted images) safely through `nativeFileSystemAdapter` and `PathGuard`. |
| **`WorkspaceIndexSync.ts`** | Computes SHA-256 hashes for workspace files and syncs only stale or deleted paths with `/api/projects/{id}/index/*`. |

---

## 3. SQLite WAL Engine & Relational Schema (`backend/database/database.py` & `backend/models/`)

Every SQLite connection enables high-concurrency defaults on connect:

```sql
PRAGMA journal_mode=WAL;
PRAGMA synchronous=NORMAL;
PRAGMA foreign_keys=ON;
PRAGMA busy_timeout=5000;
```

### Entity Relationship Overview

```mermaid
erDiagram
    projects ||--o{ workspace_documents : indexes
    projects ||--o{ document_chunks : stores
    projects ||--o{ conversations : groups
    projects ||--o{ project_memories : enforces
    projects ||--o{ project_context_pins : pins
    workspace_documents ||--o{ document_chunks : splits_into
    conversations ||--o{ messages : contains
    ai_providers ||--o{ ai_usage_logs : records
    ai_providers ||--o{ model_quota_state : tracks
```

### All 11 Relational Tables

| Table | Model Module | Purpose |
| :--- | :--- | :--- |
| `projects` | `models/project.py` | Workspace registration (`workspace_path`, `root_folder_name`, `system_instructions`, `default_active_doc_context`) |
| `workspace_documents` | `models/document.py` | Indexed file manifest (`relative_path`, `content_hash`, `last_modified_ms`, `word_count`, `outline_json`, `summary_text`, `summary_hash`) |
| `document_chunks` | `models/document.py` | Heading-aware chunks (`chunk_index`, `heading_breadcrumb`, `content`, `start_char_offset`, `end_char_offset`, `token_count`, `embedding_blob`, `embedding_model`) |
| `conversations` | `models/conversation.py` | Per-project chat threads (`title`, `rolling_summary`, `summarized_up_to_seq`) |
| `messages` | `models/conversation.py` | Thread messages (`seq_num`, `role`, `task_type`, `authority_tier`, `content`, `active_document_path`, `context_receipt_json`, `proposal_json`) |
| `project_memories` | `models/memory.py` | Story Canon & rules (`category`, `subject`, `content`, `authority`, `priority`, `status`, `supersedes_id`, `embedding_blob`, `source_quote`) |
| `project_context_pins` | `models/memory.py` | Persistently pinned workspace files or external reference snippets |
| `ai_providers` | `database/database.py` | Configured local/cloud providers (`provider_type`, `base_url`, encrypted `api_key`, `default_model`, `context_window`, `enabled_models`, `fallback_priority`, budget fields) |
| `ai_usage_logs` | `models/usage.py` | Token & estimated USD cost accounting per `provider_id`, `model`, and `surface` |
| `model_quota_state` | `models/usage.py` | Cooldowns, RPM/TPM remaining headers, rate reset timestamps & OpenRouter credits |
| `app_preferences` | `models/usage.py` | Key-value JSON preferences (`runtime_settings`, `ai_routing_prefs`) |

### FTS5 Full-Text Search Virtual Tables (`porter unicode61`)

SQLite triggers (`AFTER INSERT` / `UPDATE` / `DELETE`) keep three FTS5 indexes synchronized automatically and guarantee zero orphans when documents, messages, or projects cascade-delete:
1. **`chunks_fts`**: Indexes `(heading_breadcrumb, content)` backed by `document_chunks`.
2. **`messages_fts`**: Indexes `(content)` backed by `messages`.
3. **`memories_fts`**: Indexes `(subject, content)` backed by `project_memories`.

---

## 4. Storage Maintenance & Cleanup

Handled by `backend/services/storage_service.py` and exposed in **Settings → Data & Storage**:
- **Overview (`GET /api/storage/overview` & `GET /api/projects/{id}/storage`):** Reports SQLite file size, WAL size, vector memory footprint, row counts, and orphaned workspace items.
- **Selective Cache Clearing (`POST /api/projects/{id}/storage/clear`):** Clean individual scopes without touching disk manuscripts (`conversations`, `old_conversations`, `rolling_summaries`, `memories_all`, `memories_superseded`, `pins_all`, `pins_orphaned`, `embeddings_only`, `search_index`, `system_instructions`, or `refresh_ai_brain`).
- **Compaction (`POST /api/storage/compact`):** Reclaims deleted space via `VACUUM` + WAL checkpoint.
- **Usage Log Pruning (`DELETE /api/storage/usage-logs`):** Removes old token/cost history logs.
