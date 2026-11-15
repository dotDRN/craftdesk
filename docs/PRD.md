# Product Requirements Document

## 1. Executive Summary
Local AI Writing Studio is a local-first, AI-powered writing assistant that functions as an intelligent editor. It provides contextual AI suggestions—such as grammar correction and paragraph rewriting—directly within a distraction-free writing environment. It prioritizes the author's voice, provides transparent AI suggestions, and runs completely locally for maximum privacy.

## 2. Product Vision
To build a production-quality local writing assistant that evolves from a focused paragraph rewriting tool into an intelligent companion capable of understanding writing style, maintaining story consistency, and assisting throughout the creative writing process. The AI assists, but never replaces, the writer. Simultaneously, the project serves as a comprehensive learning platform for modern AI engineering.

## 3. Problem Statement
Writers need an AI assistant that respects their creative intent, maintains their unique voice, and provides targeted editorial help rather than generating content from scratch. Furthermore, existing AI writing tools are often cloud-based, compromising privacy, imposing subscription fees, and removing the user's control over their own data.

## 4. Target User
- **Primary:** Fiction writers, novelists, and content creators who want AI assistance without losing control over their work or privacy.
- **Secondary:** AI Engineers utilizing the project to learn how to build production-quality, modular AI applications.

## 5. Product Principles
- **Assist, Don't Replace:** AI suggests; the user decides. Suggestions must preserve the author's intent and voice.
- **Preserve User Control:** Never silently modify text. Every significant suggestion must be explicitly reviewable (Accept/Reject).
- **Local-First:** All data and AI inference run on local hardware.
- **Learn Before Automating:** Engineering choices must be understandable, documented, and educational.
- **Prefer Simplicity:** Complexity should only be introduced when it solves a real problem. Defer advanced AI infrastructure until absolutely necessary.

## 6. Product Scope

### MVP (P0)
- Core Writing Environment (Rich text editor, multiple documents/tabs)
- Essential AI Assistance (Grammar correction, paragraph rewrite, improve description)
- AI Editor Experience (Side-by-side comparison, highlight changes, accept/reject)
- AI Workspace (Basic chat interface for brainstorming)
- Prompt Management (Versioned prompt templates stored as files)
- Core Data Persistence (Filesystem workspace, settings via SQLite)

### Post-MVP (P1)
- Advanced Editing (Dialogue improvement, Expand/Condense text, Continue writing)
- Deterministic Analysis Features (Readability, Passive voice detection, Word repetition)
- Rewrite history and Undo/Redo tracking for AI edits

### Future (P2/P3)
- RAG & Story Intelligence (Character profiles, world database, timeline, relationship graph)
- Agent Workflows and long-term story memory
- Style transformation and Tone adjustment

### Out of Scope
- Collaborative editing, Cloud synchronization, Multi-user workspaces
- Social networking, Online publishing, Enterprise authentication
- Mobile applications

## 7. Core User Experience
The application is a desktop-first IDE-like environment optimized for writing. 
- **Editor:** A clean, distraction-free main editor supporting basic rich-text formatting.
- **AI Workspace:** A conversational panel for brainstorming and research that does not interrupt the writing flow.
- **Contextual AI:** Selecting text in the editor displays an inline menu for immediate, targeted AI actions (Rewrite, Fix Grammar, etc.).
- **Diff View:** AI modifications are presented as side-by-side or inline diffs, allowing the user to review changes before committing them.

## 8. Application Structure
- **App Shell:** The main application container.
- **Header:** Global actions and project switching.
- **Sidebar:** Document and project navigation.
- **Main Workspace:** Contains the active document Editor or the AI Workspace via a tabbed interface.
- **Right Panel (Optional for MVP):** Settings or document outlines.
- **Context Menu:** Appears upon text selection for immediate AI actions.

## 9. Core Workflows

### Workflow: Improve a Paragraph
1. User opens a document and selects a paragraph.
2. User chooses "Rewrite" from the contextual AI menu.
3. The Frontend sends the selected text to the Backend.
4. The Backend AI Layer loads the `rewrite` prompt template, injects the text, and streams the prompt to the local LLM.
5. The response streams back to the Frontend.
6. The Editor displays a side-by-side or inline comparison highlighting changes.
7. User reviews the result and clicks "Accept", "Reject", or manually edits the suggestion.
8. The document updates, and the AI interaction is saved.

### Workflow: Brainstorming
1. User opens the "AI Workspace" tab.
2. User types a prompt (e.g., "Help me name a fantasy city").
3. AI streams a response in a standard chat format.
4. User copies useful ideas and pastes them into their document.

## 10. Functional Requirements

