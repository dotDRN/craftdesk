# Task Prompt: M3-T02 — Proposal Review Panel & Word-Level Diff

---

## 1. Task Metadata

- **Task ID:** `M3-T02`
- **Title:** Proposal Review Panel & Word-Level Diff
- **Milestone:** M3 — First Complete AI Editing Workflow
- **Priority:** P1 (Core MVP)
- **Status:** BLOCKED
- **Prerequisites:** `M3-T01` (Must be `VERIFIED` before starting)
- **Scope & Complexity:** Medium
- **Blocks Subsequent Tasks:** Yes (`M3-T03`)

---

## 2. Objective

Build the proposal review container (`ProposalPanel.tsx`) and deterministic word-level diff renderer. Render live streaming tokens outside the editor without mutating the manuscript, provide a responsive "Stop Generation" button linked to `AbortController`, and upon completion, compute and display a word-level diff highlighting text additions in green and deletions in red strikethrough.

---

## 3. Repository Inspection

Before writing or editing code, inspect these specific files:
- `frontend/src/stores/useProposalStore.ts`: Inspect snapshot and streaming state from `M3-T01`.
- `frontend/src/api/aiClient.ts`: Inspect `streamRewrite` client from `M2-T04`.
- `frontend/src/App.tsx`: Inspect overall layout structure and available dock areas.
- `docs/implementation-playbook/progress/IMPLEMENTATION_STATUS.md`: Confirm `M3-T01` is `VERIFIED`.

---

## 4. Current-State Verification

Before making modifications, confirm the baseline:
- [ ] Confirm `M3-T01` is marked `VERIFIED` in `IMPLEMENTATION_STATUS.md`.
- [ ] Confirm there is no existing diff visualization or proposal review drawer.
- [ ] **Do NOT assume:** Do not automatically replace the user's text when generation finishes. The user must be shown the diff and given explicit control to accept or reject.

---

## 5. Implementation Procedure

Follow these steps in exact order:

1. **Implement Deterministic Word-Level Diff Utility (`frontend/src/core/diff/wordDiff.ts`):**
   - Check if `diff` package is installed; if not, install `diff` (`npm install diff @types/diff`) or implement a standard Myers / LCS word-level tokenizer:
     ```typescript
     import { diffWordsWithSpace } from 'diff';

     export interface DiffChunk {
       type: 'added' | 'removed' | 'unchanged';
       value: string;
     }

     export function computeWordDiff(original: string, proposed: string): DiffChunk[] {
       const changes = diffWordsWithSpace(original, proposed);
       return changes.map(change => ({
         type: change.added ? 'added' : change.removed ? 'removed' : 'unchanged',
         value: change.value,
       }));
     }
     ```

2. **Create Diff Visualization Component (`frontend/src/components/proposal/WordDiffView.tsx`):**
   - Render chunks with clear styling:
     - `added`: green text, light green background (`bg-green-50 text-green-800 dark:bg-green-950/40 dark:text-green-300`).
     - `removed`: red text, strikethrough, light red background (`bg-red-50 text-red-800 line-through dark:bg-red-950/40 dark:text-red-300`).
     - `unchanged`: neutral text (`text-foreground`).

3. **Build Proposal Panel (`frontend/src/components/proposal/ProposalPanel.tsx`):**
   - Container states:
     - **Streaming:** Show pulsing indicator, live accumulating text, and prominent **"Stop Generating"** button (triggers abort signal).
     - **Reviewing:** Show side-by-side or diff tabs:
       - Tab 1: **"Diff View"** (renders `<WordDiffView />`).
       - Tab 2: **"Clean Proposal"** (renders pure proposed text).
     - **Actions Footer:**
       - **"Accept"** button (primary, green, keyboard shortcut: `Ctrl+Enter`).
       - **"Reject"** button (outline, keyboard shortcut: `Escape`).
       - **"Retry"** button (re-triggers generation with same snapshot).

4. **Wire Streaming Lifecycle:**
   - In `ProposalPanel`:
     - Create `abortControllerRef = useRef<AbortController | null>(null)`.
     - When proposal review opens:
       ```typescript
       abortControllerRef.current = new AbortController();
       aiClient.streamRewrite(
         { selection: snapshot.originalText, context: snapshot.contextBefore + snapshot.contextAfter },
         {
           onToken: (tok) => appendToken(tok),
           onDone: (text) => setFinalText(text),
           onError: (err) => setError(err.message),
           onAbort: () => setStatus('aborted')
         },
         abortControllerRef.current.signal
       );
       ```

5. **Mount Panel into Application Layout:**
   - Mount `<ProposalPanel />` in `frontend/src/App.tsx` (e.g., as a right drawer or floating card below active selection).

6. **Verify Build and Tests:**
   - Write unit tests for `wordDiff.ts` verifying word insertions, deletions, and punctuation differences.
   - Run `npm run test` and `npm run build`.

---

## 6. Files to Modify

### Files to Create:
- `frontend/src/core/diff/wordDiff.ts`: Word diff algorithm.
- `frontend/src/core/diff/__tests__/wordDiff.test.ts`: Diff tests.
- `frontend/src/components/proposal/WordDiffView.tsx`: Visual diff component.
- `frontend/src/components/proposal/ProposalPanel.tsx`: Proposal container.

### Files to Modify:
- `frontend/src/App.tsx`: Mount ProposalPanel.
- `frontend/package.json`: Add `diff` dependency if required.

### Files to Delete:
- None.

---

## 7. API and Data Contracts

### Diff Output Structure:
```typescript
[
  { type: "unchanged", value: "The night was " },
  { type: "removed", value: "dark and stormy" },
  { type: "added", value: "suffocated by heavy rain" },
  { type: "unchanged", value: "." }
]
```

---

## 8. Testing Requirements

- **Diff Unit Tests:** Verify additions, deletions, whitespace preservation, punctuation changes.
- **Abort Test:** Clicking Stop aborts the active stream and preserves partially generated tokens without throwing errors.
- **Rendering Test:** Verify diff view renders without layout shifts or text overlap.

---

## 9. Acceptance Criteria

- [ ] Generation streams live tokens into the ProposalPanel without altering the editor.
- [ ] Clicking "Stop" immediately stops generation.
- [ ] Finished generation displays a word-level diff with clear additions and deletions.
- [ ] `npm run test` and `npm run build` pass with 0 errors.

---

## 10. Verification Commands

Execute the following exact commands in `frontend/`:

```powershell
cd d:\CS Projects\writing-ai\frontend

# 1. Run diff tests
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
   `docs/implementation-playbook/reports/M3-T02-REPORT.md`  
   Use `docs/implementation-playbook/templates/IMPLEMENTATION_REPORT_TEMPLATE.md`.
2. Update `docs/implementation-playbook/progress/IMPLEMENTATION_STATUS.md`:
   - Set `M3-T02` status to `VERIFIED`.
   - Update `M3-T03` status from `BLOCKED` to `READY`.
   - Record completion date.

---

## 12. Stop Conditions

The coding agent MUST immediately stop execution, make no further edits, and report to the user if:
1. Prerequisite `M3-T01` is not verified.
2. Diff library causes performance stutter or browser freezing on large selections (> 2,000 words).
3. Tokens stream directly into the Lexical manuscript buffer instead of the proposal container.
