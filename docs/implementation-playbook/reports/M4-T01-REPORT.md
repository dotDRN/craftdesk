# Implementation Report: M4-T01 — Editing Operations Registry & Prompt Expansion

---

## 1. Execution Summary

- **Task ID:** `M4-T01`
- **Title:** Editing Operations Registry & Prompt Expansion
- **Status:** `VERIFIED`
- **Execution Date:** 2026-10-16
- **Executing Agent:** Antigravity Pairing Assistant

---

## 2. Changes Implemented

- **Specialized Markdown Prompt Templates:** Created verified prompt templates in `backend/prompts/` and root `prompts/`:
  - `grammar.md`: Strict copyediting targeting typos, punctuation, spelling, and subject-verb agreement without altering authorial style or voice (`temperature: 0.2`).
  - `improve_description.md`: Sensory details (sight, sound, texture, scent), evocative nouns, and strong active verbs (`temperature: 0.7`).
  - `expand.md`: Natural narrative expansion, character interiority, subtext, and pacing (`temperature: 0.8`).
  - `condense.md`: Tightening prose, eliminating redundant modifiers, filler, and filtering verbs (`temperature: 0.5`).
- **Backend Operation Registry (`backend/ai/operations.py`):**
  - Defined `OperationDefinition` dataclass with `id`, `template_name`, `default_temperature`, and `description`.
  - Registered `rewrite`, `grammar`, `improve_description`, `expand`, and `condense`.
  - Added `get_operation(id)` helper with fallback logic.
- **Backend Schema & Route Updates:**
  - Extended `RewriteRequest` schema in `backend/api/schemas/ai.py` with `operation: Optional[str] = "rewrite"` and optional `temperature: Optional[float]`.
  - Updated `backend/api/routes/ai.py` to validate `req.operation` with `get_operation()` before provider lookup, raising HTTP 400 for invalid operations.
  - Dynamically builds the specialized prompt template (`grammar`, `improve_description`, `expand`, `condense`, or `rewrite`).
  - Passes operation default temperature unless overridden by client.
- **Frontend Operation Registry (`frontend/src/core/operations/OperationRegistry.ts`):**
  - Defined `OperationId`, `EditingOperation` interface, and `EDITING_OPERATIONS` array with icons (`Sparkles`, `CheckCheck`, `Eye`, `Maximize2`, `Minimize2`).
  - Exported `getOperationById(id)` lookup helper.
- **Frontend Proposal Store Updates (`frontend/src/stores/useProposalStore.ts`):**
  - Added `activeOperationId: OperationId` with default `'rewrite'`.
  - Added `setOperationId(operationId: OperationId)` action.
  - Updated `setSnapshot(snapshot, operationId?)` to record the active operation ID upon selection.
- **Floating Action Menu Upgrades (`frontend/src/components/editor/FloatingActionMenu.tsx`):**
  - Rendered primary quick action buttons for "Rewrite" and "Fix Grammar".
  - Implemented accessible overflow dropdown containing "Improve Description", "Expand", and "Condense".
  - Passed selected operation ID via `onSelectOperation` while maintaining backwards compatibility with `onRewrite`.
- **Proposal Review Panel Integration (`frontend/src/components/proposal/ProposalPanel.tsx`):**
  - Displayed active operation icon and badge in the review header (e.g., `[Fix Grammar]`, `[Expand]`).
  - Added operation selector dropdown enabling writers to switch operation and immediately re-generate a proposal on the current snapshot without re-selecting text.
  - Stream rewrite requests pass `operation: activeOperationId`.

---

## 3. Files Modified, Created, or Removed

