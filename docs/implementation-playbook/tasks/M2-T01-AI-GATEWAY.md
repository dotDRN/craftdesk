# Task Prompt: M2-T01 — AI Provider Protocol Hardening & Resilience

---

## 1. Task Metadata

- **Task ID:** `M2-T01`
- **Title:** AI Provider Protocol Hardening & Resilience
- **Milestone:** M2 — AI Gateway & Streaming
- **Priority:** P1 (Core MVP)
- **Status:** BLOCKED
- **Prerequisites:** `M0-T04` (Must be `VERIFIED` before starting)
- **Scope & Complexity:** Medium
- **Blocks Subsequent Tasks:** Yes (`M2-T03`)

---

## 2. Objective

Harden the AI provider interface and implementations (`BaseAIProvider`, `OllamaProvider`, `OpenAICompatibleProvider`). Introduce typed request options (temperature, top_p, max_tokens, stop sequences), granular HTTPX timeouts (connection, first-token, idle chunk), and reliable generator cancellation so that client-side aborts immediately terminate upstream inference requests on Ollama or remote endpoints.

---

## 3. Repository Inspection

Before writing or editing code, inspect these specific files:
- `backend/ai/providers/base.py`: Inspect `BaseAIProvider` abstract class and `generate_stream` signature.
- `backend/ai/providers/ollama_provider.py`: Inspect streaming implementation and HTTPX request parameters.
- `backend/ai/providers/openai_provider.py`: Inspect streaming implementation and HTTPX request parameters.
- `backend/tests/test_ai_layer.py`: Inspect existing mock provider tests.
- `docs/implementation-playbook/progress/IMPLEMENTATION_STATUS.md`: Confirm `M0-T04` is `VERIFIED`.

---

## 4. Current-State Verification

Before making modifications, confirm the baseline:
- [ ] Confirm `M0-T04` is marked `VERIFIED` in `IMPLEMENTATION_STATUS.md`.
- [ ] In `backend/ai/providers/base.py`, observe whether generation options (temperature, max_tokens) are passed through typed parameters or unvalidated kwargs.
- [ ] Verify that aborting an iteration over `generate_stream` does not explicitly close the underlying `httpx.Response` stream in a `finally` block.
- [ ] **Do NOT assume:** Do not install heavy orchestration frameworks (LangChain, LlamaIndex). The provider layer must remain a lightweight, deterministic async wrapper.

---

## 5. Implementation Procedure

Follow these steps in exact order:

1. **Define Typed Options (`backend/ai/providers/options.py`):**
   - Create typed dataclass or Pydantic model `AIRequestOptions`:
     ```python
     from dataclasses import dataclass
     from typing import Optional

     @dataclass
     class AIRequestOptions:
         temperature: float = 0.7
         top_p: float = 0.9
         max_tokens: Optional[int] = None
         stop_sequences: list[str] = None
     ```

2. **Update `BaseAIProvider` (`backend/ai/providers/base.py`):**
   - Update `generate_stream` signature:
     ```python
     async def generate_stream(
         self,
         prompt: str,
         system_prompt: Optional[str] = None,
         options: Optional[AIRequestOptions] = None,
     ) -> AsyncGenerator[str, None]: ...
     ```

3. **Harden `OllamaProvider` (`backend/ai/providers/ollama_provider.py`):**
   - Configure timeouts:
     ```python
     timeout = httpx.Timeout(connect=10.0, read=30.0, write=10.0, pool=10.0)
     ```
   - Enforce resource cleanup in `generate_stream`:
     ```python
     async with self.client.stream("POST", f"{self.base_url}/api/generate", json=payload, timeout=timeout) as response:
         response.raise_for_status()
         try:
             async for line in response.aiter_lines():
                 if not line:
                     continue
                 data = json.loads(line)
                 yield data.get("response", "")
                 if data.get("done", False):
                     break
         finally:
             await response.aclose()
     ```
   - Map `options.temperature` into Ollama request `options: {"temperature": ...}`.

