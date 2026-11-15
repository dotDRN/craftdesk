# PRD Consolidation Report

## Overview
This report details the process of consolidating the existing documentation into the authoritative Product Requirements Document (`PRD.md`). The repository documentation contained several contradictions, overlaps, and premature architectural decisions that have been resolved to define a coherent, feasible MVP.

## 1. Major Contradictions Resolved

### Frontend Framework & Architecture
- **Conflict:** `08_ROADMAP.md` specified Next.js. `10_FRONTEND_STACK.md` specified React 19 + Vite wrapped in Electron. `02_ARCHITECTURE.md` detailed a Python FastAPI backend.
- **Resolution:** Adopted a **React 19 + Vite SPA** communicating with the **FastAPI Python backend**, running locally. Next.js was rejected because the backend business logic (AI routing, prompting) is explicitly designed for Python (educational goal). Electron was deferred; serving a local web app is simpler for the MVP and avoids desktop packaging overhead early in development.

### Database Selection
- **Conflict:** `04_DATA_ARCHITECTURE.md` strongly mandated PostgreSQL as the source of truth. `10_FRONTEND_STACK.md` suggested SQLite.
- **Resolution:** Adopted **SQLite** for the MVP. A local-first, personal writing application does not require a running PostgreSQL daemon. SQLite drastically reduces installation friction and hardware overhead while still providing relational data integrity.

### AI Infrastructure (Vector DB & RAG)
- **Conflict:** `04_DATA_ARCHITECTURE.md` and `03_FEATURES.md` detailed Qdrant and RAG infrastructure.
- **Resolution:** Deferred to Post-MVP. The core MVP features (Paragraph Rewrite, Grammar Correction, Description Improvement) rely on explicit user text selection and local context windows, not semantic search. Introducing Qdrant immediately violates the "Prefer Simplicity" principle.

## 2. Major Redundancies Consolidated
- **Feature Definitions:** Features like "Paragraph Rewrite" and "Grammar Correction" were described in `03_FEATURES.md`, used as examples in `02_ARCHITECTURE.md`, and implicitly defined in UI documents like `frontend/04_EDITOR.md`. These have been unified into a single Functional Requirements table in the PRD.
- **UI & Layouts:** Nine separate frontend documents (`00` to `09`) detailed the layout. The PRD distills these into the "Core User Experience" and "Application Structure" sections, focusing on the observable product behavior rather than component-level React folder structures.

## 3. Features Removed / Deferred from MVP
To ensure the MVP is "genuinely useful, coherent, and technically feasible", the following features were aggressively deferred:
- **RAG, Embeddings, and Qdrant:** Not needed for local text rewriting.
- **Story Intelligence (Characters, World, Timeline):** Requires semantic search; moved to Milestone 4.
- **Complex Writing Analysis (Readability, Passive Voice):** Highly useful, but purely deterministic. Deferred to Milestone 2 to focus Milestone 1 strictly on establishing the LLM pipeline and Editor UI.
- **Multiple Rewrite Suggestions / Tone Adjustment:** Deferred to Milestone 3 to keep the MVP AI interface simple (generate, accept/reject).
- **Electron Desktop Shell:** Deferred until the web-based local UI is stable.

## 4. Major Architectural Decisions Made
- **Strict Client-Server Separation:** The application will run as a local server (FastAPI) and a local web client (React). This satisfies the educational goal of building production-like AI services.
- **Abstracted AI Layer:** The system will use an AI Provider interface (defaulting to Ollama/local models). Services will not know they are talking to Ollama.
- **Prompt Files:** Prompts are strict dependencies treated like templates, stored outside of Python code, with injected variables.

## 5. Important Unresolved Decisions
- **Rich Text Editor Framework:** `10_FRONTEND_STACK.md` suggests Lexical. While standard, integrating AI features (like inline side-by-side diffs and highlight changes) into Lexical can be technically complex. The PRD mandates the *behavior* (highlight changes, accept/reject), but the specific editor framework may require a technical spike.
- **Hardware Minimums:** The exact RAM/VRAM requirements for running the chosen local model (e.g., Qwen) alongside the app are undefined. The PRD assumes the user's hardware can run the model via Ollama.

## Conclusion
The new `PRD.md` replaces the scattered documentation as the single source of truth for *what* is being built. Architecture documents should be updated to reflect the removal of PostgreSQL and the deferment of Qdrant.
