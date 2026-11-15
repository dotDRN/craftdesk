# ADR 001: Filesystem-Backed Workspace Architecture

## 1. Architectural Decision
**Decision:** The user's filesystem is the absolute and authoritative source of truth for all writing content. The application will operate as a local writing IDE (similar to VS Code) using a workspace folder model. SQLite will transition to a supporting role for application state and metadata only, and will no longer own or store document content.

## 2. Before/After Architecture

### BEFORE (SQLite as Source of Truth)
`	ext
User
  |
Editor (Lexical)
  | (PUT /api/documents/{id})
SQLite (app.db)
  | (owns content)
Project -> Document
`
*External files were treated only as temporary session context.*

### AFTER (Filesystem as Source of Truth)
`	ext
User
  |
Editor (Lexical)
  | (debounce)
Markdown Serializer
  | (File System Access API)
User's Filesystem (Workspace Folder)
  | (owns content)
/My Novel/Chapter 1.md
`
*SQLite acts strictly as a metadata/configuration store alongside this.*

## 3. Data Ownership Model
- **Filesystem:** Authoritative source for writing documents (.md, .txt), folders, filenames, file contents, folder hierarchy, and user-created writing resources.
- **SQLite:** Supporting application state and metadata (AI provider config, active models, workspace metadata, UI preferences, future semantic indexing metadata).
- **IndexedDB / Browser Session:** Browser-owned filesystem handles (FileSystemDirectoryHandle) to persist workspace access across reloads (where permitted by browser security).
- **Future Vector Storage (Qdrant):** Derived semantic data only, which can always be rebuilt entirely from the Filesystem workspace.

## 4. Migration Assessment (Tasks 1-7 Codebase)
- **useProjectStore:** **REFACTOR / MODIFY**. Move from SQLite project fetching to managing the active FileSystemDirectoryHandle, enumerating local files, and maintaining open file tabs.
- **Project/Document API Calls (/api/projects, /api/documents):** **DEPRECATE / REMOVE**. The backend no longer needs to CRUD documents.
- **SQLite Document Models (Project, Document):** **DEPRECATE**. Can be safely removed or migrated to WorkspaceMetadata in future PRs.
- **Sidebar:** **REFACTOR**. Must render the actual filesystem directory tree rather than hitting the backend /projects API.
- **EditorWorkspace:** **MODIFY**. Keep the tabbed interface, but tabs now represent FileSystemFileHandle references.
- **LexicalEditorComponent:** **KEEP / MODIFY**. Keep the rich text editor, but add a robust Markdown parser/serializer to safely convert between Lexical state and .md plain text.
- **RightPanel & useContextStore (Task 7):** **REFACTOR**. The boundary between "Native Document" and "External File" dissolves into a unified Filesystem Workspace. useContextStore logic will merge with the main workspace explorer where any workspace file can be explicitly attached as context.
- **Autosave Logic:** **MODIFY**. Instead of piClient.put, autosave will call FileSystemFileHandle.createWritable().
- **StatusBar:** **KEEP**. Minor tweaks to reflect actual disk save states.
- **Provider Configuration (SQLite):** **KEEP**. Valid use case for SQLite.

## 5. Revised Implementation Roadmap
The previous roadmap (Task 8: Streaming AI) is paused to execute the architectural migration.

1. **Task 8: Architecture Migration - Filesystem Workspace Foundation**
   - Update useProjectStore to request a directory handle via showDirectoryPicker().
   - Persist the directory handle in IndexedDB (idb) for application restart recovery.
   - Refactor the Sidebar Explorer to recursively enumerate and display the local folder structure.
2. **Task 9: Filesystem-Backed Editor & Markdown Serialization**
   - Implement Markdown <-> Lexical conversion logic.
   - Update EditorWorkspace to open real .md/.txt files from the Explorer.
   - Implement true File System Access API autosave (createWritable).
3. **Task 10: Unified AI Context Integration**
   - Refactor RightPanel and context attachment to allow selecting any file from the workspace tree as explicit AI context.
   - Deprecate old SQLite Project/Document routes and models.
4. **Task 11: Streaming AI Endpoints (Resuming old Task 8)**
   - Create SSE routes that accept explicit file context, assemble prompts, and stream from the active provider.
5. **Task 12: Selection AI Workflow**
6. **Task 13: AI Workspace (Chat)**

## 6. Documentation Changes
- **ADR-001-FILESYSTEM_WORKSPACE.md:** (This document) Created to record the decision.
- **04_DATA_ARCHITECTURE.md:** Updated to declare Filesystem as the authoritative source of truth and relegate SQLite to metadata.
- **IMPLEMENTATION_PLAN.md:** Updated the MVP definition and the implementation task list to reflect the new sequence.
- **PRD.md:** Will be updated to clarify that projects/documents are filesystem-backed.

## 7. Architectural Risks & Mitigations
- **Risk:** Markdown <-> Lexical conversion is lossy.
  - *Mitigation:* We will rely on robust libraries (like @lexical/markdown) and restrict formatting to standard Markdown features to ensure exact round-tripping.
- **Risk:** Browser Security / File System Access API limits.
  - *Mitigation:* Browsers require user gestures to grant/restore permissions. We will implement a clear "Restore Workspace" UI prompt on reload. Fallbacks for non-Chromium browsers may be required if <input type="file" webkitdirectory> must be used, though MVP targets modern Chromium behavior.
- **Risk:** Concurrent Modification.
  - *Mitigation:* Implement dirty-state tracking and simple conflict detection (e.g., checking last modified timestamps).

## 8. Open Decisions
- *Handling unsupported browsers (Firefox/Safari):* Should we implement a heavy IndexedDB fallback filesystem, or strictly require Chromium for the MVP local-IDE experience? (Currently assuming Chromium for MVP).
- *SQLite Legacy Data:* Do we write a migration script for existing DB rows, or simply drop the tables since it's early MVP? (Decision: Drop tables, it's early MVP).

## 9. Next Task
**Task 8: Filesystem Workspace Foundation.** 
(Implementing showDirectoryPicker, IDB handle persistence, and the Sidebar Explorer tree view).
