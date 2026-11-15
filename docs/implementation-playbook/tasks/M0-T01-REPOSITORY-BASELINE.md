# Task Prompt: M0-T01 — Repository Baseline & Environment Validation

---

## 1. Task Metadata

- **Task ID:** `M0-T01`
- **Title:** Repository Baseline & Environment Validation
- **Milestone:** M0 — Repository Stabilization
- **Priority:** P0 (Blocker)
- **Status:** READY
- **Prerequisites:** None (Entry point for all implementation work)
- **Scope & Complexity:** Small
- **Blocks Subsequent Tasks:** Yes (`M0-T02`, `M0-T03`)

---

## 2. Objective

Verify and stabilize the developer environment across Python and Node.js toolchains before any code modifications occur. Confirm that Python 3.14 (managed by `uv`), Node.js v24+, and npm v11+ are functional, that virtual environments and dependencies are synchronized, and that untracked temporary files are identified or cleaned without altering the working tree.

---

## 3. Repository Inspection

Before taking any action, inspect the following files:
- `backend/pyproject.toml`: Inspect declared dependencies (`fastapi`, `uvicorn`, `sqlalchemy`, `aiosqlite`, `httpx`, `pydantic`, `pytest`, `ruff`).
- `frontend/package.json`: Inspect declared dependencies (`react`, `lexical`, `@lexical/react`, `zustand`, `lucide-react`, `tailwindcss`, `vite`).
- `.gitignore`: Confirm ignores exist for `.venv/`, `node_modules/`, `dist/`, `__pycache__/`, `.pytest_cache/`, `.ruff_cache/`, and IndexedDB/browser temp data.
- `docs/implementation-playbook/progress/IMPLEMENTATION_STATUS.md`: Verify `M0-T01` is marked `READY`.

---

## 4. Current-State Verification

Before making modifications, confirm the baseline:
- [ ] Confirm `M0-T01` is the current active task in `IMPLEMENTATION_STATUS.md`.
- [ ] Run pre-flight check commands:
  - `uv --version` (expect `uv 0.5+` or compatible)
  - `node -v` (expect `v20.x` or `v24.x`)
  - `npm -v` (expect `v10.x` or `v11.x`)
- [ ] Inspect git working directory status with `git status --short`.
- [ ] **Do NOT assume:** Do not assume dependencies in `node_modules` or `.venv` are up-to-date without verifying package lockfiles.

---

## 5. Implementation Procedure

Follow these steps in exact order:

1. **Verify Python Environment:**
   - In `backend/`, verify the `uv` virtual environment:
     ```powershell
     cd backend
     uv sync
     uv run python --version
     ```
   - Ensure Python interpreter executes without errors.

2. **Verify Node.js Environment:**
   - In `frontend/`, verify the npm dependency tree:
     ```powershell
     cd ../frontend
     npm list --depth=0
     ```
   - Confirm that core packages (`react`, `lexical`, `zustand`) are present in `node_modules`. If missing or broken, run `npm install`.

3. **Verify Git Hygiene:**
   - Check `.gitignore` at the repository root. Ensure the following paths are properly ignored:
     - `.venv/`
     - `backend/.venv/`
     - `frontend/node_modules/`
     - `frontend/dist/`
     - `*.pyc`
     - `__pycache__/`
     - `.pytest_cache/`
     - `.ruff_cache/`
   - If any of these entries are missing from `.gitignore`, add them.

4. **Verify Frontend Clean Build Baseline:**
   - Run `npm run build` in `frontend/` to confirm Vite compiles cleanly without TypeScript errors.
   - Run `npm run lint` in `frontend/` to confirm zero ESLint violations.

---

## 6. Files to Modify

### Files to Create:
- None.

### Files to Modify:
- `.gitignore`: Add any missing environment or cache exclusion rules if observed during inspection.

### Files to Delete:
- None.

---

## 7. API and Data Contracts

Not applicable for this environment baseline task.

---

## 8. Testing Requirements

- **Environment Tests:** Command-line execution checks for `uv`, `python`, `node`, `npm`.
- **Build Checks:** Frontend TypeScript compilation via `npm run build`.
- **Negative Checks:** Confirm that unignored temporary artifacts (e.g. `.pytest_cache`) are not committed or tracked.

---

## 9. Acceptance Criteria

- [ ] `uv run python --version` executes cleanly in `backend/` and reports Python 3.12+ (specifically 3.14 in this repo).
- [ ] `npm run build` in `frontend/` completes with 0 errors and generates output in `dist/`.
- [ ] `npm run lint` in `frontend/` completes with 0 errors.
- [ ] Git working directory contains no unignored generated build folders or python cache directories.

---

## 10. Verification Commands

Execute the following exact commands to prove completion:

```powershell
# 1. Backend environment check
cd d:\CS Projects\writing-ai\backend
uv run python -c "import sys; print('Python OK:', sys.version)"

# 2. Frontend build & lint check
cd d:\CS Projects\writing-ai\frontend
npm run build
npm run lint

# 3. Git status check
cd d:\CS Projects\writing-ai
git status --short
```

---

## 11. Completion Report & Documentation

Upon successful execution:
1. Create the completion report:
   `docs/implementation-playbook/reports/M0-T01-REPORT.md`  
   Format using `docs/implementation-playbook/templates/IMPLEMENTATION_REPORT_TEMPLATE.md`.
2. Update `docs/implementation-playbook/progress/IMPLEMENTATION_STATUS.md`:
   - Set `M0-T01` status to `VERIFIED`.
   - Update `M0-T02` and `M0-T03` status from `BLOCKED` to `READY`.
   - Record completion date.

---

## 12. Stop Conditions

The coding agent MUST immediately stop execution, make no further edits, and report to the user if:
1. Python or Node toolchains cannot be invoked or report fatal binary incompatibility.
2. `npm run build` fails on existing code and requires modifying component business logic (which belongs to subsequent tasks).
3. Any command requests network credentials or external proxy configuration not present on the host.