### Writing & Editing
- **Rich Text Editing:** User can write text with basic formatting (Bold, Italic, H1-H3, Lists).
- **Tabs:** User can open multiple documents simultaneously.
- **Autosave:** Documents save automatically in the background.

### AI Assistance (Selection-Based)
- **Grammar Correction:** AI corrects grammatical mistakes while strictly preserving meaning and formatting.
- **Paragraph Rewrite:** AI improves clarity and readability of the selected paragraph.
- **Improve Description:** AI increases the richness of descriptions while maintaining pacing.
- **Accept/Reject UI:** All AI modifications must be presented as a diff, requiring explicit user approval.

### AI Workspace
- **Conversation Interface:** A chat UI supporting markdown rendering, prompt input, and streaming responses.
- **Context Isolation:** MVP conversations are isolated (no automatic project-wide context injection).

### Projects & Documents
- **Workspace Management:** User selects a local filesystem folder as a workspace, which contains markdown files (chapters/notes).

### Settings
- **AI Provider Configuration:** User can configure the local AI provider (e.g., Ollama URL, active model).

## 11. AI System Requirements
- **Prompt Builder:** Prompts must be stored as separate `.md` templates containing instructions and variables (e.g., `{{text}}`). The backend must build prompts dynamically.
- **AI Abstraction Layer:** The application must interact with an abstracted AI service, isolating specific provider APIs (like Ollama) from the core business logic.
- **Streaming:** The AI Layer must support Server-Sent Events (SSE) or WebSockets to stream tokens to the UI.
- **Deterministic Bounds:** AI is used for generative tasks. Deterministic tasks (like future readability scores) must use standard NLP algorithms, not LLMs.

## 12. Data Requirements
- **Source of Truth:** The user's filesystem is the authoritative source for writing content. SQLite stores application settings and AI configuration.
- **Entity Relationships:** Workspace Directory -> owns -> Markdown/Text Files.
- **No Vector DB in MVP:** Semantic search (embeddings) is excluded from the MVP. Qdrant or similar will be introduced only when Story Intelligence is built.

## 13. Technical Architecture
The application follows a strict Client-Server architecture running locally.
- **Frontend (Client):** A single-page application (SPA) responsible purely for presentation, state management, and user interactions.
- **Backend (Server):** A RESTful API that handles business logic, database transactions, prompt assembly, and AI orchestration.
- **Data Flow:** Routes (receive HTTP) -> Services (orchestrate logic) -> Repositories (database access) or AI Layer (LLM communication).

## 14. Technology Stack
- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS, shadcn/ui, Zustand, Lexical (Rich Text Editor).
- **Backend:** Python, FastAPI.
- **Database:** SQLite (Chosen over PostgreSQL for simple local installation).
- **AI Provider:** Local LLM via Ollama (e.g., Qwen, Llama).

## 15. API Requirements
- `GET /api/projects`, `POST /api/projects`: Project management.
- `GET /api/documents/{id}`, `PUT /api/documents/{id}`: Document management.
- `POST /api/ai/rewrite`: Streaming endpoint for selection-based rewriting.
- `POST /api/ai/chat`: Streaming endpoint for AI Workspace conversations.

## 16. Non-Functional Requirements
- **Performance:** UI interactions must feel instant (< 100ms). LLM streaming Time-To-First-Token should be < 1.5s on capable local hardware.
- **Maintainability:** Clear separation of concerns. Routes must not contain business logic; Prompts must not be hardcoded in Python strings.
- **Extensibility:** The AI layer must be easily adaptable to new models or cloud providers if the user chooses to switch.

## 17. Security & Privacy
- **Privacy:** 100% local execution. No telemetry, no cloud backups, no data sent to external APIs (unless explicitly configured by the user).
- **Security:** Standard API validation via Pydantic to prevent malformed local requests.

## 18. Error Handling
- Meaningful error states must be shown for: Model unavailable, Context overflow, and Provider timeouts.
- The UI must fail gracefully, allowing the user to continue writing even if the AI is offline.

## 19. Testing & Quality
- **Prompt Testing:** Prompt templates should be versioned. Major prompt changes must be documented.
- **Backend:** API endpoints and Services must have unit tests. AI Layer must be mockable for testing.

## 20. Acceptance Criteria (MVP)
- A user can open a local folder as a workspace and create a markdown file.
- A user can type text into the editor.
- A user can select a paragraph and click "Rewrite".
- The rewritten text streams into a side-by-side diff view.
- The user can Accept the changes, updating the document.
- The AI Workspace allows basic chatting with the local model.
- The application runs entirely on the user's local machine without external internet access.

