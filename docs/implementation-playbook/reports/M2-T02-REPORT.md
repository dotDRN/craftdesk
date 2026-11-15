# Implementation Report: M2-T02 — Prompt Template Engine Hardening

---

## 1. Execution Summary

- **Task ID:** `M2-T02`
- **Title:** Prompt Template Engine Hardening
- **Status:** `VERIFIED`
- **Execution Date:** 2026-10-16
- **Executing Agent:** Antigravity Pairing Assistant

---

## 2. Changes Implemented

- **Deterministic Path Resolution:** Replaced brittle relative path (`../prompts`) in `backend/ai/prompt_builder.py` with deterministic path resolution anchored to the package root (`Path(__file__).resolve().parent.parent / "prompts"`), with automatic fallback to repository root prompts (`Path(__file__).resolve().parent.parent.parent / "prompts"`). Template loading now works identically whether executed from `backend/`, repository root, or any other directory.
- **Strict Variable Validation:** Added validation in `PromptBuilder.build_prompt` ensuring all `{{placeholder}}` variables detected in templates are provided by caller, raising explicit `ValueError` when required variables are absent.
- **Optional Variable Handling:** Configured `context` as an optional template variable that defaults gracefully to an empty string (`""`) when not provided.
- **Context Budgeting & Truncation:** Implemented `truncate_context(context_text: str, max_chars: int = 12000) -> str` as both a module-level utility and a static method on `PromptBuilder`. When context exceeds `max_chars`, it is safely truncated with `\n[...context truncated for length...]` appended to prevent token overflows.
- **Template Placeholder Alignment:** Standardized `backend/prompts/rewrite.md` and `prompts/rewrite.md` to declare standard placeholders `{{instruction}}`, `{{selection}}`, and `{{context}}`. Added automatic aliasing between `selection` and `text` for backwards compatibility.
- **Backwards Compatibility:** Retained `PromptBuilder.build(template_name, variables_dict)` delegating to `build_prompt` to preserve full compatibility with `AIService` and existing test suites.
- **Comprehensive Unit Testing:** Created `backend/tests/test_prompt_builder.py` covering path independence across working directories, custom directories, missing variables, placeholder substitution, context truncation, and dict-based compatibility.

---

## 3. Files Modified, Created, or Removed

### Created:
- `backend/prompts/rewrite.md` — Hardened rewrite prompt template declaring `{{instruction}}`, `{{selection}}`, `{{context}}`.
- `backend/prompts/grammar.md` — Standardized grammar prompt template.
- `backend/prompts/improve_description.md` — Standardized description prompt template.
- `backend/tests/test_prompt_builder.py` — 12 unit tests verifying path resolution, placeholder validation, truncation, and error handling.

### Modified:
- `backend/ai/prompt_builder.py` — Deterministic directory anchoring, strict placeholder extraction and validation, context truncation, and `build_prompt` API.
- `prompts/rewrite.md` — Aligned placeholders with `{{instruction}}`, `{{selection}}`, and `{{context}}`.

### Deleted:
- None.

---

## 4. Architectural & Design Decisions

- **Package-Anchored Path with Graceful Fallback:** Used `Path(__file__).resolve().parent.parent / "prompts"` as `DEFAULT_PROMPTS_DIR` (`backend/prompts`). To avoid breaking any workflows expecting templates at repo root `prompts/`, added fallback checking so both package templates and root templates are located without depending on process CWD.
- **Regex Placeholder Parsing:** Used `re.compile(r"\{\{\s*([a-zA-Z0-9_]+)\s*\}\}")` to match variables with or without inner whitespace (e.g. `{{name}}` vs `{{ name }}`).
- **Alias Compatibility for `text` / `selection`:** In `build_prompt`, if a template requires `selection` and caller passed `text` (or vice-versa), automatically bridge the value to avoid unnecessary runtime failures.

---

## 5. Verification Commands & Actual Results

### Automated Verification

```powershell
# 1. Run prompt builder tests from backend
cd d:\CS Projects\writing-ai\backend
uv run pytest tests/test_prompt_builder.py -v

# Actual Output:
============================= test session starts =============================
platform win32 -- Python 3.14.0, pytest-9.1.1, pluggy-1.6.0 -- D:\CS Projects\writing-ai\backend\.venv\Scripts\python.exe
cachedir: .pytest_cache
rootdir: D:\CS Projects\writing-ai\backend
configfile: pyproject.toml
plugins: anyio-4.14.1, asyncio-1.4.0
asyncio: mode=Mode.STRICT, debug=False, asyncio_default_fixture_loop_scope=None, asyncio_default_test_loop_scope=function
collecting ... collected 12 items

tests/test_prompt_builder.py::test_default_prompts_dir_resolution PASSED [  8%]
tests/test_prompt_builder.py::test_path_independence_cwd PASSED          [ 16%]
tests/test_prompt_builder.py::test_custom_prompts_dir PASSED             [ 25%]
tests/test_prompt_builder.py::test_template_not_found PASSED             [ 33%]
tests/test_prompt_builder.py::test_build_prompt_successful_substitution PASSED [ 41%]
tests/test_prompt_builder.py::test_build_prompt_optional_context_omitted PASSED [ 50%]
tests/test_prompt_builder.py::test_build_prompt_missing_required_variable_raises PASSED [ 58%]
tests/test_prompt_builder.py::test_build_prompt_selection_text_alias PASSED [ 66%]
tests/test_prompt_builder.py::test_truncate_context_within_budget PASSED [ 75%]
tests/test_prompt_builder.py::test_truncate_context_exceeding_budget PASSED [ 83%]
tests/test_prompt_builder.py::test_build_prompt_auto_truncates_oversized_context PASSED [ 91%]
tests/test_prompt_builder.py::test_dict_build_compatibility PASSED       [100%]

============================= 12 passed in 0.05s ==============================
```

