# Task Prompt: M1-T02 — Safe Autosave, Dirty Tracking & Draft Recovery

---

## 1. Task Metadata

- **Task ID:** `M1-T02`
- **Title:** Safe Autosave, Dirty Tracking & Draft Recovery
- **Milestone:** M1 — Filesystem & Editor Integrity
- **Priority:** P1 (Core MVP)
- **Status:** BLOCKED
- **Prerequisites:** `M1-T01` (Must be `VERIFIED` before starting)
- **Scope & Complexity:** Medium
- **Blocks Subsequent Tasks:** Yes (`M1-T03`)

---

## 2. Objective

Implement robust dirty tracking, atomic autosave, and local IndexedDB draft recovery. Prevent redundant disk writes by ensuring saves only occur when editor content differs from the disk baseline. Protect the writer's work against tab crashes, accidental navigation, or revoked File System Access API permissions by maintaining debounced emergency draft snapshots in IndexedDB with automated recovery detection on file open.

---

## 3. Repository Inspection

Before writing or editing code, inspect these specific files:
- `frontend/src/stores/useWorkspaceStore.ts`: Inspect `saveFile`, `activeFile`, `isDirty`, and autosave debouncing.
- `frontend/src/core/filesystem/BrowserFileSystemAdapter.ts`: Inspect `writeFile` implementation and permission handling.
- `frontend/src/components/Editor.tsx`: Inspect how editor changes notify stores.
- `frontend/src/stores/useEditorStore.ts`: Inspect editor content buffer.
- `docs/implementation-playbook/progress/IMPLEMENTATION_STATUS.md`: Confirm `M1-T01` is `VERIFIED`.

---

## 4. Current-State Verification

Before making modifications, confirm the baseline:
- [ ] Confirm `M1-T01` is marked `VERIFIED` in `IMPLEMENTATION_STATUS.md`.
- [ ] Observe whether opening a file currently sets `isDirty` or triggers a disk write.
- [ ] Confirm that if a browser tab is reloaded while editing, unsaved typed text is lost if File System Access write permissions were not yet granted or autosave had not triggered.
- [ ] **Do NOT assume:** Do not use backend SQLite to store drafts. Draft recovery is strictly client-side via IndexedDB (ADR-001).

---

## 5. Implementation Procedure

Follow these steps in exact order:

1. **Harden Dirty State Tracking in `useWorkspaceStore`:**
   - Maintain a baseline content snapshot `cleanSnapshot: string | null` when a file is loaded or successfully written to disk.
   - When the editor emits content updates, compute dirty state:
     ```typescript
     const isDirty = currentContent !== state.cleanSnapshot;
     ```
   - Only activate autosave debouncing when `isDirty === true`. Opening a file or switching active files must NOT mark the buffer dirty or trigger a save.

2. **Implement IndexedDB Emergency Draft Manager (`frontend/src/core/recovery/DraftManager.ts`):**
   - Create an IndexedDB store named `writing_studio_drafts` with object store `drafts` (key: `filePath`).
   - Define schema:
     ```typescript
     interface DraftRecord {
       filePath: string;
       content: string;
       timestamp: number;
       diskBaselineTimestamp: number;
     }
     ```
   - Implement methods:
     - `saveDraft(filePath: string, content: string, baselineTimestamp: number): Promise<void>`
     - `getDraft(filePath: string): Promise<DraftRecord | null>`
     - `clearDraft(filePath: string): Promise<void>`
   - Trigger `saveDraft` whenever content changes (debounced at 500ms).
   - Call `clearDraft` when the file is successfully saved to disk.

3. **Implement Draft Recovery Prompt on File Open:**
   - In `useWorkspaceStore.openFile(path)`:
     - Read the file content from disk.
     - Query `DraftManager.getDraft(path)`.
     - If a draft exists and its content differs from the disk content, trigger a recovery dialog:
       - Options: **"Restore Draft (Recommended)"** vs. **"Discard Draft and Load Disk"**.
       - If user chooses "Restore Draft", load the draft content and mark the buffer dirty.
       - If user chooses "Discard Draft", delete the IndexedDB draft and load the disk version.

4. **Verify Autosave and Recovery Flow:**
   - Write automated unit tests for `DraftManager` in `frontend/src/core/recovery/__tests__/DraftManager.test.ts` (using `fake-indexeddb` or mock IndexedDB if available in test environment).
   - Ensure `npm run build` succeeds with 0 type errors.

---

## 6. Files to Modify

### Files to Create:
- `frontend/src/core/recovery/DraftManager.ts`: IndexedDB draft persistence.
- `frontend/src/core/recovery/__tests__/DraftManager.test.ts`: DraftManager unit tests.
- `frontend/src/components/dialogs/DraftRecoveryDialog.tsx`: Dialog prompting user to restore or discard draft.

### Files to Modify:
- `frontend/src/stores/useWorkspaceStore.ts`: Integrate clean snapshot dirty tracking, DraftManager saving, and draft clearance on successful disk save.
- `frontend/package.json`: Add `fake-indexeddb` to devDependencies if needed for testing.

### Files to Delete:
- None.

---

## 7. API and Data Contracts

### Draft Store Record (IndexedDB):
```typescript
interface DraftRecord {
  filePath: string;           // Primary Key
  content: string;            // Raw serialized document string
  timestamp: number;          // Unix epoch milliseconds of draft save
  diskBaselineTimestamp: number; // File lastModified epoch at time of opening
}
```

---

## 8. Testing Requirements

- **Unit Tests:** `DraftManager` store, retrieve, and delete operations.
- **Dirty State Logic:** Verify opening a file sets `isDirty = false`. Verify typing text sets `isDirty = true`. Verify reverting text back to original sets `isDirty = false`.
- **Negative Tests:** Storage quota errors handled gracefully without crashing the editor.

---

## 9. Acceptance Criteria

- [ ] Opening a file does not trigger a disk write or set `isDirty` to true.
- [ ] Modifying text marks `isDirty = true` and updates IndexedDB draft within 500ms.
- [ ] Saving to disk successfully clears the IndexedDB draft and sets `isDirty = false`.
- [ ] Refreshing the browser or reopening a file with an unsaved draft offers recovery options.
- [ ] `npm run build` and `npm run lint` succeed with 0 errors.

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
   `docs/implementation-playbook/reports/M1-T02-REPORT.md`  
   Use `docs/implementation-playbook/templates/IMPLEMENTATION_REPORT_TEMPLATE.md`.
2. Update `docs/implementation-playbook/progress/IMPLEMENTATION_STATUS.md`:
   - Set `M1-T02` status to `VERIFIED`.
   - Update `M1-T03` status from `BLOCKED` to `READY`.
   - Record completion date.

---

## 12. Stop Conditions

The coding agent MUST immediately stop execution, make no further edits, and report to the user if:
1. Prerequisite `M1-T01` is not verified.
2. IndexedDB is not supported or security permissions prevent IndexedDB initialization in the test environment without mocks.
3. Implementation attempts to send file drafts over network sockets or store them in backend SQLite.
