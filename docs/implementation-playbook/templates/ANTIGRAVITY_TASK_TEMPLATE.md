# Task Template: [TASK-ID] — [Task Title]

---

## 1. Task Metadata

- **Task ID:** `M[x]-T[yy]`
- **Title:** [Clear, descriptive action title]
- **Milestone:** M[x] — [Milestone Name]
- **Priority:** P0 (Blocker) | P1 (Core MVP) | P2 (Enhancement)
- **Status:** READY | BLOCKED
- **Prerequisites:** `M[a]-T[bb]` (Must be `VERIFIED` before starting)
- **Scope & Complexity:** Small | Medium | Large
- **Blocks Subsequent Tasks:** Yes (`M[c]-T[dd]`) | No

---

## 2. Objective

[State the precise outcome and expected user-visible or architectural behavior in 2-4 sentences.]

---

## 3. Repository Inspection

Before writing or editing code, the coding agent MUST view and inspect these specific files:
- `path/to/existing/file1.py`: [Explain what to observe, e.g., class signatures, line numbers]
- `path/to/existing/file2.ts`: [Explain what to observe, e.g., store exports, component hooks]
- `docs/implementation-playbook/progress/IMPLEMENTATION_STATUS.md`: [Verify prerequisite status]

---

## 4. Current-State Verification

Before making modifications, confirm the baseline:
- [ ] Confirm prerequisite tasks are marked `VERIFIED` in `IMPLEMENTATION_STATUS.md`.
- [ ] Run pre-flight check command: `[e.g., uv run pytest or npm run build]`.
- [ ] Confirm specific bug or missing capability in source code at `[exact file:line]`.
- [ ] **Do NOT assume:** [State assumptions the agent must avoid making].

---

## 5. Implementation Procedure

Follow these numbered steps in exact execution order:

1. **[Step Name]:**  
   - [Specific instruction]
   - [Interface, parameter, or type detail]
2. **[Step Name]:**  
   - [Specific instruction]
   - [State transition or edge case handling]
3. **[Step Name]:**  
   - [Specific instruction]
   - [Integration with existing subsystem]

---

## 6. Files to Modify

### Files to Create:
- `relative/path/to/NewFile.ext`: [Purpose and responsibilities]

### Files to Modify:
- `relative/path/to/ExistingFile.ext`: [Exact changes: what to add, edit, or remove]

### Files to Delete:
- `relative/path/to/DeadFile.ext`: [Rationale for deletion]

---

## 7. API and Data Contracts (If Applicable)

### Request Schema:
```json
{
  "field": "type"
}
```

### Response / Streaming Event Schema:
```text
event: [start | token | done | error]
data: { ... }
```

### Error Codes:
- `ERR_CODE_1`: [Meaning and HTTP status]

---

## 8. Testing Requirements

- **Unit Tests:** [Target classes, functions, or adapters to test]
- **Negative Test Cases:** [Invalid input, missing fields, timeout, network failure]
- **Mocking Strategy:** [Mock HTTPX clients or external providers; do not make real network calls in automated tests]
- **Integration Checks:** [End-to-end component interaction]

---

## 9. Acceptance Criteria

- [ ] [Measurable condition 1, e.g., command passes with 0 errors]
- [ ] [Measurable condition 2, e.g., file deleted and no remaining references]
- [ ] [Measurable condition 3, e.g., UI component renders expected element]
- [ ] [Measurable condition 4, e.g., automated test coverage added]

---

## 10. Verification Commands

Execute the following exact commands to prove completion:

```powershell
# Backend verification:
cd backend; uv run pytest [optional test path]; uv run ruff check .

# Frontend verification:
cd frontend; npm run build; npm run lint
```

---

## 11. Completion Report & Documentation

Upon successful execution, create the file:
`docs/implementation-playbook/reports/[TASK-ID]-REPORT.md`

Use `docs/implementation-playbook/templates/IMPLEMENTATION_REPORT_TEMPLATE.md` to format the report.

Update the task's row in `docs/implementation-playbook/progress/IMPLEMENTATION_STATUS.md`:
- Change status from `READY` to `IMPLEMENTED` (or `VERIFIED` if all manual checks passed).
- Add completion date and summary notes.

---

## 12. Stop Conditions

The coding agent MUST immediately stop execution, make no further edits, and report to the user if:
1. Any prerequisite task is NOT marked `VERIFIED`.
2. An unresolved architectural conflict occurs that requires user decision.
3. A verification command fails and cannot be resolved within the task's defined scope.
4. Proposed changes would require modifying out-of-scope files or deleting tests to pass.