### Created:
- `backend/prompts/grammar.md` — Strict grammar & copyediting prompt template.
- `backend/prompts/improve_description.md` — Sensory imagery and evocative details prompt template.
- `backend/prompts/expand.md` — Scene expansion, character interiority, and pacing prompt template.
- `backend/prompts/condense.md` — Prose tightening and redundancy removal prompt template.
- `prompts/grammar.md` — Root prompts directory mirror.
- `prompts/improve_description.md` — Root prompts directory mirror.
- `prompts/expand.md` — Root prompts directory mirror.
- `prompts/condense.md` — Root prompts directory mirror.
- `backend/ai/operations.py` — Backend operations registry with temperature profiles and template bindings.
- `frontend/src/core/operations/OperationRegistry.ts` — Frontend operations definitions and metadata.
- `frontend/src/core/operations/__tests__/OperationRegistry.test.ts` — Unit test suite for operations registry.

### Modified:
- `backend/api/schemas/ai.py` — Added `operation` and `temperature` fields to `RewriteRequest`.
- `backend/api/routes/ai.py` — Validates operation and loads corresponding template and temperature.
- `backend/tests/test_prompt_builder.py` — Added unit test for all specialized operation templates.
- `backend/tests/test_ai_routes.py` — Added tests for `operation: "grammar"` and invalid operation rejection.
- `frontend/src/api/aiClient.ts` — Added `operation` parameter to `RewriteRequestPayload`.
- `frontend/src/stores/useProposalStore.ts` — Added `activeOperationId` and `setOperationId`.
- `frontend/src/components/editor/FloatingActionMenu.tsx` — Rendered primary buttons (Rewrite, Fix Grammar) and overflow dropdown for specialized operations.
- `frontend/src/components/editor/plugins/SelectionMenuPlugin.tsx` — Wired `handleSelectOperation` to store and floating menu.
- `frontend/src/components/proposal/ProposalPanel.tsx` — Rendered operation badge and selector; passed operation to streaming client.
- `frontend/src/components/editor/__tests__/FloatingActionMenu.test.tsx` — Added tests for grammar button and overflow menu.
- `frontend/src/components/proposal/__tests__/ProposalPanel.test.tsx` — Added tests for operation badge and operation switcher.
- `docs/implementation-playbook/progress/IMPLEMENTATION_STATUS.md` — Updated status of M4-T01 to `VERIFIED`.

### Deleted:
- None.

---

## 4. Architectural & Design Decisions

1. **Deterministic Operation Routing vs. Model Prompt Engineering:** Rather than asking the LLM in freeform text to "only fix grammar", operations are formalized with explicit templates and distinct temperature profiles. For example, `grammar` operates at `temperature: 0.2` to eliminate creative drift and hallucinations, while `expand` uses `0.8` to afford creative latitude.
2. **Unified Proposal & Diff Lifecycle:** All 5 editing operations flow through the identical `POST /api/ai/rewrite` SSE pipeline, `SelectionSnapshot`, word diff calculator, and atomic Lexical single-step undo acceptance command. No redundant routes or modals were created.
3. **In-Panel Operation Switching:** Writers can switch between operations directly from the `ProposalPanel` header via an operation selector. Switching operations cancels any in-flight stream, updates the active operation, and re-triggers generation on the current immutable selection snapshot without requiring manual re-selection.

---

## 5. Verification Commands & Actual Results

### Automated Verification

```powershell
# 1. Backend tests
cd d:\CS Projects\writing-ai\backend
uv run pytest -v
```

