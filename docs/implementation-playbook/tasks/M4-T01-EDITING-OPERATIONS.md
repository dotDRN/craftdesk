# Task Prompt: M4-T01 — Editing Operations Registry & Prompt Expansion

---

## 1. Task Metadata

- **Task ID:** `M4-T01`
- **Title:** Editing Operations Registry & Prompt Expansion
- **Milestone:** M4 — Additional Editing Operations
- **Priority:** P1 (Core MVP)
- **Status:** BLOCKED
- **Prerequisites:** `M3-T03` (Must be `VERIFIED` before starting)
- **Scope & Complexity:** Medium
- **Blocks Subsequent Tasks:** Yes (`M5-T02`)

---

## 2. Objective

Generalize the editing pipeline into a data-driven operations registry. Add support for core fiction editing operations: **Fix Grammar**, **Improve Description**, **Expand**, and **Condense**, each backed by dedicated prompt templates, temperature profiles, and system instructions. Expose these actions in the floating editor menu and review panel, reusing the deterministic streaming, diff, and atomic acceptance lifecycle established in Milestone M3.

---

## 3. Repository Inspection

Before writing or editing code, inspect these specific files:
- `backend/prompts/`: Inspect existing templates (`rewrite.md`).
- `backend/api/routes/ai.py`: Inspect rewrite route and parameter handling.
- `frontend/src/components/editor/FloatingActionMenu.tsx`: Inspect action button triggers.
- `frontend/src/components/proposal/ProposalPanel.tsx`: Inspect review panel headers and action buttons.
- `docs/implementation-playbook/progress/IMPLEMENTATION_STATUS.md`: Confirm `M3-T03` is `VERIFIED`.

---

## 4. Current-State Verification

Before making modifications, confirm the baseline:
- [ ] Confirm `M3-T03` is marked `VERIFIED` in `IMPLEMENTATION_STATUS.md`.
- [ ] Observe that only the generic "Rewrite" operation is currently supported.
- [ ] Confirm that fiction writers have no targeted button to fix typos without altering prose style.
- [ ] **Do NOT assume:** Do not create separate UI dialogs or separate routes for each operation. All editing operations MUST share the unified proposal review and diff lifecycle.

---

## 5. Implementation Procedure

Follow these steps in exact order:

1. **Create Specialized Markdown Prompt Templates (`backend/prompts/`):**
   - **`backend/prompts/grammar.md`**:
     - Strict instruction: Fix spelling, punctuation, and grammatical errors only. Do not rephrase, rewrite, or alter author voice or dialogue formatting.
     - Placeholders: `{{selection}}`, `{{context}}`.
   - **`backend/prompts/improve_description.md`**:
     - Focus on sensory imagery (sight, sound, smell, touch), evocative nouns, and strong verbs. Preserve plot continuity.
     - Placeholders: `{{selection}}`, `{{context}}`.
   - **`backend/prompts/expand.md`**:
     - Expand pacing, character interiority, and atmosphere without bloating sentences.
     - Placeholders: `{{selection}}`, `{{context}}`.
   - **`backend/prompts/condense.md`**:
     - Tighten prose, eliminate redundancies and excessive filtering verbs.
     - Placeholders: `{{selection}}`, `{{context}}`.

2. **Implement Backend Operation Registry (`backend/ai/operations.py`):**
   ```python
   from dataclasses import dataclass
   from typing import Dict

   @dataclass
   class OperationDefinition:
       id: str
       template_name: str
       default_temperature: float
       description: str

   OPERATIONS: Dict[str, OperationDefinition] = {
       "rewrite": OperationDefinition("rewrite", "rewrite", 0.7, "General prose polish"),
       "grammar": OperationDefinition("grammar", "grammar", 0.2, "Fix grammar and typos"),
       "improve_description": OperationDefinition("improve_description", "improve_description", 0.7, "Enrich sensory details"),
       "expand": OperationDefinition("expand", "expand", 0.8, "Flesh out scenes and interiority"),
       "condense": OperationDefinition("condense", "condense", 0.5, "Tighten sentences and cut fluff"),
   }
   ```
   - In `backend/api/routes/ai.py`, accept `operation: str = "rewrite"` in `RewriteRequest`. Look up the operation definition to select the prompt template and temperature.