4. **Harden `OpenAICompatibleProvider` (`backend/ai/providers/openai_provider.py`):**
   - Apply matching timeout and `finally: await response.aclose()` safeguards.
   - Parse SSE data chunks (`data: {"choices": [{"delta": {"content": "..."}}]}`).

5. **Implement Comprehensive Mock Tests (`backend/tests/test_ai_resilience.py`):**
   - Test timeout exceptions are caught and raised as custom `AIProviderTimeoutError`.
   - Test generator termination prematurely closes HTTPX mock stream.
   - Run `uv run pytest` and `uv run ruff check .`.

---

## 6. Files to Modify

### Files to Create:
- `backend/ai/providers/options.py`: Request options model.
- `backend/ai/providers/exceptions.py`: Custom provider exceptions (`AIProviderError`, `AIProviderTimeoutError`, `AIProviderConnectionError`).
- `backend/tests/test_ai_resilience.py`: Resilience and timeout tests.

### Files to Modify:
- `backend/ai/providers/base.py`: Add typed options to protocol.
- `backend/ai/providers/ollama_provider.py`: Add timeouts, options mapping, and `aclose()` cleanup.
- `backend/ai/providers/openai_provider.py`: Add timeouts, options mapping, and `aclose()` cleanup.

### Files to Delete:
- None.

---

## 7. API and Data Contracts

### AI Provider Options:
```python
class AIRequestOptions:
    temperature: float = 0.7       # Controls randomness (0.0 - 1.0)
    top_p: float = 0.9             # Nucleus sampling
    max_tokens: Optional[int]      # Maximum completion tokens
    stop_sequences: list[str] = [] # Custom stop strings
```

### Custom Exception Hierarchy:
- `AIProviderError` (Base)
  - `AIProviderConnectionError` (Cannot connect to Ollama / remote host)
  - `AIProviderTimeoutError` (First-token or idle chunk timeout exceeded)

---

## 8. Testing Requirements

- **Unit Tests:** Verify options serializing to Ollama and OpenAI request JSON bodies.
- **Timeout Tests:** Use mock HTTPX transport simulating a stalled connection to verify `AIProviderTimeoutError` is raised.
- **Cancellation Tests:** Break out of an async generator loop after 2 tokens; assert response stream is closed.

---

## 9. Acceptance Criteria

- [ ] All AI providers accept typed `AIRequestOptions`.
- [ ] Connect and idle chunk timeouts are explicitly enforced.
- [ ] Aborting a stream frees the upstream network socket and client resources.
- [ ] `uv run pytest` passes 100% green with new resilience tests included.
- [ ] `uv run ruff check .` reports 0 errors.

---

## 10. Verification Commands

Execute the following exact commands in `backend/`:

```powershell
cd d:\CS Projects\writing-ai\backend

# 1. Run AI provider and resilience tests
uv run pytest tests/test_ai_layer.py tests/test_ai_resilience.py -v

# 2. Run Ruff linting
uv run ruff check .
```

---

## 11. Completion Report & Documentation

Upon successful execution:
1. Create completion report:
   `docs/implementation-playbook/reports/M2-T01-REPORT.md`  
   Use `docs/implementation-playbook/templates/IMPLEMENTATION_REPORT_TEMPLATE.md`.
2. Update `docs/implementation-playbook/progress/IMPLEMENTATION_STATUS.md`:
   - Set `M2-T01` status to `VERIFIED`.
   - Check if `M2-T03` prerequisites are satisfied.
   - Record completion date.

---

## 12. Stop Conditions

The coding agent MUST immediately stop execution, make no further edits, and report to the user if:
1. Prerequisite `M0-T04` is not verified.
2. Changes break existing passing tests in `tests/test_ai_layer.py`.
3. Tests make un-mocked external network calls to the internet or require live Ollama daemon to run.
