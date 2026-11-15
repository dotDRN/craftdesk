# Implementation Roadmap: Milestones M0 – M7

**Project:** Local AI Writing Studio  
**Version:** 2.0  
**Date:** 2026-10-14  

---

## Roadmap Overview

```text
M0: Repository Stabilization
  │   (Fix backend imports, remove dead stores/routes, establish test baselines)
  ▼
M1: Filesystem & Editor Integrity
  │   (Format adapter fidelity, atomic autosave, dirty tracking, conflict handling)
  ▼
M2: AI Gateway & Streaming
  │   (Robust provider protocol, prompt loading, context budget, SSE endpoints, frontend stream)
  ▼
M3: First Complete AI Editing Workflow
  │   (Selection anchoring, snapshot capture, proposal diff panel, atomic accept/reject)
  ▼
M4: Additional Editing Operations
  │   (Operation registry: Fix Grammar, Improve Description, Expand/Condense)
  ▼
M5: Context System & AI Workspace
  │   (Context manifest, attached files to AI payload, conversational chat panel)
  ▼
M6: Reliability & MVP Verification
  │   (End-to-end integration tests, offline verification, startup scripts, release acceptance)
  ▼
M7: Post-MVP Capabilities (Deferred)
      (Deterministic writing analysis, edit history journal, lexical full-text search)
```

---

## Milestone M0: Repository Stabilization

### Objective
Resolve all confirmed migration defects preventing backend startup and test suite execution. Remove dead manuscript-CRUD leftovers, rebind the frontend status bar to the active workspace store, and establish a green automated test baseline.

### Prerequisites
None. This is the entry point for implementation.

### Tasks
- **`M0-T01` — Repository Baseline & Environment Validation:** Verify environment dependencies (Python 3.14, Node 24, uv), clean untracked scratch artifacts, and configure pre-flight verification scripts.
- **`M0-T02` — Backend Stabilization & Dead Route Cleanup:** Remove deleted project/document imports from `backend/api/dependencies.py`. Fix SQLAlchemy query syntax warnings in `provider_repository.py`. Enable FastAPI to boot cleanly with working `/api/providers` endpoints.
- **`M0-T03` — Frontend Contract Alignment & Dead Store Removal:** Rebind `StatusBar.tsx` to `useWorkspaceStore` (connecting live word/character counts and disk-save indicators). Delete obsolete `useProjectStore.ts`.
- **`M0-T04` — Backend Test Baseline & Configuration Management:** Remove obsolete tests in `backend/tests/test_api.py`. Implement `backend/config/settings.py` using `pydantic-settings` to read environment variables. Verify 100% pass rate on `uv run pytest`.

### Deliverables
- Clean booting FastAPI backend with `uvicorn app.main:app`.
- Passing backend test suite (`test_providers.py`, `test_ai_layer.py`).
- Functional frontend status bar showing live metrics for the open file.
- Removal of all obsolete document CRUD code.

### Acceptance Criteria
- `uv run pytest` exits with code 0 (all tests pass, 0 collection errors).
- `uv run python -c "import app.main"` executes with 0 errors.
- `npm run build` and `npm run lint` pass cleanly with 0 errors.
- Status bar dynamically updates word count when typing in the editor.

### Verification Commands
```powershell
cd backend; uv run pytest; uv run ruff check .
cd ../frontend; npm run build; npm run lint
```

### Explicit Exclusions
Do not implement new AI endpoints, new UI panels, or format adapter changes during M0.

---

## Milestone M1: Filesystem and Editor Integrity

### Objective
Verify and harden the local filesystem workspace and rich-text editing subsystem. Ensure Markdown and plain-text files round-trip through Lexical without loss or corruption, enforce atomic disk writes, and handle external file conflicts safely.

### Prerequisites
Completion and verification of Milestone M0.

### Tasks
- **`M1-T01` — Format Adapter Verification & Round-Trip Test Suite:** Implement comprehensive automated round-trip tests for `MarkdownFormatAdapter`, `TextFormatAdapter`, and `HtmlFormatAdapter`. Ensure Markdown headings, bold, italics, quotes, lists, and code blocks serialize losslessly.
- **`M1-T02` — Safe Autosave, Dirty Tracking & Draft Recovery:** Implement pre-save dirty verification (only save when editor state differs from load). Add IndexedDB draft recovery to protect unsaved work if browser tab crashes or permissions lapse.
- **`M1-T03` — External Edit Detection & Conflict Resolution:** Compare file `lastModified` timestamps before writing. If modified on disk, prompt with a non-destructive conflict modal (Keep Mine vs. Reload Disk vs. Save Copy).

