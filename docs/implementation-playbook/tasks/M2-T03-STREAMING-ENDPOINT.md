# Task Prompt: M2-T03 — Backend Streaming Endpoints & Request Validation

---

## 1. Task Metadata

- **Task ID:** `M2-T03`
- **Title:** Backend Streaming Endpoints & Request Validation
- **Milestone:** M2 — AI Gateway & Streaming
- **Priority:** P1 (Core MVP)
- **Status:** BLOCKED
- **Prerequisites:** `M2-T01`, `M2-T02` (Both must be `VERIFIED` before starting)
- **Scope & Complexity:** Medium
- **Blocks Subsequent Tasks:** Yes (`M2-T04`)

---

## 2. Objective

Implement the backend Server-Sent Events (SSE) streaming API for AI rewrite and chat operations. Create `backend/api/routes/ai.py` exposing `POST /api/ai/rewrite` and `POST /api/ai/chat`, wire request payloads through `PromptBuilder` and the active provider in `AIService`, register the router in `backend/app/main.py`, and implement automated integration tests verifying SSE stream framing and error propagation.

---

## 3. Repository Inspection

Before writing or editing code, inspect these specific files:
- `backend/app/main.py`: Note existing router inclusions and CORS configuration.
- `backend/ai/service.py`: Inspect `AIService` and how it coordinates providers and prompts.
- `backend/ai/prompt_builder.py`: Inspect verified `build_prompt` method from `M2-T02`.
- `backend/ai/providers/base.py`: Inspect verified `generate_stream` signature from `M2-T01`.
- `docs/implementation-playbook/progress/IMPLEMENTATION_STATUS.md`: Confirm `M2-T01` and `M2-T02` are `VERIFIED`.

---

## 4. Current-State Verification

Before making modifications, confirm the baseline:
- [ ] Confirm `M2-T01` and `M2-T02` are marked `VERIFIED` in `IMPLEMENTATION_STATUS.md`.
- [ ] Inspect `backend/app/main.py`: Observe that NO `/api/ai` routes are currently registered.
- [ ] Test calling `http://localhost:8000/api/ai/rewrite`: Confirm it returns 404 Not Found.
- [ ] **Do NOT assume:** Do not implement persistent chat history tables in SQLite. Request context and messages are passed dynamically per request.

---

## 5. Implementation Procedure

Follow these steps in exact order:

1. **Define Pydantic Request Models (`backend/api/schemas/ai.py`):**
   ```python
   from pydantic import BaseModel, Field
   from typing import Optional, List

   class RewriteRequest(BaseModel):
       selection: str = Field(..., min_length=1, description="Selected text to rewrite")
       instruction: Optional[str] = Field("Improve phrasing, prose rhythm, and sensory details.", description="Instruction for rewrite")
       context: Optional[str] = Field(None, description="Optional surrounding text or attached files")
       temperature: Optional[float] = Field(0.7, ge=0.0, le=1.0)

   class ChatMessage(BaseModel):
       role: str = Field(..., pattern="^(system|user|assistant)$")
       content: str

   class ChatRequest(BaseModel):
       messages: List[ChatMessage]
       context: Optional[str] = None
       temperature: Optional[float] = Field(0.7, ge=0.0, le=1.0)
   ```

2. **Implement AI Route Handlers (`backend/api/routes/ai.py`):**
   - Create router `ai_router = APIRouter(prefix="/api/ai", tags=["ai"])`.
   - Implement `POST /rewrite`:
     - Resolve active provider from `ProviderRepository` / `AIService`. If none active, raise HTTP 400 ("No active AI provider configured").
     - Build prompt using `prompt_builder.build_prompt("rewrite", selection=req.selection, instruction=req.instruction, context=req.context or "")`.
     - Define an async generator producing SSE formatted text:
       ```python
       async def event_generator():
           yield f"data: {json.dumps({'type': 'start'})}\n\n"
           try:
               async for token in provider.generate_stream(prompt, options=AIRequestOptions(temperature=req.temperature)):
                   yield f"data: {json.dumps({'type': 'token', 'content': token})}\n\n"
               yield f"data: {json.dumps({'type': 'done'})}\n\n"
           except Exception as exc:
               yield f"data: {json.dumps({'type': 'error', 'message': str(exc)})}\n\n"

       return StreamingResponse(event_generator(), media_type="text/event-stream")
       ```
   - Implement `POST /chat` with matching SSE event formatting.