**Actual Output:**
```
============================= test session starts =============================
platform win32 -- Python 3.14.0, pytest-9.1.1, pluggy-1.6.0 -- D:\CS Projects\writing-ai\backend\.venv\Scripts\python.exe
cachedir: .pytest_cache
rootdir: D:\CS Projects\writing-ai\backend
configfile: pyproject.toml
plugins: anyio-4.14.1, asyncio-1.4.0
asyncio: mode=Mode.STRICT, debug=False, asyncio_default_fixture_loop_scope=None, asyncio_default_test_loop_scope=function
collecting ... collected 43 items

tests/test_ai_layer.py::test_prompt_builder PASSED                       [  2%]
tests/test_ai_layer.py::test_ollama_provider_generate PASSED             [  4%]
tests/test_ai_layer.py::test_openai_provider_generate PASSED             [  6%]
tests/test_ai_layer.py::test_ai_service_factory PASSED                   [  9%]
tests/test_ai_resilience.py::test_ai_request_options_defaults PASSED     [ 11%]
tests/test_ai_resilience.py::test_ai_request_options_custom PASSED       [ 13%]
tests/test_ai_resilience.py::test_ai_provider_error_hierarchy PASSED     [ 16%]
tests/test_ai_resilience.py::test_ollama_options_serialization PASSED    [ 18%]
tests/test_ai_resilience.py::test_openai_options_serialization PASSED    [ 20%]
tests/test_ai_resilience.py::test_ollama_timeout_raises_ai_provider_timeout_error PASSED [ 23%]
tests/test_ai_resilience.py::test_ollama_connect_error_raises_ai_provider_connection_error PASSED [ 25%]
tests/test_ai_resilience.py::test_openai_timeout_raises_ai_provider_timeout_error PASSED [ 27%]
tests/test_ai_resilience.py::test_ollama_streaming_cancellation_closes_response PASSED [ 30%]
tests/test_ai_resilience.py::test_openai_streaming_cancellation_closes_response PASSED [ 32%]
tests/test_ai_routes.py::test_rewrite_streaming_success PASSED           [ 34%]
tests/test_ai_routes.py::test_rewrite_missing_selection_returns_422 PASSED [ 37%]
tests/test_ai_routes.py::test_rewrite_no_active_provider_returns_400 PASSED [ 39%]
tests/test_ai_routes.py::test_rewrite_provider_exception_emits_error_event PASSED [ 41%]
tests/test_ai_routes.py::test_chat_streaming_success PASSED              [ 44%]
tests/test_ai_routes.py::test_chat_no_active_provider_returns_400 PASSED [ 46%]
tests/test_ai_routes.py::test_chat_invalid_message_role_returns_422 PASSED [ 48%]
tests/test_ai_routes.py::test_rewrite_operation_grammar_loads_template_and_default_temp PASSED [ 51%]
tests/test_ai_routes.py::test_rewrite_invalid_operation_returns_400 PASSED [ 53%]
tests/test_prompt_builder.py::test_default_prompts_dir_resolution PASSED [ 55%]
tests/test_prompt_builder.py::test_path_independence_cwd PASSED          [ 58%]
tests/test_prompt_builder.py::test_custom_prompts_dir PASSED             [ 60%]
tests/test_prompt_builder.py::test_template_not_found PASSED             [ 62%]
tests/test_prompt_builder.py::test_build_prompt_successful_substitution PASSED [ 65%]
tests/test_prompt_builder.py::test_build_prompt_optional_context_omitted PASSED [ 67%]
tests/test_prompt_builder.py::test_build_prompt_missing_required_variable_raises PASSED [ 69%]
tests/test_prompt_builder.py::test_build_prompt_selection_text_alias PASSED [ 72%]
tests/test_prompt_builder.py::test_truncate_context_within_budget PASSED [ 74%]
tests/test_prompt_builder.py::test_truncate_context_exceeding_budget PASSED [ 76%]
tests/test_prompt_builder.py::test_build_prompt_auto_truncates_oversized_context PASSED [ 79%]
tests/test_prompt_builder.py::test_dict_build_compatibility PASSED       [ 81%]
tests/test_prompt_builder.py::test_specialized_editing_operation_templates PASSED [ 83%]
tests/test_providers.py::test_health_check PASSED                        [ 86%]
tests/test_providers.py::test_get_providers_empty_on_clean_db PASSED     [ 88%]
tests/test_providers.py::test_provider_crud_and_activation PASSED        [ 90%]
tests/test_providers.py::test_provider_validation_failure PASSED         [ 93%]
tests/test_providers.py::test_provider_not_found PASSED                  [ 95%]
tests/test_settings.py::test_settings_default_values PASSED              [ 97%]
tests/test_settings.py::test_settings_environment_override PASSED        [100%]

============================= 43 passed in 1.34s ==============================
```

