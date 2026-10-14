# Task Prompt: M1-T03 — External Edit Detection & Conflict Resolution

---

## 1. Task Metadata

- **Task ID:** `M1-T03`
- **Title:** External Edit Detection & Conflict Resolution
- **Milestone:** M1 — Filesystem & Editor Integrity
- **Priority:** P1 (Core MVP)
- **Status:** BLOCKED
- **Prerequisites:** `M1-T02` (Must be `VERIFIED` before starting)
- **Scope & Complexity:** Medium
- **Blocks Subsequent Tasks:** Yes (`M3-T01`)

---

## 2. Objective

Prevent silent data destruction when files are modified externally on disk (by external editors like VS Code, Obsidian, or git operations) while open in the editor. Detect timestamp skew prior to committing disk writes, halt the write transaction, and present a non-destructive conflict resolution dialog providing clear user choices: Overwrite Disk, Reload from Disk, or Save as Conflict Copy.

---

## 3. Repository Inspection

Before writing or editing code, inspect these specific files:
- `frontend/src/core/filesystem/BrowserFileSystemAdapter.ts`: Inspect `readFile` and `writeFile` methods. Check whether `file.lastModified` is captured.
- `frontend/src/stores/useWorkspaceStore.ts`: Inspect `saveFile` method and error handling.
- `frontend/src/components/dialogs/`: Inspect existing dialog component patterns (e.g. shadcn dialogs).
- `docs/implementation-playbook/progress/IMPLEMENTATION_STATUS.md`: Confirm `M1-T02` is `VERIFIED`.

---

## 4. Current-State Verification

Before making modifications, confirm the baseline:
- [ ] Confirm `M1-T02` is marked `VERIFIED` in `IMPLEMENTATION_STATUS.md`.
- [ ] Verify that currently, `writeFile` unconditionally overwrites disk files without checking if the underlying file has changed externally since load.
- [ ] **Do NOT assume:** Do not implement automated 3-way line merging or git merge drivers. Long-form prose writers require explicit, unambiguous choices when conflicts arise.

---

## 5. Implementation Procedure

Follow these steps in exact order:

1. **Track `lastModified` in Filesystem Metadata:**
   - In `BrowserFileSystemAdapter.readFile(path)`:
     - Retrieve the `File` object from `FileSystemFileHandle.getFile()`.
     - Return or store `{ content: string, lastModified: number }`.
   - In `useWorkspaceStore`, attach `loadedLastModified: number` to the active file state.

2. **Implement Conflict Detection in Write Path:**
   - Define a custom error class:
     ```typescript
     export class FileConflictError extends Error {
       constructor(public path: string, public diskModified: number, public expectedModified: number) {
         super(`File conflict detected for: ${path}`);
         this.name = 'FileConflictError';
       }
     }
     ```
   - In `BrowserFileSystemAdapter.writeFile(path, content, expectedLastModified?: number)`:
     - If `expectedLastModified` is provided:
       - Get fresh `file = await handle.getFile()`.
       - If `file.lastModified > expectedLastModified`:
         - Throw `new FileConflictError(path, file.lastModified, expectedLastModified)`.
     - Otherwise, write content atomically and return the updated `lastModified` timestamp.

3. **Build Conflict Resolution Dialog (`frontend/src/components/dialogs/ConflictResolutionDialog.tsx`):**
   - When `FileConflictError` is caught in `saveFile()`, pause autosave and render the modal:
     - **Title:** "External File Modification Detected"
     - **Description:** "This file was modified on disk outside the editor. How would you like to proceed?"
     - **Action 1 (Recommended): "Save as Copy"** — Writes current editor content to `[filename].conflict-[timestamp].md`, keeping the disk file intact. Rebinds active file to the new copy.
     - **Action 2: "Reload Disk Version"** — Discards local editor changes and loads the updated content from disk.
     - **Action 3: "Overwrite Disk"** — Forces the disk write, updating the expected `lastModified` to the new timestamp.

4. **Verify Window Focus Checks (Optional Optimization):**
   - Add a `window.addEventListener('focus', ...)` check in `Workspace` component:
     - When user switches back into the window, quietly check if the active file's disk `lastModified` changed while the buffer was dirty.
     - If dirty and externally modified, flag conflict immediately before the user types further.

5. **Test Conflict Scenarios:**
   - Write unit tests in `frontend/src/core/filesystem/__tests__/ConflictDetection.test.ts`.
   - Verify `FileConflictError` is thrown when timestamps mismatch.
   - Run `npm run build` and `npm run lint`.

---

## 6. Files to Modify

### Files to Create:
- `frontend/src/core/filesystem/FileConflictError.ts`: Error definition.
- `frontend/src/components/dialogs/ConflictResolutionDialog.tsx`: Non-destructive modal.
- `frontend/src/core/filesystem/__tests__/ConflictDetection.test.ts`: Conflict detection tests.

### Files to Modify:
- `frontend/src/core/filesystem/BrowserFileSystemAdapter.ts`: Add `expectedLastModified` check to `writeFile`.
- `frontend/src/stores/useWorkspaceStore.ts`: Handle `FileConflictError` and trigger dialog.

### Files to Delete:
- None.

---

## 7. API and Data Contracts

### Write Call Signature:
```typescript
async writeFile(
  path: string,
  content: string,
  options?: { expectedLastModified?: number; force?: boolean }
): Promise<{ success: boolean; newLastModified: number }>;
```

---

## 8. Testing Requirements

- **Unit Tests:** Verify `writeFile` succeeds when timestamps match.
- **Conflict Tests:** Verify `writeFile` throws `FileConflictError` when `file.lastModified > expectedLastModified`.
- **Force Write Tests:** Verify `writeFile` succeeds when `options.force = true` even if timestamp is newer.
- **Negative Tests:** Ensure autosave loop does not enter an infinite error loop when a conflict is active.

---

## 9. Acceptance Criteria

- [ ] Modifying a file externally causes the next save attempt to raise a conflict without overwriting disk content.
- [ ] The user is presented with 3 clear options: "Save as Copy", "Reload Disk Version", "Overwrite Disk".
- [ ] Choosing "Save as Copy" preserves both the external file and the local unsaved work in a distinct file.
- [ ] `npm run build` and `npm run test` pass cleanly with 0 errors.

---

## 10. Verification Commands

Execute the following exact commands in `frontend/`:

```powershell
cd d:\CS Projects\writing-ai\frontend

# 1. Run conflict and filesystem unit tests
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
   `docs/implementation-playbook/reports/M1-T03-REPORT.md`  
   Use `docs/implementation-playbook/templates/IMPLEMENTATION_REPORT_TEMPLATE.md`.
2. Update `docs/implementation-playbook/progress/IMPLEMENTATION_STATUS.md`:
   - Set `M1-T03` status to `VERIFIED`.
   - Check if `M3-T01` prerequisites are satisfied.
   - Record completion date.

---

## 12. Stop Conditions

The coding agent MUST immediately stop execution, make no further edits, and report to the user if:
1. Prerequisite `M1-T02` is not verified.
2. File System Access API limitations on the current browser/OS prevent retrieving `lastModified` reliably.
3. Any solution silently overwrites external modifications without user consent.
