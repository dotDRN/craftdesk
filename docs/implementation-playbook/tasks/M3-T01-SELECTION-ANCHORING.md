# Task Prompt: M3-T01 — Selection Capture & Floating Action Trigger

---

## 1. Task Metadata

- **Task ID:** `M3-T01`
- **Title:** Selection Capture & Floating Action Trigger
- **Milestone:** M3 — First Complete AI Editing Workflow
- **Priority:** P1 (Core MVP)
- **Status:** BLOCKED
- **Prerequisites:** `M1-T03`, `M2-T04` (Both must be `VERIFIED` before starting)
- **Scope & Complexity:** Medium
- **Blocks Subsequent Tasks:** Yes (`M3-T02`)

---

## 2. Objective

Build an interactive selection listener and floating contextual AI menu within the Lexical editor. When a writer highlights text, capture an immutable selection snapshot (exact selected text, character offsets or node keys, current buffer revision number, and surrounding paragraph context). Display a lightweight floating trigger bar with a "Rewrite" button that passes the immutable snapshot into the proposal generation pipeline.

---

## 3. Repository Inspection

Before writing or editing code, inspect these specific files:
- `frontend/src/components/Editor.tsx`: Inspect the Lexical composer configuration, existing plugins, and editor container.
- `frontend/src/stores/useEditorStore.ts`: Inspect editor state management.
- `frontend/src/api/aiClient.ts`: Inspect `streamRewrite` client created in `M2-T04`.
- `docs/implementation-playbook/progress/IMPLEMENTATION_STATUS.md`: Confirm `M1-T03` and `M2-T04` are `VERIFIED`.

---

## 4. Current-State Verification

Before making modifications, confirm the baseline:
- [ ] Confirm `M1-T03` and `M2-T04` are marked `VERIFIED` in `IMPLEMENTATION_STATUS.md`.
- [ ] In `Editor.tsx`, observe that highlighting text does not summon any contextual action menu.
- [ ] Confirm that no immutable selection snapshot data structure exists.
- [ ] **Do NOT assume:** Do not mutate the Lexical document during selection or generation. Text in the editor must remain untouched until the user explicitly accepts a proposal.

---

## 5. Implementation Procedure

Follow these steps in exact order:

1. **Define Selection Snapshot Interface (`frontend/src/types/selection.ts`):**
   ```typescript
   export interface SelectionSnapshot {
     id: string;
     originalText: string;
     nodeKeys: string[];
     startOffset: number;
     endOffset: number;
     contextBefore: string;
     contextAfter: string;
     bufferVersion: number;
     timestamp: number;
   }
   ```

2. **Create Selection Snapshot Store (`frontend/src/stores/useProposalStore.ts`):**
   - Create Zustand store `useProposalStore` tracking:
     - `activeSnapshot: SelectionSnapshot | null`
     - `isGenerating: boolean`
     - `proposedText: string`
     - `error: string | null`
     - Actions: `setSnapshot`, `clearSnapshot`, `setGenerating`, `appendToken`, `setError`, `reset`.

3. **Build Lexical Selection Plugin (`frontend/src/components/editor/plugins/SelectionMenuPlugin.tsx`):**
   - Listen to `SELECTION_CHANGE_COMMAND` and editor updates:
     - Read `$getSelection()`. If selection is collapsed or empty, hide floating menu.
     - If `$isRangeSelection(selection)` and `!selection.isCollapsed()`:
       - Extract `selectedText = selection.getTextContent()`.
       - If `selectedText.trim().length === 0`, ignore.
       - Calculate DOM bounding rect from `window.getSelection()?.getRangeAt(0).getBoundingClientRect()`.
       - Extract surrounding context: read preceding text (up to 500 characters) and succeeding text (up to 500 characters).
       - Record current `bufferVersion` (incremented on each editor change).

4. **Build Floating Action Menu Component (`frontend/src/components/editor/FloatingActionMenu.tsx`):**
   - Position floating toolbar directly above the highlighted text using fixed/absolute positioning anchored to the selection rect.
   - Render button:
     - "Rewrite" (with Sparkles icon).
   - On click "Rewrite":
     - Save immutable snapshot to `useProposalStore.setSnapshot(...)`.
     - Hide the floating menu.
     - Open the Proposal Review Panel (implemented in `M3-T02`).

5. **Register Plugin in `Editor.tsx`:**
   - Add `<SelectionMenuPlugin />` inside the `<LexicalComposer>` tree in `Editor.tsx`.

6. **Verify Build and Tests:**
   - Run `npm run build` and `npm run lint`.
   - Verify that selecting text in the editor displays the menu at the cursor coordinates.

---

## 6. Files to Modify

### Files to Create:
- `frontend/src/types/selection.ts`: Selection data models.
- `frontend/src/stores/useProposalStore.ts`: Proposal lifecycle state.
- `frontend/src/components/editor/plugins/SelectionMenuPlugin.tsx`: Lexical selection listener.
- `frontend/src/components/editor/FloatingActionMenu.tsx`: Floating action toolbar.

### Files to Modify:
- `frontend/src/components/Editor.tsx`: Register `SelectionMenuPlugin`.

### Files to Delete:
- None.

---

## 7. API and Data Contracts

### Selection Snapshot Model:
```typescript
{
  "id": "uuid-v4",
  "originalText": "The night was dark and stormy.",
  "startOffset": 142,
  "endOffset": 172,
  "contextBefore": "Rain tapped gently against the window pane. ",
  "contextAfter": " A flash of lightning illuminated the empty garden.",
  "bufferVersion": 12,
  "timestamp": 1718000000000
}
```

---

## 8. Testing Requirements

- **Unit Tests:** Verify `SelectionSnapshot` capture correctly slices context strings without out-of-bounds errors.
- **Component Tests:** Verify floating menu renders when text is selected and disappears when selection collapses.
- **Immutability Check:** Verify that subsequent typing in the editor does not mutate an already-captured `SelectionSnapshot`.

---

## 9. Acceptance Criteria

- [ ] Highlighting non-empty text in the editor summons the floating action menu above the selection.
- [ ] Clicking outside the selection or pressing `Escape` dismisses the floating menu.
- [ ] Clicking "Rewrite" captures an immutable `SelectionSnapshot` with exact text and surrounding context.
- [ ] `npm run build` and `npm run lint` pass with 0 errors.

---

## 10. Verification Commands

Execute the following exact commands in `frontend/`:

```powershell
cd d:\CS Projects\writing-ai\frontend

# 1. Run unit tests
npm run test

# 2. Verify TypeScript build
npm run build

# 3. Verify linting
npm run lint
```

---

## 11. Completion Report & Documentation

Upon successful execution:
1. Create completion report:
   `docs/implementation-playbook/reports/M3-T01-REPORT.md`  
   Use `docs/implementation-playbook/templates/IMPLEMENTATION_REPORT_TEMPLATE.md`.
2. Update `docs/implementation-playbook/progress/IMPLEMENTATION_STATUS.md`:
   - Set `M3-T01` status to `VERIFIED`.
   - Update `M3-T02` status from `BLOCKED` to `READY`.
   - Record completion date.

---

## 12. Stop Conditions

The coding agent MUST immediately stop execution, make no further edits, and report to the user if:
1. Prerequisites `M1-T03` or `M2-T04` are not verified.
2. Floating menu causes editor input lag or selection flickering.
3. Implementation modifies document content without user initiating an accept action.
