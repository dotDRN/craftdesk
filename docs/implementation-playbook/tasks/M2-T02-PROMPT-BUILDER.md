# Task Prompt: M2-T02 — Prompt Template Engine Hardening

---

## 1. Task Metadata

- **Task ID:** `M2-T02`
- **Title:** Prompt Template Engine Hardening
- **Milestone:** M2 — AI Gateway & Streaming
- **Priority:** P1 (Core MVP)
- **Status:** BLOCKED
- **Prerequisites:** `M0-T04` (Must be `VERIFIED` before starting)
- **Scope & Complexity:** Small
- **Blocks Subsequent Tasks:** Yes (`M2-T03`)

---

## 2. Objective

Resolve the confirmed path-resolution bug in `backend/ai/prompt_builder.py` where prompt template loading fails when Python is executed from any directory other than `backend/`. Anchor template path resolution deterministically to the package root, enforce strict validation for template placeholders (`{{variable}}`), and add context budgeting safeguards to prevent token overflow.

---

## 3. Repository Inspection

Before writing or editing code, inspect these specific files:
- `backend/ai/prompt_builder.py`: Line 6 sets `prompts_dir: str = "../prompts"`. Observe that this fails whenever the working directory is the repository root `d:\CS Projects\writing-ai`.
- `backend/prompts/`: Inspect available markdown prompt files (`rewrite.md`, `system.md`, etc.) and their declared variables.
- `backend/config/settings.py`: Inspect configuration keys added in `M0-T04`.
- `docs/implementation-playbook/progress/IMPLEMENTATION_STATUS.md`: Confirm `M0-T04` is `VERIFIED`.

---

## 4. Current-State Verification

Before making modifications, confirm the baseline bug:
- [ ] Confirm `M0-T04` is marked `VERIFIED` in `IMPLEMENTATION_STATUS.md`.
- [ ] Run from the repository root:
  ```powershell
  uv run --directory backend python -c "from ai.prompt_builder import PromptBuilder; pb = PromptBuilder(); print(pb.load_template('rewrite'))"
  ```
  Observe whether `FileNotFoundError` occurs due to the relative path `../prompts`.
- [ ] **Do NOT assume:** Do not hardcode absolute paths like `d:\CS Projects\...`. Path resolution must be portable across development and production environments.

---

## 5. Implementation Procedure

Follow these steps in exact order:

1. **Deterministic Path Resolution in `backend/ai/prompt_builder.py`:**
   - Use `pathlib.Path(__file__).resolve()` to anchor the default prompts directory:
     ```python
     from pathlib import Path
     from typing import Any, Dict, Optional

     DEFAULT_PROMPTS_DIR = Path(__file__).resolve().parent.parent / "prompts"
     ```
   - Update `PromptBuilder.__init__`:
     ```python
     def __init__(self, prompts_dir: Optional[Path] = None):
         self.prompts_dir = Path(prompts_dir) if prompts_dir else DEFAULT_PROMPTS_DIR
     ```

2. **Implement Placeholder Variable Validation:**
   - In `build_prompt(template_name: str, **kwargs) -> str`:
     - Load template text.
     - Extract all `{{variable_name}}` placeholders using regex:
       ```python
       required_vars = set(re.findall(r"\{\{([a-zA-Z0-9_]+)\}\}", template_content))
       ```
     - Check if all required variables are supplied in `kwargs`.
     - If any required variable is missing and does not have an optional default (like `context`), raise `ValueError(f"Missing required prompt variable(s): {missing_vars}")`.
     - Replace placeholders cleanly:
       ```python
       for key, value in kwargs.items():
           template_content = template_content.replace(f"{{{{{key}}}}}", str(value) if value is not None else "")
       ```

3. **Context Truncation / Budgeting:**
   - Add a safety helper `truncate_context(context_text: str, max_chars: int = 12000) -> str` to truncate oversized context files before prompt interpolation, appending `"[...context truncated for length...]"`.

4. **Verify Existing and New Templates:**
   - Inspect `backend/prompts/` to ensure `rewrite.md` contains valid placeholders: `{{instruction}}`, `{{selection}}`, `{{context}}`.
   - Ensure template files exist and parse without syntax errors.

5. **Write Unit Tests (`backend/tests/test_prompt_builder.py`):**
   - Test default path loading regardless of current working directory.
   - Test successful variable substitution.
   - Test missing variable raises `ValueError`.
   - Test context truncation behavior.
   - Run `uv run pytest tests/test_prompt_builder.py`.

---

## 6. Files to Modify

### Files to Create:
- `backend/tests/test_prompt_builder.py`: Unit tests for PromptBuilder.

### Files to Modify:
- `backend/ai/prompt_builder.py`: Anchor directory with `pathlib.Path`, add strict validation and context budgeting.

### Files to Delete:
- None.

---

## 7. API and Data Contracts

### PromptBuilder Public Methods:
- `load_template(template_name: str) -> str`: Reads markdown template from disk.
- `build_prompt(template_name: str, **variables) -> str`: Validates and interpolates variables into template.

---

## 8. Testing Requirements

- **Path Independence Test:** Run tests with CWD set to repo root and with CWD set to `backend/`. Both must locate templates successfully.
- **Substitution Test:** Assert all `{{var}}` placeholders are replaced with actual strings.
- **Missing Variable Test:** Assert passing insufficient arguments raises `ValueError` with descriptive message.
- **Budgeting Test:** Assert text exceeding `max_chars` is cleanly truncated.

---

## 9. Acceptance Criteria

- [ ] `PromptBuilder` loads templates successfully regardless of current working directory.
- [ ] Missing required prompt variables raise an explicit `ValueError`.
- [ ] All unit tests in `tests/test_prompt_builder.py` pass.
- [ ] `uv run ruff check .` passes with 0 errors.

---

## 10. Verification Commands

Execute the following exact commands from the repository root:

```powershell
# 1. Run prompt builder tests from repo root
cd d:\CS Projects\writing-ai\backend
uv run pytest tests/test_prompt_builder.py -v

# 2. Test importing and building prompt from CLI
uv run python -c "from ai.prompt_builder import PromptBuilder; pb = PromptBuilder(); print('Loaded:', len(pb.load_template('rewrite')), 'bytes')"

# 3. Verify Ruff
uv run ruff check .
```

---

## 11. Completion Report & Documentation

Upon successful execution:
1. Create completion report:
   `docs/implementation-playbook/reports/M2-T02-REPORT.md`  
   Use `docs/implementation-playbook/templates/IMPLEMENTATION_REPORT_TEMPLATE.md`.
2. Update `docs/implementation-playbook/progress/IMPLEMENTATION_STATUS.md`:
   - Set `M2-T02` status to `VERIFIED`.
   - Check if `M2-T03` prerequisites are satisfied.
   - Record completion date.

---

## 12. Stop Conditions

The coding agent MUST immediately stop execution, make no further edits, and report to the user if:
1. Prerequisite `M0-T04` is not verified.
2. Prompt templates in `backend/prompts/` are missing or corrupted.
3. Adding path resolution requires changing filesystem permissions or external symlinks.