### Deliverables
- Automated unit test suite verifying format adapter round-trip stability.
- Hardened autosave mechanism with dirty checking and IndexedDB emergency recovery.
- Conflict resolution UI for externally modified files.

### Acceptance Criteria
- Supported Markdown syntax round-trips byte-stable through import and export.
- Opening a file does not trigger a disk write or mark the buffer dirty.
- Modifying a file externally while editing triggers the conflict resolution prompt.

### Verification Commands
```powershell
cd frontend; npm run test:adapters; npm run build
```

### Explicit Exclusions
Do not build cloud sync, multi-user file locking, or DOCX/PDF export.

---

## Milestone M2: AI Gateway and Streaming

### Objective
Complete the backend AI execution layer. Robustly abstract AI providers with proper timeout and cancellation handling, anchor prompt template discovery to reliable paths, enforce context window budgets, and implement Server-Sent Event (SSE) streaming endpoints.

### Prerequisites
Completion and verification of Milestone M0.

### Tasks
- **`M2-T01` — AI Provider Protocol Hardening & Resilience:** Expand `BaseAIProvider` protocol to accept message roles (system, user), temperature/profile parameters, and cancellation signals. Add connect timeouts, first-token timeouts, and idle chunk timeouts in `OllamaProvider` and `OpenAICompatibleProvider`.
- **`M2-T02` — Prompt Template Engine Hardening:** Fix relative path bug in `PromptBuilder` by anchoring to module directory. Implement strict missing-variable validation (raise `ValueError` if required placeholders are missing).
- **`M2-T03` — Backend Streaming Endpoints & Request Validation:** Create `backend/api/routes/ai.py` with `POST /api/ai/rewrite` and `POST /api/ai/chat` using FastAPI `StreamingResponse` over SSE. Register routes in `main.py`.
- **`M2-T04` — Frontend Streaming Client & Abort Handling:** Implement an SSE consumer in `frontend/src/api/` supporting token streaming, progress callbacks, error code parsing, and immediate client cancellation via `AbortController`.

### Deliverables
- `POST /api/ai/rewrite` and `POST /api/ai/chat` streaming SSE responses.
- Resilient `OllamaProvider` and `OpenAICompatibleProvider` with idle timeouts.
- Frontend streaming client with working abort functionality.

### Acceptance Criteria
- Unit tests verify SSE token streaming and error payload normalization.
- Client aborting the request terminates the backend upstream HTTPX connection.
- `PromptBuilder` works reliably regardless of current working directory.

### Verification Commands
```powershell
cd backend; uv run pytest tests/test_ai_routes.py tests/test_ai_layer.py
```

### Explicit Exclusions
Do not implement complex multi-step pipelines, vector retrieval, or automatic model routing.

---

## Milestone M3: First Complete AI Editing Workflow

### Objective
Deliver the core user workflow of the product: selecting text in Lexical, capturing an immutable selection snapshot, streaming an AI rewrite proposal into a review panel, showing a deterministic word-level diff, and safely accepting or rejecting the edit.

### Prerequisites
Completion and verification of Milestones M1 and M2.

### Tasks
- **`M3-T01` — Selection Capture & Floating Action Trigger:** Build a Lexical selection plugin that displays an inline floating menu when text is highlighted. Capture the exact selection text, buffer version, and surrounding paragraph context.
- **`M3-T02` — Proposal Review Panel & Word-Level Diff:** Create `ProposalPanel.tsx` to render streaming tokens outside the editor. Implement a deterministic word-level diff component highlighting additions and deletions.
- **`M3-T03` — Atomic Acceptance, Rejection & Stale Check:** Implement the "Accept" transaction: verify the current editor selection still matches the original snapshot before replacing. Apply the replacement as a single undoable editor transaction. Implement "Reject" and "Cancel".

### Deliverables
- Floating contextual AI menu on text selection.
- Proposal review panel with streaming display and word-level diff.
- Stale-selection detection preventing corrupted edits.
- Single-step undo for accepted proposals.

### Acceptance Criteria
- Highlighting text and clicking "Rewrite" opens the proposal panel and streams output.
- Clicking "Accept" replaces only the targeted text and triggers autosave.
- Pressing `Ctrl+Z` reverses the accepted edit in a single undo step.
- Modifying text while generation is running disables "Accept" with an informative warning.