```powershell
# 2. Test importing and building prompt from CLI
uv run python -c "from ai.prompt_builder import PromptBuilder; pb = PromptBuilder(); print('Loaded:', len(pb.load_template('rewrite')), 'bytes')"

# Actual Output:
Loaded: 429 bytes
```

```powershell
# 3. Test running full backend test suite
uv run pytest -v

# Actual Output:
============================= test session starts =============================
platform win32 -- Python 3.14.0, pytest-9.1.1, pluggy-1.6.0 -- D:\CS Projects\writing-ai\backend\.venv\Scripts\python.exe
cachedir: .pytest_cache
rootdir: D:\CS Projects\writing-ai\backend
configfile: pyproject.toml
plugins: anyio-4.14.1, asyncio-1.4.0
asyncio: mode=Mode.STRICT, debug=False, asyncio_default_fixture_loop_scope=None, asyncio_default_test_loop_scope=function
collecting ... collected 33 items

tests/test_ai_layer.py::test_prompt_builder PASSED                       [  3%]
tests/test_ai_layer.py::test_ollama_provider_generate PASSED             [  6%]
tests/test_ai_layer.py::test_openai_provider_generate PASSED             [  9%]
tests/test_ai_layer.py::test_ai_service_factory PASSED                   [ 12%]
tests/test_ai_resilience.py::test_ai_request_options_defaults PASSED     [ 15%]
tests/test_ai_resilience.py::test_ai_request_options_custom PASSED       [ 18%]
tests/test_ai_resilience.py::test_ai_provider_error_hierarchy PASSED     [ 21%]
tests/test_ai_resilience.py::test_ollama_options_serialization PASSED    [ 24%]
tests/test_ai_resilience.py::test_openai_options_serialization PASSED    [ 27%]
tests/test_ai_resilience.py::test_ollama_timeout_raises_ai_provider_timeout_error PASSED [ 30%]
tests/test_ai_resilience.py::test_ollama_connect_error_raises_ai_provider_connection_error PASSED [ 33%]
tests/test_ai_resilience.py::test_openai_timeout_raises_ai_provider_timeout_error PASSED [ 36%]
tests/test_ai_resilience.py::test_ollama_streaming_cancellation_closes_response PASSED [ 39%]
tests/test_ai_resilience.py::test_openai_streaming_cancellation_closes_response PASSED [ 42%]
tests/test_prompt_builder.py::test_default_prompts_dir_resolution PASSED [ 45%]
tests/test_prompt_builder.py::test_path_independence_cwd PASSED          [ 48%]
tests/test_prompt_builder.py::test_custom_prompts_dir PASSED             [ 51%]
tests/test_prompt_builder.py::test_template_not_found PASSED             [ 54%]
tests/test_prompt_builder.py::test_build_prompt_successful_substitution PASSED [ 57%]
tests/test_prompt_builder.py::test_build_prompt_optional_context_omitted PASSED [ 60%]
tests/test_prompt_builder.py::test_build_prompt_missing_required_variable_raises PASSED [ 63%]
tests/test_prompt_builder.py::test_build_prompt_selection_text_alias PASSED [ 66%]
tests/test_prompt_builder.py::test_truncate_context_within_budget PASSED [ 69%]
tests/test_prompt_builder.py::test_truncate_context_exceeding_budget PASSED [ 72%]
tests/test_prompt_builder.py::test_build_prompt_auto_truncates_oversized_context PASSED [ 75%]
tests/test_prompt_builder.py::test_dict_build_compatibility PASSED       [ 78%]
tests/test_providers.py::test_health_check PASSED                        [ 81%]
tests/test_providers.py::test_get_providers_empty_on_clean_db PASSED     [ 84%]
tests/test_providers.py::test_provider_crud_and_activation PASSED        [ 87%]
tests/test_providers.py::test_provider_validation_failure PASSED         [ 90%]
tests/test_providers.py::test_provider_not_found PASSED                  [ 93%]
tests/test_settings.py::test_settings_default_values PASSED              [ 96%]
tests/test_settings.py::test_settings_environment_override PASSED        [100%]

============================= 33 passed in 1.06s ==============================
```

### Linting & Static Analysis

```powershell
# Verify Ruff
uv run ruff check .

# Actual Output:
All checks passed!
```

---

## 6. Manual Verification & User Testing Notes

- [x] Verified CLI loading when current working directory is repository root: `uv run --directory backend python -c "from ai.prompt_builder import PromptBuilder; ..."` loads without `FileNotFoundError`.
- [x] Verified missing variable validation raises `ValueError` with informative missing variable names.
- [x] Verified oversized context string (`>12,000` chars) correctly triggers `[...context truncated for length...]`.

---

## 7. Known Limitations & Technical Debt Observed

- None. Template path resolution is deterministic, strict validation is in place, and context budgeting safeguards prevent excessive token accumulation.

---

## 8. Status Tracker Update & Next Recommended Task

- **Updated `IMPLEMENTATION_STATUS.md`:** Yes (Status set to: `VERIFIED`)
- **Next Recommended Task:** `M2-T03` (Backend Streaming Endpoints & Request Validation). Note: `M2-T03` prerequisites (`M2-T01` and `M2-T02`) are now both `VERIFIED`, unblocking `M2-T03` to `READY`.
