# Task Prompt: M0-T03 — Frontend Contract Alignment & Dead Store Removal

---

## 1. Task Metadata

- **Task ID:** `M0-T03`
- **Title:** Frontend Contract Alignment & Dead Store Removal
- **Milestone:** M0 — Repository Stabilization
- **Priority:** P0 (Blocker)
- **Status:** BLOCKED
- **Prerequisites:** `M0-T01` (Must be `VERIFIED` before starting)
- **Scope & Complexity:** Small
- **Blocks Subsequent Tasks:** Yes (`M1-T01`)

---

## 2. Objective

Rebind `frontend/src/components/StatusBar.tsx` to the active `useWorkspaceStore` and `useEditorStore`, restoring dynamic metrics (live word count, character count, active file name, and disk save status). Safely delete the obsolete `frontend/src/stores/useProjectStore.ts` file, ensuring no dangling references remain across the frontend codebase.

---

## 3. Repository Inspection

Before writing or editing code, inspect these specific files:
- `frontend/src/components/StatusBar.tsx`: Lines 1–15 import `useProjectStore`. Observe that it displays "No project active" and 0 words because `useProjectStore` is never updated by the filesystem workspace.
- `frontend/src/stores/useProjectStore.ts`: Verify that this store is a legacy artifact from the deleted backend project model.
- `frontend/src/stores/useWorkspaceStore.ts`: Inspect available properties: `activeFile`, `isSaving`, `isDirty`, `rootHandle`.
- `frontend/src/stores/useEditorStore.ts`: Inspect available editor metrics: `wordCount`, `characterCount`, or document text state.
- `docs/implementation-playbook/progress/IMPLEMENTATION_STATUS.md`: Confirm `M0-T01` is `VERIFIED`.

---

## 4. Current-State Verification

Before making modifications, confirm the baseline:
- [ ] Confirm `M0-T01` is marked `VERIFIED` in `IMPLEMENTATION_STATUS.md`.
- [ ] In `frontend/src/components/StatusBar.tsx`, note:
  ```typescript
  import { useProjectStore } from '@/stores/useProjectStore';
  ```
- [ ] Confirm `npm run build` succeeds currently, but the UI is decoupled from the actual opened file.
- [ ] **Do NOT assume:** Do not re-architect `useWorkspaceStore`. Only read the existing state exposed by `useWorkspaceStore` and `useEditorStore`.

---

## 5. Implementation Procedure

Follow these steps in exact order:

1. **Verify Workspace and Editor Store Exports:**
   - Check `frontend/src/stores/useWorkspaceStore.ts` to identify the correct selectors for:
     - Active file path / name (`activeFile?.path` or `activeFilePath`)
     - Dirty / modified status (`isDirty`)
     - Saving in progress (`isSaving`)
   - Check `frontend/src/stores/useEditorStore.ts` or Lexical editor plugins for word/character count selectors. If `useEditorStore` does not track word/char count, add basic selector functions or compute them from the active document content.

2. **Refactor `frontend/src/components/StatusBar.tsx`:**
   - Remove the import: `import { useProjectStore } from '@/stores/useProjectStore';`.
   - Import `useWorkspaceStore` from `@/stores/useWorkspaceStore`.
   - Import `useEditorStore` from `@/stores/useEditorStore` (if needed for metrics).
   - Update the status bar UI elements:
     - Left section: Display active file name (e.g. `Chapter 1.md`) or "No file open".
     - Middle section: Display live Word Count (`X words`) and Character Count (`Y characters`).
     - Right section: Display save status:
       - `Saving...` when `isSaving` is true.
       - `Unsaved changes` (dirty indicator) when `isDirty` is true.
       - `Saved` when neither is true and a file is open.

3. **Check for Other References to `useProjectStore`:**
   - Search the entire `frontend/src/` directory for any remaining imports of `useProjectStore`:
     ```powershell
     Get-ChildItem -Recurse frontend/src -Filter "*.ts*" | Select-String "useProjectStore"
     ```
   - Ensure `StatusBar.tsx` was the only consumer. If any other components import it, migrate them to `useWorkspaceStore`.

4. **Delete Obsolete Store:**
   - Delete `frontend/src/stores/useProjectStore.ts`.

5. **Verify Build and Types:**
   - Run `npm run build` in `frontend/` to ensure TypeScript compiles with 0 errors.
   - Run `npm run lint` in `frontend/` to ensure 0 lint errors.

---

## 6. Files to Modify

### Files to Create:
- None.

### Files to Modify:
- `frontend/src/components/StatusBar.tsx`: Rebind state selectors to `useWorkspaceStore` and `useEditorStore`.

### Files to Delete:
- `frontend/src/stores/useProjectStore.ts`: Obsolete legacy store.

---

## 7. API and Data Contracts

### Status Bar State Mapping:
- **Active Document:** `useWorkspaceStore.getState().activeFile?.name ?? "No file open"`
- **Save State:**
  - `isSaving === true` ➔ "Saving..."
  - `isDirty === true` ➔ "Unsaved changes"
  - Otherwise ➔ "Saved to disk"
- **Metrics:**
  - Word count: Calculated or retrieved from editor buffer.
  - Character count: Calculated or retrieved from editor buffer.

---

## 8. Testing Requirements

- **TypeScript Compilation:** `npm run build` must pass with 0 type errors.
- **Linter Check:** `npm run lint` must pass with 0 warnings/errors.
- **Visual / Manual Check:** Open a markdown file in the editor; verify status bar displays the filename, correct word count, and "Saved" status.

---

## 9. Acceptance Criteria

- [ ] `frontend/src/stores/useProjectStore.ts` is deleted.
- [ ] No files in `frontend/src/` reference `useProjectStore`.
- [ ] `StatusBar.tsx` displays the active workspace file name when a file is opened.
- [ ] `StatusBar.tsx` displays live word count and save/dirty status.
- [ ] `npm run build` passes with exit code 0.
- [ ] `npm run lint` passes with exit code 0.

---

## 10. Verification Commands

Execute the following exact commands in `frontend/`:

```powershell
cd d:\CS Projects\writing-ai\frontend

# 1. Verify no lingering references to useProjectStore
Get-ChildItem -Recurse src -Filter "*.ts*" | Select-String "useProjectStore"

# 2. Verify TypeScript build
npm run build

# 3. Verify ESLint
npm run lint
```

---

## 11. Completion Report & Documentation

Upon successful execution:
1. Create completion report:
   `docs/implementation-playbook/reports/M0-T03-REPORT.md`  
   Use `docs/implementation-playbook/templates/IMPLEMENTATION_REPORT_TEMPLATE.md`.
2. Update `docs/implementation-playbook/progress/IMPLEMENTATION_STATUS.md`:
   - Set `M0-T03` status to `VERIFIED`.
   - Update `M1-T01` status from `BLOCKED` to `READY` (once all M0 prerequisites are satisfied).
   - Record completion date.

---

## 12. Stop Conditions

The coding agent MUST immediately stop execution, make no further edits, and report to the user if:
1. Prerequisite `M0-T01` is not verified.
2. Deleting `useProjectStore.ts` reveals hidden dependencies in components that cannot be cleanly rebound to `useWorkspaceStore`.
3. `npm run build` fails and requires modifications to Lexical core editor nodes.
