# Task Prompt: M3-T03 — Atomic Acceptance, Rejection & Stale Check

---

## 1. Task Metadata

- **Task ID:** `M3-T03`
- **Title:** Atomic Acceptance, Rejection & Stale Check
- **Milestone:** M3 — First Complete AI Editing Workflow
- **Priority:** P1 (Core MVP)
- **Status:** BLOCKED
- **Prerequisites:** `M3-T02` (Must be `VERIFIED` before starting)
- **Scope & Complexity:** Medium
- **Blocks Subsequent Tasks:** Yes (`M4-T01`, `M5-T01`)

---

## 2. Objective

Complete the end-to-end AI editing loop with atomic acceptance, stale-selection protection, clean rejection, and single-step undo. Verify that the targeted editor text has not changed during generation before applying edits. Replace the original selection in a single atomic Lexical transaction so `Ctrl+Z` cleanly reverts the replacement, and trigger dirty tracking and autosave upon acceptance.

---

## 3. Repository Inspection

Before writing or editing code, inspect these specific files:
- `frontend/src/components/Editor.tsx`: Inspect Lexical history plugin configuration and editor update dispatching.
- `frontend/src/stores/useProposalStore.ts`: Inspect active snapshot and proposed text state.
- `frontend/src/stores/useWorkspaceStore.ts`: Inspect dirty tracking and autosave triggers.
- `frontend/src/components/proposal/ProposalPanel.tsx`: Inspect Accept and Reject button handlers.
- `docs/implementation-playbook/progress/IMPLEMENTATION_STATUS.md`: Confirm `M3-T02` is `VERIFIED`.

---

## 4. Current-State Verification

Before making modifications, confirm the baseline:
- [ ] Confirm `M3-T02` is marked `VERIFIED` in `IMPLEMENTATION_STATUS.md`.
- [ ] Confirm that clicking "Accept" does not yet mutate the Lexical editor.
- [ ] Verify that modifying editor text during an active generation currently does not invalidate the proposal.
- [ ] **Do NOT assume:** Do not split text replacement across multiple Lexical updates. It must occur within a single `editor.update()` transaction to preserve undo stack atomicity.

---

## 5. Implementation Procedure

Follow these steps in exact order:

1. **Implement Stale Selection Check:**
   - In `ProposalPanel.tsx`, before rendering the "Accept" action or executing apply:
     - Query current text in the editor at the snapshot's range or check `editor.getEditorState().read(...)`.
     - Compare `currentBufferVersion` against `snapshot.bufferVersion`:
       ```typescript
       const isStale = currentBufferVersion !== snapshot.bufferVersion;
       ```
     - If `isStale`:
       - Disable the "Accept" button.
       - Display a warning banner:
         > **Document changed during generation.** The targeted text was edited while this proposal was being created. Auto-apply is disabled to prevent text corruption. You can copy the proposal below to paste manually.
       - Provide a **"Copy to Clipboard"** button.

2. **Implement Atomic Apply Transaction in Lexical:**
   - In `frontend/src/components/editor/plugins/ProposalPlugin.tsx`:
     - Define `APPLY_PROPOSAL_COMMAND = createCommand('APPLY_PROPOSAL_COMMAND')`.
     - Register command handler:
       ```typescript
       editor.registerCommand(
         APPLY_PROPOSAL_COMMAND,
         ({ proposedText, snapshot }) => {
           editor.update(() => {
             // 1. Re-verify text at range
             const selection = $getSelection();
             // Restore selection to snapshot nodes if needed
             // 2. Insert proposed text as single atomic text node replacement
             $insertNodes([$createTextNode(proposedText)]);
           }, { tag: 'ai-proposal-apply' });
           return true;
         },
         COMMAND_PRIORITY_EDITOR
       );
       ```
   - Verify that this single `editor.update` block registers as exactly one entry in Lexical's undo history.

3. **Wire Accept and Reject Handlers:**
   - **On Accept:**
     - Dispatch `APPLY_PROPOSAL_COMMAND`.
     - Mark `useWorkspaceStore.isDirty = true`.
     - Trigger debounced autosave.
     - Close `ProposalPanel` and reset `useProposalStore`.
     - Show toast notification: "AI edit applied (Ctrl+Z to undo)".
   - **On Reject:**
     - Close `ProposalPanel`.
     - Clear `useProposalStore`.
     - Refocus the editor; manuscript content remains 100% unchanged.

4. **Verify Single-Step Undo:**
   - After applying an edit, press `Ctrl+Z` (or execute undo command).
   - Verify that the entire replaced text reverts back to `snapshot.originalText` in a single step, rather than character-by-character.

5. **Test Scenarios:**
   - Automated unit/component tests in `frontend/src/components/editor/__tests__/ProposalAcceptance.test.ts`:
     - Test normal accept replaces text and updates buffer.
     - Test rejection makes no change to editor.
     - Test stale buffer disables acceptance.
     - Test undo reverts replacement cleanly.

---

## 6. Files to Modify

### Files to Create:
- `frontend/src/components/editor/plugins/ProposalPlugin.tsx`: Lexical proposal command handler.
- `frontend/src/components/editor/__tests__/ProposalAcceptance.test.ts`: Acceptance tests.

### Files to Modify:
- `frontend/src/components/Editor.tsx`: Register `ProposalPlugin`.
- `frontend/src/components/proposal/ProposalPanel.tsx`: Wire stale checks, Accept, Reject, and Copy actions.

### Files to Delete:
- None.

---

## 7. API and Data Contracts

### Apply Command Payload:
```typescript
interface ApplyProposalPayload {
  snapshot: SelectionSnapshot;
  proposedText: string;
}
```

---

## 8. Testing Requirements

- **Atomic Replacement Test:** Assert text is replaced with new content in a single operation.
- **Undo Stack Test:** Assert single undo command restores original text completely.
- **Stale Detection Test:** Simulate typing in editor before accept; assert accept action is blocked.
- **Autosave Trigger Test:** Assert `isDirty` is set to true immediately following acceptance.

---

## 9. Acceptance Criteria

- [ ] Clicking "Accept" replaces the targeted selection with the proposal.
- [ ] Pressing `Ctrl+Z` immediately after acceptance restores the exact original text.
- [ ] Modifying the manuscript while generation is active disables "Accept" with an explanatory warning.
- [ ] Clicking "Reject" closes the review panel and leaves the document untouched.
- [ ] `npm run test` and `npm run build` pass with 0 errors.

---

## 10. Verification Commands

Execute the following exact commands in `frontend/`:

```powershell
cd d:\CS Projects\writing-ai\frontend

# 1. Run acceptance unit tests
npm run test

# 2. Run TypeScript build
npm run build

# 3. Run lint
npm run lint
```

---

## 11. Completion Report & Documentation

Upon successful execution:
1. Create completion report:
   `docs/implementation-playbook/reports/M3-T03-REPORT.md`  
   Use `docs/implementation-playbook/templates/IMPLEMENTATION_REPORT_TEMPLATE.md`.
2. Update `docs/implementation-playbook/progress/IMPLEMENTATION_STATUS.md`:
   - Set `M3-T03` status to `VERIFIED`.
   - Update `M4-T01` and `M5-T01` status from `BLOCKED` to `READY`.
   - Record completion date.

---

## 12. Stop Conditions

The coding agent MUST immediately stop execution, make no further edits, and report to the user if:
1. Prerequisite `M3-T02` is not verified.
2. Applying a proposal causes text corruption outside the targeted selection.
3. Undo requires multiple `Ctrl+Z` strokes to revert a single AI edit.
