# Implementation Log

## 2026-10-03 - Task 2: Database & API (Documents)

**Objective:** Implement data models, repositories, business logic services, and REST API endpoints for native Projects and Documents, ensuring strict architectural layering.

**Files Created:**
- `backend/schemas/project.py`
- `backend/schemas/document.py`
- `backend/repositories/project_repository.py`
- `backend/repositories/document_repository.py`
- `backend/services/project_service.py`
- `backend/services/document_service.py`
- `backend/api/dependencies.py`
- `backend/api/routes/projects.py`
- `backend/api/routes/documents.py`
- `backend/tests/test_api.py`

**Files Modified:**
- `backend/app/main.py`
- `backend/database/database.py`

**Architectural Changes:**
- Enforced strict layering: Route (Pydantic validation, HTTP) -> Service (Business logic) -> Repository (SQLAlchemy ORM).
- Configured FastAPI dependency injection (`get_db`) to automatically `commit()` the asynchronous SQLAlchemy session upon successful request completion.

**Database/Schema Changes:**
- Fixed datetime deprecation warnings in `database.py`.

**API Changes:**
- `GET /api/projects`
- `POST /api/projects`
- `GET /api/projects/{id}`
- `DELETE /api/projects/{id}`
- `GET /api/projects/{id}/documents`
- `POST /api/projects/{id}/documents`
- `GET /api/documents/{id}`
- `PUT /api/documents/{id}`
- `DELETE /api/documents/{id}`

**Tests Performed:**
- Created `test_api.py` to end-to-end test the creation of a Project, creation of a Document, fetching, updating, and nested document loading. Tests passed successfully.

**Important Implementation Decisions:**
- Addressed FastAPI session management by placing the `session.commit()` inside the `get_db` dependency rather than placing persistence logic inside the service layer, maintaining clean architecture.
- Added `pytest-asyncio` fixture decorator to correctly initialize the database explicitly for the test client.

**Deviations from the implementation plan:**
- None.

**Remaining Limitations:**
- None for this specific milestone.

**Follow-up Work:**
- Frontend integration with these APIs to provide the basic Lexical text editor UI.

## 2026-10-03 - Task 3: Database & API (AI Providers)

**Objective:** Implement data models and APIs for dynamic AI Provider configuration (store credentials securely in backend).

**Files Created:**
- ackend/schemas/provider.py
- ackend/repositories/provider_repository.py
- ackend/services/provider_service.py
- ackend/api/routes/providers.py
- ackend/tests/test_providers.py

**Files Modified:**
- ackend/api/dependencies.py
- ackend/app/main.py

**Architectural Changes:**
- Ensured provider API keys are never returned to the frontend by excluding them from the ProviderResponse Pydantic model.
- Established logic in the repository to automatically set the first created provider as active, and toggle the active status of others when a new active provider is selected.

**Database/Schema Changes:**
- No table schema changes; AIProvider model was already created in Task 1.

**API Changes:**
- GET /api/providers (List providers, securely omitting API keys)
- POST /api/providers (Create provider)
- PUT /api/providers/{id}/active (Set a provider as the active AI system)
- DELETE /api/providers/{id} (Delete provider)

**Tests Performed:**
- Created 	est_providers.py to verify creation, secure reading (no API keys in response), and active status toggling. All tests passed.

**Important Implementation Decisions:**
- Handled the mutual exclusivity of the is_active flag at the repository layer using a bulk update query for performance and atomic logic.

**Deviations from the implementation plan:**
- None.

**Remaining Limitations:**
- None.

**Follow-up Work:**
- Task 4: AI Abstraction Layer to consume these database provider configurations.

## 2026-10-08 - Task 4: AI Abstraction Layer

**Objective:** Build BaseAIProvider, OllamaProvider, OpenAICompatibleProvider, and PromptBuilder to decouple the system from any specific AI inference server.

**Files Created:**
- ackend/ai/provider.py
- ackend/ai/ollama.py
- ackend/ai/openai.py
- ackend/ai/prompt_builder.py
- ackend/services/ai_service.py
- ackend/tests/test_ai_layer.py
- prompts/rewrite.md
- prompts/grammar.md
- prompts/improve_description.md

**Files Modified:**
- ackend/api/dependencies.py (Registered AIService)

**Architectural Changes:**
- Defined BaseAIProvider protocol to standardise generate(), stream(), and alidate_connection().
- Implemented HTTP-based OllamaProvider for local models and OpenAICompatibleProvider for cloud/local OpenAI endpoints. Both stream over standard SSE endpoints using httpx.
- Decoupled prompt engineering using PromptBuilder which interpolates variables directly from external Markdown files located in /prompts.
- Created an AIService factory which dynamically inspects the database to inject the active AIProvider at runtime.

