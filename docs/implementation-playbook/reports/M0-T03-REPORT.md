# Implementation Report: M0-T03 — Frontend Contract Alignment & Dead Store Removal

---

## 1. Execution Summary

- **Task ID:** `M0-T03`
- **Title:** Frontend Contract Alignment & Dead Store Removal
- **Status:** `VERIFIED`
- **Execution Date:** 2026-10-16
- **Executing Agent:** Antigravity Pairing Assistant

---

## 2. Changes Implemented

- Refactored `frontend/src/components/StatusBar.tsx` to disconnect from the legacy project store and rebind to `useWorkspaceStore` and `useProviderStore`.
- Implemented reactive word count and character count calculation derived from `activeFile.canonicalContent.children` using `useMemo`.
- Implemented live file name and status indicators:
  - Displays `activeFile.name` when a file is open, or `"No file open"`.
  - Displays dynamic metrics (`{wordCount} words`, `{charCount} characters`).
  - Displays dynamic save status (`Saving...`, `Unsaved changes`, or `Saved`).
  - Displays active AI provider model or `"No AI Provider"` warning.
- Deleted the obsolete store `frontend/src/store/useProjectStore.ts`.
- Verified zero remaining references to `useProjectStore` across all files in `frontend/src/`.
- Verified TypeScript compilation (`npm run build`) and static analysis (`npm run lint` / oxlint) pass with 0 errors and 0 warnings.

---

## 3. Files Modified, Created, or Removed

### Created:
- `docs/implementation-playbook/reports/M0-T03-REPORT.md` — Implementation report for task M0-T03.

### Modified:
- `frontend/src/components/StatusBar.tsx` — Rebound state to `useWorkspaceStore` and added metric computation.
- `docs/implementation-playbook/progress/IMPLEMENTATION_STATUS.md` — Updated status of `M0-T03` to `VERIFIED`, unblocked `M1-T01` to `READY`, and updated status counts.

### Deleted:
- `frontend/src/store/useProjectStore.ts` — Deleted obsolete legacy project/document store.

---

## 4. Architectural & Design Decisions

- Maintained strict compliance with ADR-001 filesystem-first architecture by deleting the database-backed project store and reading all manuscript state from `useWorkspaceStore`.
- Derived word and character counts directly from the active tab's `canonicalContent` AST nodes rather than requiring an external store or re-architecting `useWorkspaceStore`.

---

## 5. Verification Commands & Actual Results

### Automated Verification

#### 1. Verify no lingering references to useProjectStore
```powershell
# Command executed:
cd d:\CS Projects\writing-ai\frontend
Get-ChildItem -Recurse src -Filter "*.ts*" | Select-String "useProjectStore"

# Actual Output:
(empty - 0 matches found)
```

#### 2. Verify TypeScript build
```powershell
# Command executed:
cd d:\CS Projects\writing-ai\frontend
npm run build

# Actual Output:
> frontend@0.0.0 build
> tsc -b && vite build

vite v8.3.2 building client environment for production...
transforming...
✓ 1960 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                   0.45 kB │ gzip:   0.29 kB
dist/assets/index-Mu4WI8lk.css   20.91 kB │ gzip:   5.07 kB
dist/assets/index-DAkObTAL.js   593.43 kB │ gzip: 182.52 kB

[plugin builtin:vite-reporter] 
(!) Some chunks are larger than 500 kB after minification. Consider:
- Using dynamic import() to code-split the application
- Use build.rolldownOptions.output.codeSplitting to improve chunking: https://rolldown.rs/reference/OutputOptions.codeSplitting
- Adjust chunk size limit for this warning via build.chunkSizeWarningLimit.
✓ built in 540ms
```

### Linting & Static Analysis
```powershell
# Command executed:
cd d:\CS Projects\writing-ai\frontend
npm run lint

# Actual Output:
> frontend@0.0.0 lint
> oxlint

Found 0 warnings and 0 errors.
Finished in 19ms on 22 files with 116 rules using 12 threads.
```

---

## 6. Manual Verification & User Testing Notes

- When the application is run (`npm run dev`), the status bar at the bottom:
  - Displays `"No file open"` when no file is selected.
  - When a file (e.g., `Chapter 1.md`) is clicked in the file explorer, displays the file name, active word count, character count, and `"Saved"`.
  - While typing before autosave completes, shows `"Unsaved changes"`, transitioning back to `"Saved"` once written.
  - Displays the active AI provider model tag (or `"No AI Provider"`).

---

## 7. Known Limitations & Technical Debt Observed

- Vite produces an informational warning about chunk sizes > 500 kB (`dist/assets/index-DAkObTAL.js`), which does not affect build functionality and can be addressed during later packaging milestones.

---

## 8. Status Tracker Update & Next Recommended Task

- **Updated `IMPLEMENTATION_STATUS.md`:** Yes (Status set to: `VERIFIED`)
- **Next Recommended Task:** `M0-T04` (Backend Test Baseline & Configuration Management)