## 21. MVP Definition of Done
- Both Frontend and Backend run locally via standard start scripts.
- SQLite database initializes automatically for configuration.
- All MVP Acceptance Criteria are met.
- No unresolved architectural contradictions exist in the codebase.

## 22. Roadmap
- **Milestone 1 (MVP):** Local setup, React Editor, FastAPI backend, SQLite, Ollama integration, Core Rewriting, AI Workspace.
- **Milestone 2 (Analysis & History):** Deterministic writing analysis (Readability, Passive Voice), AI rewrite history, Undo/Redo.
- **Milestone 3 (Advanced AI Editing):** Dialogue improvement, tone adjustment, expand/condense, multi-rewrite suggestions.
- **Milestone 4 (Story Intelligence):** Introduce Vector DB, chunking, semantic search, Character/World databases.

## 23. Out of Scope
- Electron desktop packaging (Deferred to post-MVP; standard web app served locally is sufficient for MVP).
- PostgreSQL and Qdrant (Deferred; SQLite handles MVP needs, vector search is unnecessary for MVP).
- Multi-agent systems, GraphRAG, Cloud Sync.

## 24. Major Architectural/Product Decisions

### Decision 1: SQLite instead of PostgreSQL
- **Alternatives Considered:** PostgreSQL (as originally documented).
- **Why This Was Selected:** A local-first personal writing app should not require users to manage a PostgreSQL background daemon. SQLite is built-in, zero-configuration, and highly performant for single-user scenarios.
- **Consequences:** Easier installation, slightly less concurrent write performance (irrelevant for a single-user app).
- **Revisit When:** The app requires cloud sync or multi-user collaboration (Out of Scope).

### Decision 2: React SPA (Vite) + FastAPI instead of Next.js/Electron
- **Alternatives Considered:** Next.js (Fullstack), React + Electron.
- **Why This Was Selected:** The backend logic (AI, prompting) must be in Python to satisfy the project's educational goals. A React SPA communicating with a FastAPI backend is the cleanest architecture. Electron packaging is deferred to avoid early deployment complexity.
- **Consequences:** The user will run the app via browser at `localhost` initially.
- **Revisit When:** The application is stable enough to package for non-technical users via Electron.

### Decision 3: Defer Vector Database (Qdrant)
- **Alternatives Considered:** Implement Qdrant immediately.
- **Why This Was Selected:** MVP features (Rewriting, Grammar) are based on explicit text selection, not semantic retrieval. Prematurely adding RAG adds massive architectural complexity without solving an MVP user problem.
- **Consequences:** Postpones "Story Memory" features.
- **Revisit When:** Starting Milestone 4 (Story Intelligence).

## 25. Requirements Traceability

| Requirement | Source Document(s) | Decision | Status |
| :--- | :--- | :--- | :--- |
| React + Vite Frontend | `10_FRONTEND_STACK.md`, `08_ROADMAP.md` | Resolved to React+Vite SPA | MVP |
| Python FastAPI Backend | `02_ARCHITECTURE.md` | Keep | MVP |
| SQLite Database | `04_DATA_ARCHITECTURE.md`, `10_FRONTEND_STACK.md`| Resolved to SQLite | MVP |
| Contextual AI Rewriting | `03_FEATURES.md`, `frontend/04_EDITOR.md` | Keep & Consolidate | MVP |
| AI Workspace | `frontend/05_AI_WORKSPACE.md` | Keep | MVP |
| Vector DB & RAG | `04_DATA_ARCHITECTURE.md`, `03_FEATURES.md` | Deferred | Milestone 4 |
| Electron Shell | `10_FRONTEND_STACK.md` | Deferred | Post-MVP |

## 26. Source Document Status

- `/docs/PRD.md`: **Authoritative** (This document)
- `/docs/01_PROJECT_CONTEXT.md`: **Authoritative** (Philosophical foundation remains valid)
- `/docs/02_ARCHITECTURE.md`: **Supporting** (FastAPI backend structure is valid; requires minor updates to reflect SQLite)
- `/docs/03_FEATURES.md`: **Superseded** (Replaced by PRD Sections 6, 10, 22)
- `/docs/04_DATA_ARCHITECTURE.md`: **Superseded** (Replaced by PRD Sections 12 & 24)
- `/docs/05_API_DESIGN.md`: **Supporting**
- `/docs/07_PROMPT_GUIDE.md`: **Authoritative**
- `/docs/08_ROADMAP.md`: **Superseded** (Replaced by PRD Section 22)
- `/docs/frontend/*`: **Supporting / Merged** (UI layout documents are supporting implementation details, but feature sets are superseded by the PRD).
- `/docs/10_FUTURE_PLAN.md`: **Future Reference**