3. **Register Route in `backend/app/main.py`:**
   - Import and include `ai_router`:
     ```python
     from api.routes.ai import ai_router
     app.include_router(ai_router)
     ```

4. **Add Automated Integration Tests (`backend/tests/test_ai_routes.py`):**
   - Test `POST /api/ai/rewrite` returns 200 with media type `text/event-stream`.
   - Mock provider stream to yield tokens `["Hello", " ", "World"]`; assert received SSE events contain start, tokens, and done.
   - Test missing `selection` returns 422 Unprocessable Entity.
   - Test no active provider returns 400 Bad Request.

5. **Verify Backend Tests & Linting:**
   - Run `uv run pytest tests/test_ai_routes.py -v`.
   - Run `uv run ruff check .`.

---

## 6. Files to Modify

### Files to Create:
- `backend/api/schemas/ai.py`: Request schemas.
- `backend/api/routes/ai.py`: SSE streaming endpoints.
- `backend/tests/test_ai_routes.py`: Route integration tests.

### Files to Modify:
- `backend/app/main.py`: Include `ai_router`.

### Files to Delete:
- None.

---

## 7. API and Data Contracts

### Endpoint: `POST /api/ai/rewrite`
**Request Body:**
```json
{
  "selection": "The night was dark and stormy.",
  "instruction": "Make the atmosphere more eerie.",
  "context": "Chapter 1 context...",
  "temperature": 0.7
}
```

**Response Content-Type:** `text/event-stream`  
**SSE Event Stream:**
```text
data: {"type": "start"}

data: {"type": "token", "content": "Black "}

data: {"type": "token", "content": "clouds "}

data: {"type": "token", "content": "suffocated the moon."}

data: {"type": "done"}
```

---

## 8. Testing Requirements

- **Stream Framing Tests:** Assert chunks arrive formatted as `data: {...}\n\n`.
- **Validation Tests:** Missing required fields reject with HTTP 422 before establishing stream.
- **Provider Error Tests:** Provider exceptions emit `type: "error"` event without crashing FastAPI server.

---

## 9. Acceptance Criteria

- [ ] `POST /api/ai/rewrite` returns valid SSE events.
- [ ] `POST /api/ai/chat` returns valid SSE events.
- [ ] Integration tests verify the complete request-to-stream cycle with mock providers.
- [ ] `uv run pytest` passes 100% green.
- [ ] `uv run ruff check .` passes with 0 errors.

---

## 10. Verification Commands

Execute the following exact commands in `backend/`:

```powershell
cd d:\CS Projects\writing-ai\backend

# 1. Run AI routes integration tests
uv run pytest tests/test_ai_routes.py -v

# 2. Run full backend test suite
uv run pytest -v

# 3. Run Ruff check
uv run ruff check .
```

---

## 11. Completion Report & Documentation

Upon successful execution:
1. Create completion report:
   `docs/implementation-playbook/reports/M2-T03-REPORT.md`  
   Use `docs/implementation-playbook/templates/IMPLEMENTATION_REPORT_TEMPLATE.md`.
2. Update `docs/implementation-playbook/progress/IMPLEMENTATION_STATUS.md`:
   - Set `M2-T03` status to `VERIFIED`.
   - Update `M2-T04` status from `BLOCKED` to `READY`.
   - Record completion date.

---

## 12. Stop Conditions

The coding agent MUST immediately stop execution, make no further edits, and report to the user if:
1. Prerequisites `M2-T01` or `M2-T02` are not verified.
2. FastAPI does not support `StreamingResponse` without additional unapproved dependencies.
3. Integration tests fail and cannot be resolved without making live network requests.