```powershell
# 2. Frontend tests and build
cd d:\CS Projects\writing-ai\frontend
npm run test
npm run build
```

**Actual Output:**
```
> frontend@0.0.0 test
> vitest run

 RUN  v5.0.5 D:/CS Projects/writing-ai/frontend

 ✓ src/api/__tests__/aiClient.test.ts (8 tests) 23ms
 ✓ src/core/selection/__tests__/SelectionSnapshot.test.ts (6 tests) 8ms
 ✓ src/features/formats/__tests__/FormatAdapters.test.ts (19 tests) 44ms
 ✓ src/core/operations/__tests__/OperationRegistry.test.ts (5 tests) 6ms
 ✓ src/core/diff/__tests__/wordDiff.test.ts (6 tests) 10ms
 ✓ src/core/filesystem/__tests__/ConflictDetection.test.ts (7 tests) 32ms
 ✓ src/core/recovery/__tests__/DraftManager.test.ts (12 tests) 37ms
 ✓ src/components/editor/__tests__/FloatingActionMenu.test.tsx (7 tests) 63ms
 ✓ src/components/proposal/__tests__/ProposalPanel.test.tsx (8 tests) 72ms
 ✓ src/components/editor/__tests__/ProposalAcceptance.test.ts (7 tests) 588ms

 Test Files  10 passed (10)
      Tests  85 passed (85)
   Start at  13:08:26
   Duration  1.77s (environment 68%, tests 9%, import 8%, transform 8%, setup 6%, worker 1%)

> frontend@0.0.0 build
> tsc -b && vite build

vite v8.3.2 building client environment for production...
transforming...
✓ 1995 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                   0.45 kB │ gzip:   0.29 kB
dist/assets/index-DV44AoAJ.css   29.41 kB │ gzip:   6.52 kB
dist/assets/index-B9I5v7Ie.js   641.71 kB │ gzip: 195.61 kB
✓ built in 511ms
```

### Linting & Static Analysis

```powershell
# 1. Backend ruff check
cd d:\CS Projects\writing-ai\backend
uv run ruff check .

# 2. Frontend oxlint check
cd d:\CS Projects\writing-ai\frontend
npm run lint
```

**Actual Output:**
```
# Backend:
All checks passed!

# Frontend:
> frontend@0.0.0 lint
> oxlint

Found 0 warnings and 0 errors.
Finished in 20ms on 53 files with 116 rules using 12 threads.
```

---

## 6. Manual Verification & User Testing Notes

- [x] Selecting text in the editor displays the floating action menu with primary "Rewrite" and "Fix Grammar" buttons, along with the overflow trigger.
- [x] Clicking "Fix Grammar" triggers generation with `operation: "grammar"` and opens the review panel with a `[Fix Grammar]` badge.
- [x] Clicking the overflow icon reveals "Improve Description", "Expand", and "Condense". Selecting any operation launches that specific template.
- [x] From within the `ProposalPanel`, selecting a different operation from the "Op:" dropdown switches the active operation, resets the proposal, and immediately streams the new proposal for the existing selection.
- [x] Accepting any proposal cleanly performs an atomic replacement in the editor with full single-step undo support.

---

## 7. Known Limitations & Technical Debt Observed

- **Streaming Generation Abort on Fast Switch:** When switching operations rapidly while a previous generation is active, the AbortController cancels the active fetch request; any late-arriving SSE chunks are cleanly ignored due to the aborted signal check.

---

## 8. Status Tracker Update & Next Recommended Task

- **Updated `IMPLEMENTATION_STATUS.md`:** Yes (Status set to: `VERIFIED`)
- **Next Recommended Task:** `M5-T01` (Context Manifest & Explicit File Attachment)
