# Task Prompt: M6-T01 — MVP Release Acceptance & Verification

---

## 1. Task Metadata

- **Task ID:** `M6-T01`
- **Title:** MVP Release Acceptance & Verification
- **Milestone:** M6 — Reliability & MVP Verification
- **Priority:** P0 (Blocker)
- **Status:** BLOCKED
- **Prerequisites:** `M5-T02` (Must be `VERIFIED` before starting)
- **Scope & Complexity:** Medium
- **Blocks Subsequent Tasks:** None (Final MVP Milestone)

---

## 2. Objective

Conduct the final end-to-end system verification for the Local AI Writing Studio MVP. Validate offline local-first operation with Ollama, verify developer startup scripts, ensure clear browser capability warnings for non-Chromium browsers, execute the complete test suite across backend and frontend, and produce the final release sign-off report.

---

## 3. Repository Inspection

Before writing or editing code, inspect these specific files:
- `scripts/`: Inspect existing development scripts or create `dev.ps1` / `dev.sh`.
- `frontend/src/App.tsx`: Inspect root application layout and browser compatibility detection.
- `docs/implementation-playbook/progress/IMPLEMENTATION_STATUS.md`: Confirm all preceding tasks (`M0-T01` through `M5-T02`) are `VERIFIED`.

---

## 4. Current-State Verification

Before making modifications, confirm the baseline:
- [ ] Confirm all tasks `M0-T01` through `M5-T02` are marked `VERIFIED` in `IMPLEMENTATION_STATUS.md`.
- [ ] Verify that startup instructions require running two separate terminal commands without a unified launch script.
- [ ] Verify how the application behaves in browsers lacking the File System Access API (e.g. Firefox or Safari).
- [ ] **Do NOT assume:** Do not sign off on release without executing real automated test suites and checking lint status across both frontend and backend.

---

## 5. Implementation Procedure

Follow these steps in exact order:

1. **Create Unified Development Startup Scripts:**
   - Create `scripts/dev.ps1` for Windows PowerShell:
     ```powershell
     # scripts/dev.ps1 - Launch Local AI Writing Studio
     Write-Host "Starting Local AI Writing Studio Development Environment..." -ForegroundColor Cyan

     # Start Backend in background job
     $backendJob = Start-Job -ScriptBlock {
         Set-Location "$using:PSScriptRoot\..\backend"
         uv run uvicorn app.main:app --reload --port 8000
     }

     # Start Frontend in foreground
     Set-Location "$PSScriptRoot\..\frontend"
     npm run dev

     # Clean up backend job on exit
     Stop-Job $backendJob
     Remove-Job $backendJob
     ```
   - Create `scripts/dev.sh` for POSIX environments.

2. **Add Browser Capability Detection Banner (`frontend/src/components/BrowserNotice.tsx`):**
   - Check if `window.showDirectoryPicker` exists:
     ```typescript
     export function BrowserNotice() {
       if (typeof window !== 'undefined' && 'showDirectoryPicker' in window) {
         return null;
       }
       return (
         <div className="bg-amber-500/10 border-b border-amber-500/30 text-amber-900 dark:text-amber-200 px-4 py-2 text-sm text-center">
           ⚠️ <strong>Browser Compatibility Notice:</strong> Your current browser does not support the File System Access API. Please use a Chromium-based browser (Google Chrome, Microsoft Edge, Brave) to open and edit local folders directly.
         </div>
       );
     }
     ```
   - Render `<BrowserNotice />` at the top of `App.tsx`.

3. **Execute Full Automated Quality Gate:**
   - **Backend Gate:**
     ```powershell
     cd backend
     uv run pytest -v
     uv run ruff check .
     ```
     Assert: 100% passing tests, 0 lint errors.
   - **Frontend Gate:**
     ```powershell
     cd ../frontend
     npm run test
     npm run build
     npm run lint
     ```
     Assert: 100% passing tests, 0 build errors, 0 ESLint warnings/errors.

4. **Verify Core Workflow Smoke Test:**
   - Verify all 10 Product Principles are satisfied:
     1. Writing editor is primary; AI is assistive.
     2. Filesystem is sole authority for manuscript content.
     3. AI produces proposals, never silent automatic text modifications.
     4. Every AI edit requires explicit user acceptance.
     5. Autosave, recovery, and external conflict detection protect user files.
     6. Providers (Ollama, OpenAI) are interchangeable.
     7. Deterministic diffing, selection anchoring, and undo transactions.
     8. AI errors/timeouts never prevent normal typing and saving.
     9. Context manifest is inspectable; no hidden remote inference.
     10. No unneeded databases, vectors, or agentic frameworks.

5. **Generate Release Sign-off Report:**
   - Create `docs/implementation-playbook/reports/M6-T01-REPORT.md` documenting test results, verification evidence, and release readiness.
   - Update `IMPLEMENTATION_STATUS.md` to mark `M6-T01` as `VERIFIED`.

---

## 6. Files to Modify

### Files to Create:
- `scripts/dev.ps1`: Unified Windows startup script.
- `scripts/dev.sh`: Unified POSIX startup script.
- `frontend/src/components/BrowserNotice.tsx`: Browser capability banner.

### Files to Modify:
- `frontend/src/App.tsx`: Mount BrowserNotice.

### Files to Delete:
- None.

---

## 7. API and Data Contracts

### Complete System Verification Matrix:
- Backend: `GET /api/providers`, `POST /api/providers`, `POST /api/ai/rewrite`, `POST /api/ai/chat`.
- Frontend: File open, autosave, IndexedDB draft backup, conflict dialog, selection toolbar, proposal review diff, accept/reject undo, context manifest.

---

## 8. Testing Requirements

- **All Unit Tests:** 100% passing across backend and frontend.
- **Build Cleanliness:** Zero compilation errors in TypeScript.
- **Lint Cleanliness:** Zero warnings or errors in Ruff and ESLint.
- **Offline Operation:** Complete manuscript editing and rewrite flow operable locally with Ollama.

---

## 9. Acceptance Criteria

- [ ] Unified startup script launches backend and frontend successfully.
- [ ] Non-Chromium browsers display an informative capability notice without crashing.
- [ ] `uv run pytest` passes 100% green across all backend test files.
- [ ] `npm run test`, `npm run build`, and `npm run lint` pass with 0 errors.
- [ ] Full end-to-end release acceptance report is completed and archived in `docs/implementation-playbook/reports/`.

---

## 10. Verification Commands

Execute the final verification suite from repository root:

```powershell
# 1. Backend verification
cd d:\CS Projects\writing-ai\backend
uv run pytest -v
uv run ruff check .

# 2. Frontend verification
cd d:\CS Projects\writing-ai\frontend
npm run test
npm run build
npm run lint

# 3. Git status check
cd d:\CS Projects\writing-ai
git status --short
```

---

## 11. Completion Report & Documentation

Upon successful execution:
1. Create completion report:
   `docs/implementation-playbook/reports/M6-T01-REPORT.md`  
   Use `docs/implementation-playbook/templates/IMPLEMENTATION_REPORT_TEMPLATE.md`.
2. Update `docs/implementation-playbook/progress/IMPLEMENTATION_STATUS.md`:
   - Set `M6-T01` status to `VERIFIED`.
   - Update master overview table to 18 / 18 tasks verified.
   - Record completion date.

---

## 12. Stop Conditions

The coding agent MUST immediately stop execution, make no further edits, and report to the user if:
1. Any preceding task in `IMPLEMENTATION_STATUS.md` is not verified.
2. Any automated test fails or produces flaky non-deterministic results.
3. Offline operation with Ollama fails due to unhandled hardcoded external cloud requirements.