### Verification Commands
```powershell
cd frontend; npm run build; npm run lint
```

### Explicit Exclusions
Do not implement automatic text replacement without user approval. Do not implement multi-candidate generation tabs.

---

## Milestone M4: Additional Editing Operations

### Objective
Expand the editing suite to support all MVP editing actions (Fix Grammar, Improve Description, Expand, Condense) using a data-driven operation registry that reuses the single M3 proposal pipeline.

### Prerequisites
Completion and verification of Milestone M3.

### Tasks
- **`M4-T01` — Operation Registry & Prompt Expansion:** Build an `OperationRegistry` on backend and frontend mapping operation IDs (`rewrite`, `grammar`, `improve_description`, `expand`, `condense`) to their prompt templates, temperature profiles, and output validation rules. Wire all actions to the editor floating menu.

### Deliverables
- Unified operation registry.
- Floating menu with buttons for Rewrite, Fix Grammar, Improve Description, Expand, and Condense.
- Specific prompt templates and generation profiles for each operation.

### Acceptance Criteria
- "Fix Grammar" runs with low temperature and preserves text formatting.
- "Improve Description" enriches descriptive detail without changing plot facts.
- All operations share the same review diff panel and acceptance lifecycle.

### Verification Commands
```powershell
cd backend; uv run pytest
cd ../frontend; npm run build
```

---

## Milestone M5: Context System and AI Workspace

### Objective
Complete context assembly and conversational brainstorming. Allow writers to attach specific workspace files into a visible context manifest sent with AI requests, and implement a streaming AI Workspace chat panel.

### Prerequisites
Completion and verification of Milestone M3.

### Tasks
- **`M5-T01` — Context Manifest & Explicit File Attachment:** Connect `useContextStore` to `useWorkspaceStore` so any file in the workspace can be toggled as AI context. Display an inspectable context manifest showing included files, sizes, and token budgets before dispatching requests.
- **`M5-T02` — AI Workspace (Chat Panel):** Implement a conversational chat panel supporting Markdown rendering, conversation history, context attachment chips, streaming responses, and an "Insert as Proposal" action to copy text into the editor.

### Deliverables
- Context attachment integration passing attached files into `/api/ai/*` payloads.
- Visible, inspectable context manifest showing exact files and token counts.
- Functional AI Workspace chat panel with streaming and "Insert as Proposal" capability.

### Acceptance Criteria
- Attached files are interpolated into the prompt's `{{context}}` variable.
- Context manifest accurately displays included files and warns if context budget is exceeded.
- Chat messages stream in real time and can be copied or inserted into the manuscript.

### Verification Commands
```powershell
cd backend; uv run pytest
cd ../frontend; npm run build
```

---

## Milestone M6: Reliability and MVP Verification

### Objective
Harden the complete system, verify offline performance, conduct end-to-end user acceptance testing across the entire workflow, and produce startup scripts and release documentation.

### Prerequisites
Completion and verification of Milestones M0 through M5.

### Tasks
- **`M6-T01` — End-to-End Release Acceptance & Offline Verification:** Verify complete offline operation with Ollama. Test startup scripts, cross-browser error handling (unsupported browser warnings for non-Chromium), and end-to-end manuscript editing workflows.

### Deliverables
- Working startup scripts for frontend and backend (`scripts/dev.ps1`).
- Verification report documenting complete offline workflow.
- Release-ready MVP build.

### Acceptance Criteria
- Complete application boots cleanly with a single command.
- A user can create a workspace, write a chapter, attach notes, run an AI rewrite, accept the diff, and verify autosave, entirely offline.
- No network egress occurs during Ollama operations.

---

## Milestone M7: Post-MVP Capabilities (Future Direction)

### Objective
Plan advanced intelligence features to be introduced only after the foundational MVP is verified in real-world writing:
- **`M7-T01` — Deterministic Writing Analysis:** Flesch-Kincaid readability, passive voice heuristics, and word repetition analysis.
- **`M7-T02` — Sidecar Edit Journal:** Persistent, Git-friendly history of accepted proposals stored in a workspace sidecar directory.
- **`M7-T03` — Lexical Manuscript Search & Cited Q&A:** Full-text indexing via SQLite FTS5 enabling cited question answering over long manuscripts.