3. **Implement Frontend Operations Registry (`frontend/src/core/operations/OperationRegistry.ts`):**
   - Define metadata:
     ```typescript
     export interface EditingOperation {
       id: 'rewrite' | 'grammar' | 'improve_description' | 'expand' | 'condense';
       label: string;
       icon: string;
       description: string;
     }
     ```
   - Export array of available operations with icons (`Sparkles`, `CheckCheck`, `Eye`, `Maximize2`, `Minimize2`).

4. **Update UI Components:**
   - **Floating Action Menu:**
     - Render primary quick buttons: "Rewrite", "Grammar", and an overflow dropdown for "Improve Description", "Expand", "Condense".
     - Clicking any action passes `{ operationId }` into the proposal store and initiates generation.
   - **Proposal Panel:**
     - Display active operation badge at the top (e.g. `[Grammar Fix]`).
     - Allow switching operations from within the review panel to re-run generation on the same snapshot without re-selecting text.

5. **Automated Testing:**
   - Test all prompt templates in `backend/tests/test_prompt_builder.py` with mock inputs.
   - Run `uv run pytest` and `npm run test`.
   - Run `uv run ruff check .` and `npm run lint`.

---

## 6. Files to Modify

### Files to Create:
- `backend/prompts/grammar.md`
- `backend/prompts/improve_description.md`
- `backend/prompts/expand.md`
- `backend/prompts/condense.md`
- `backend/ai/operations.py`: Backend operation definitions.
- `frontend/src/core/operations/OperationRegistry.ts`: Frontend operation definitions.

### Files to Modify:
- `backend/api/schemas/ai.py`: Add `operation` field to `RewriteRequest`.
- `backend/api/routes/ai.py`: Look up operation in `OPERATIONS`.
- `frontend/src/components/editor/FloatingActionMenu.tsx`: Support multiple operations.
- `frontend/src/components/proposal/ProposalPanel.tsx`: Display operation badge and switcher.

### Files to Delete:
- None.

---

## 7. API and Data Contracts

### Request Payload (`POST /api/ai/rewrite`):
```json
{
  "operation": "grammar",
  "selection": "The girl walk to the store yesterday and seen her friend.",
  "context": "Chapter 2...",
  "temperature": 0.2
}
```

---

## 8. Testing Requirements

- **Backend Route Test:** Verify `POST /api/ai/rewrite` with `operation: "grammar"` loads `grammar.md` and runs with temperature 0.2.
- **Negative Test:** Passing invalid `operation: "invalid_op"` returns HTTP 422 or 400.
- **Frontend Registry Test:** Assert all registered operations have corresponding icons and labels.

---

## 9. Acceptance Criteria

- [ ] All 5 operations (`rewrite`, `grammar`, `improve_description`, `expand`, `condense`) have verified markdown templates.
- [ ] "Fix Grammar" runs with low temperature (0.2) to prevent creative drift.
- [ ] Users can trigger any operation from the editor floating menu.
- [ ] The proposal review panel clearly identifies which operation produced the proposal.
- [ ] `uv run pytest` and `npm run build` pass cleanly.

---

## 10. Verification Commands

Execute the following exact commands:

```powershell
# 1. Backend tests
cd d:\CS Projects\writing-ai\backend
uv run pytest -v
uv run ruff check .

# 2. Frontend tests and build
cd d:\CS Projects\writing-ai\frontend
npm run test
npm run build
npm run lint
```

---

## 11. Completion Report & Documentation

Upon successful execution:
1. Create completion report:
   `docs/implementation-playbook/reports/M4-T01-REPORT.md`  
   Use `docs/implementation-playbook/templates/IMPLEMENTATION_REPORT_TEMPLATE.md`.
2. Update `docs/implementation-playbook/progress/IMPLEMENTATION_STATUS.md`:
   - Set `M4-T01` status to `VERIFIED`.
   - Check if `M5-T02` prerequisites are satisfied.
   - Record completion date.

---

## 12. Stop Conditions

The coding agent MUST immediately stop execution, make no further edits, and report to the user if:
1. Prerequisite `M3-T03` is not verified.
2. An operation prompt produces markdown formatting tags around output text (e.g. ```markdown) that corrupts the inserted text.
3. Operations require separate incompatible UI workflows.