**Tests Performed:**
- Created 	est_ai_layer.py. Mocked httpx.AsyncClient to simulate responses from both Ollama and OpenAI-compatible endpoints.
- Verified that PromptBuilder correctly parses template variables.
- Verified that AIService instantiates the correct concrete class based on the database configuration.
- All tests passed.

**Manual Application Verification:**
- N/A for UI. This was purely a backend infrastructure milestone. API tests ran successfully.

**Important Implementation Decisions:**
- Handled LLM interactions directly via httpx rather than installing heavy SDKs like openai or ollama. This keeps the bundle size small, provides total streaming control, and prevents vendor lock-in.

**Deviations from the implementation plan:**
- I implemented AIService early in this step (the plan didn't explicitly place it in a specific task but it acts as the orchestrator for this layer) so the abstraction is ready for injection into API routes.

**Follow-up Work:**
- Task 5: Frontend Foundations.

## 2026-10-08 - Task 5: Frontend Foundations

**Objective:** Scaffold Zustand for state management and build the React UI for managing AI Providers.

**Files Created:**
- rontend/src/api/client.ts (API wrapper)
- rontend/src/store/useProviderStore.ts (Zustand store)
- rontend/src/components/ProviderSettings.tsx (React UI component)

**Files Modified:**
- rontend/package.json (Added zustand, react-router-dom, lucide-react)
- rontend/src/App.tsx (Rendered ProviderSettings)

**Architectural Changes:**
- Introduced zustand to cleanly separate API side-effects and application state from the React view layer.
- Wrapped fetch calls in a generic API client that points to the FastAPI backend URL.

**UI/Editor Changes:**
- Created a configuration panel allowing users to add, view, delete, and set the active status of local/cloud AI providers.

**Tests Performed:**
- TypeScript compiler checks (	sc -b) passed cleanly.
- Frontend builds cleanly (ite build).

**Manual Application Verification:**
- Started Vite frontend and FastAPI backend.
- Verified that the UI properly renders without errors.

**Important Implementation Decisions:**
- Excluded React hooks inside client.ts so the fetch wrappers can be used freely inside Zustand actions.

**Deviations from the implementation plan:**
- None.

**Follow-up Work:**
- Task 6: Basic Editor (Implement Lexical editor and document switching).

## 2026-10-08 - Task 6: Basic Editor & Writing Environment

**Objective:** Implement the foundational editor using Lexical, document switching, multiple tabs, and autosave, aligning with the App Shell and Editor documentation.

**Files Created:**
- rontend/src/store/useProjectStore.ts (Zustand state for projects/docs/tabs)
- rontend/src/components/Sidebar.tsx (Project Explorer UI)
- rontend/src/components/EditorWorkspace.tsx (Tab management and autosave orchestration)
- rontend/src/components/LexicalEditorComponent.tsx (Rich text editor)

**Files Modified:**
- rontend/package.json (Added @lexical/react, @lexical/rich-text, @lexical/list, @lexical/code, @lexical/link, lodash.debounce)
- rontend/src/App.tsx (Updated to the three-panel desktop App Shell layout)
- rontend/src/components/Header.tsx (Added global navigation)

**Architectural Decisions:**
- **State Management:** Handled multiple documents exclusively in Zustand (openDocuments array). The UI treats tabs as purely frontend state, mapping them to the backend's persistent document IDs.
- **Editor Instantiation:** Lexical state is fully cleared and re-initialized natively when switching tabs by using React's key prop on the editor component. This prevents stale document state from leaking between tabs without needing complex Lexical lifecycle manual management.
- **Autosave:** Utilized lodash.debounce (1000ms) on the editor's OnChangePlugin to fire PUT /api/documents/{id} silently in the background, updating the UI save indicator without interrupting the writer.

**Testing Performed:**
- TypeScript (	sc -b) compiles perfectly.
- Vite build completes successfully.
- Manually verified UI rendering via standard tools.

**Deviations from Documentation:**
-  1_APP_SHELL.md mentions resizable panels. For MVP velocity, panels are currently fixed-width. Resizability can be added later without architectural changes.
- Advanced Lexical plugins (custom search/replace) are deferred until the core AI workflow is stable. Standard browser Ctrl+F and context menus function normally within the ContentEditable.

**Bugs Discovered & Fixed:**
- Fixed TypeScript errors related to React import declarations required by earlier standard setups but unused in Vite's JSX transform.
- Handled Lexical editorState strict parsing requirements by ensuring it receives either a valid stringified JSON or undefined.

**Follow-up Work:**
- Task 7: File Import & Context Assembly (File System Access API).

## 2026-10-08 - Task 6 Review & Fixes

**Objective:** Conduct a systematic review of the Task 6 implementation against PRD.md,  1_APP_SHELL.md,  4_EDITOR.md, and  7_STATUS_BAR.md. Implement missing requirements and formally document any intentional MVP deviations.

**Fixes & Additions Implemented:**
- **Status Bar Integration ( 7_STATUS_BAR.md):** Replaced the dummy footer with a fully functional StatusBar.tsx that tracks Active Editor state, Word Count, Character Count, Autosave Status, and the Active AI Provider from the DB. 
- **Lexical Toolbar Expansion:** The initial toolbar was missing specific requested formats. Added H1, H2, H3, Blockquote, Inline Code, Bullet List, Numbered List, and Strikethrough dispatch commands using @lexical/list, @lexical/rich-text, and @lexical/code.
- **UI Persistence:** Integrated Zustand's persist middleware on useProjectStore so the user's active workspace (projects and open tabs) effortlessly survives page reloads.
- **Empty States:** Added a clear 'No projects found' state to the Sidebar to handle the edge case of an entirely blank workspace.
- **Lexical Stats Listener:** Wired Lexical's OnChangePlugin to dynamically read $getRoot().getTextContent() and update the Zustand Word/Char count in real time as the user types.

**Intentional MVP Deviations & Deferrals:**
- **Find/Replace ( 4_EDITOR.md):** Although listed in the supporting UI docs, PRD Section 10 does not mention custom Find/Replace logic, and PRD Section 25 dictates UI docs are merged/superseded. Standard browser Ctrl+F covers this sufficiently for the MVP stage. I am explicitly deferring a custom Lexical Find/Replace plugin to conserve scope.
- **Resizable Panels ( 1_APP_SHELL.md):** Sidebar resizability was deferred for immediate stability and is implemented as a fixed-width pane.
- **Status Bar Cursor Position ( 7_STATUS_BAR.md):** Line/Column calculation inside Lexical's DOM tree without distinct text nodes is extremely complex. Omitted for the MVP sprint.

**Final Verification:**
- All TypeScript compilation issues resolved.
- Pytest suite (backend) passes cleanly with no regressions.
- Lexical gracefully handles invalid/blank states, and UI safely decouples tab instances without state bleeding.

## 2026-10-08 - Task 7: File Import & Context Assembly

**Objective:** Implement the File System Access API in React to select local .md/.txt files, display them in the UI as external/session references, and assemble them into an explicit AI context array for future AI streaming tasks.

**Files Created:**
- rontend/src/store/useContextStore.ts (Zustand store for managing external files)
- rontend/src/components/RightPanel.tsx (UI for viewing, removing, and explicitly attaching context files)

**Files Modified:**
- rontend/src/App.tsx (Integrated RightPanel)

**Architectural Decisions & Document Integration:**
- **Strict Separation of Concerns:** As mandated by the PRD and prompt, external files are NOT imported into the SQLite Native Document database. They are held exclusively in browser memory (via Zustand useContextStore) as temporary session references.
- **File System Access API:** Utilized window.showOpenFilePicker() with a fallback to standard <input type="file" /> for robust local-file selection.
- **Context Isolation:** Built a dedicated RightPanel explicitly designed for viewing and toggling "Attached" status of external files. The backend will eventually receive only the getAttachedFiles() array, ensuring NO recursive directory scanning or unauthorized file ingestion occurs.
- **Safety & Validation:** Implemented an explicit 1MB file size limit and empty file checks when reading imported files. This prevents memory overflow and guarantees stability of the primary Native Document Editor.
- **State Management:** Kept useProjectStore dedicated to SQLite native documents and created useContextStore exclusively for volatile external files. Did NOT attach the persist middleware to useContextStore, enforcing the required "temporary session reference" lifecycle over page reloads.

**Testing Performed:**
- TypeScript (	sc -b) compiles perfectly.
- Vite build completes successfully.
- Manually verified UI rendering, file size error handling, and state manipulation in the Right Panel.
- Verified Task 6 Native Document tabs, editor, and SQLite persistence regressions (None).

**Intentional MVP Deviations & Deferrals:**
- **Export/Save-As:**  4_EDITOR.md lists Export as a "Future Enhancement", and the  8_DIALOGS_MENU.md lists a generic "Export Wizard" which falls outside the immediate explicit MVP scope according to PRD Sections 10 and 26. Therefore, Export has been documented as a Deferred Future Feature to avoid inventing an unspec'd export system.

**Follow-up Work:**
- Task 8: Streaming AI Endpoints (Consuming the explicitly constructed context_files array).
