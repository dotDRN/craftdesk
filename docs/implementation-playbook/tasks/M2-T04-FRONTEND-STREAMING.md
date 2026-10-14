# Task Prompt: M2-T04 — Frontend Streaming Client & Abort Handling

---

## 1. Task Metadata

- **Task ID:** `M2-T04`
- **Title:** Frontend Streaming Client & Abort Handling
- **Milestone:** M2 — AI Gateway & Streaming
- **Priority:** P1 (Core MVP)
- **Status:** BLOCKED
- **Prerequisites:** `M2-T03` (Must be `VERIFIED` before starting)
- **Scope & Complexity:** Medium
- **Blocks Subsequent Tasks:** Yes (`M3-T01`)

---

## 2. Objective

Implement a resilient, typed SSE streaming client in `frontend/src/api/aiClient.ts` to consume the `/api/ai/rewrite` and `/api/ai/chat` backend endpoints. Deliver full lifecycle callbacks (`onStart`, `onToken`, `onDone`, `onError`), robust error parsing, and immediate client cancellation via standard `AbortController` signals to guarantee that closing review dialogs terminates upstream inference instantly.

---

## 3. Repository Inspection

Before writing or editing code, inspect these specific files:
- `backend/api/routes/ai.py`: Inspect the SSE event schema implemented in `M2-T03`.
- `frontend/src/api/`: Inspect existing API helpers, base URLs, or client configurations.
- `frontend/src/stores/`: Inspect where AI operations will be coordinated (e.g. `useAIStore` if present).
- `docs/implementation-playbook/progress/IMPLEMENTATION_STATUS.md`: Confirm `M2-T03` is `VERIFIED`.

---

## 4. Current-State Verification

Before making modifications, confirm the baseline:
- [ ] Confirm `M2-T03` is marked `VERIFIED` in `IMPLEMENTATION_STATUS.md`.
- [ ] Verify that no SSE client currently exists in `frontend/src/api/`.
- [ ] Verify that canceling generation currently has no client-side AbortController hook.
- [ ] **Do NOT assume:** Do not rely on EventSource API for `POST` requests. Use `fetch` with `ReadableStream` to allow sending JSON request bodies with SSE responses.

---

## 5. Implementation Procedure

Follow these steps in exact order:

1. **Define Streaming Interfaces (`frontend/src/api/aiClient.ts`):**
   ```typescript
   export interface StreamCallbacks {
     onStart?: () => void;
     onToken?: (token: string) => void;
     onDone?: (fullText: string) => void;
     onError?: (error: Error) => void;
     onAbort?: () => void;
   }

   export interface RewriteRequestPayload {
     selection: string;
     instruction?: string;
     context?: string;
     temperature?: number;
   }
   ```

2. **Implement Fetch Stream Reader:**
   - Create helper `readEventStream(response: Response, callbacks: StreamCallbacks): Promise<string>`:
     - Check `response.ok`; if not, parse error message and invoke `callbacks.onError`.
     - Obtain `reader = response.body.getReader()`.
     - Decode UTF-8 chunks, buffer incomplete lines, and split on `\n\n`.
     - Parse each line starting with `data: `:
       - If `type === 'token'`, call `callbacks.onToken(data.content)`.
       - If `type === 'start'`, call `callbacks.onStart()`.
       - If `type === 'done'`, call `callbacks.onDone(accumulatedText)`.
       - If `type === 'error'`, call `callbacks.onError(new Error(data.message))`.

3. **Implement Public AI API Methods:**
   - `streamRewrite(payload: RewriteRequestPayload, callbacks: StreamCallbacks, signal?: AbortSignal): Promise<void>`:
     - Perform `fetch('/api/ai/rewrite', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal })`.
     - Handle `AbortError`:
       ```typescript
       catch (err: any) {
         if (err.name === 'AbortError') {
           callbacks.onAbort?.();
           return;
         }
         callbacks.onError?.(err);
       }
       ```
   - Implement `streamChat(payload: ChatRequestPayload, callbacks: StreamCallbacks, signal?: AbortSignal): Promise<void>`.

4. **Add Unit Tests with Mock ReadableStream (`frontend/src/api/__tests__/aiClient.test.ts`):**
   - Test successful token stream accumulates string and triggers callbacks in order (`onStart` ➔ `onToken` ➔ `onDone`).
   - Test server error payload triggers `onError`.
   - Test aborting `AbortController` triggers `onAbort` and halts stream consumption.

5. **Verify Build and Tests:**
   - Run `npm run test` in `frontend/`.
   - Run `npm run build` and `npm run lint`.

---

## 6. Files to Modify

### Files to Create:
- `frontend/src/api/aiClient.ts`: SSE client implementation.
- `frontend/src/api/__tests__/aiClient.test.ts`: Client unit tests.

### Files to Modify:
- None.

### Files to Delete:
- None.

---

## 7. API and Data Contracts

### Event Protocol Handled by Client:
- `data: {"type": "start"}` ➔ `callbacks.onStart()`
- `data: {"type": "token", "content": "..."}` ➔ `callbacks.onToken(token)`
- `data: {"type": "done"}` ➔ `callbacks.onDone(fullText)`
- `data: {"type": "error", "message": "..."}` ➔ `callbacks.onError(Error)`

---

## 8. Testing Requirements

- **Stream Decoding Test:** Chunks split across packet boundaries are correctly reassembled before JSON parse.
- **Abort Handling Test:** Triggering `controller.abort()` terminates reading immediately.
- **Error Propagation Test:** HTTP 500 or error JSON triggers `onError` without hanging.

---

## 9. Acceptance Criteria

- [ ] `streamRewrite` consumes SSE stream and yields tokens sequentially.
- [ ] Aborting the request via `AbortSignal` ceases execution cleanly without uncaught promise rejections.
- [ ] Unit tests covering stream decoding and abort handling pass.
- [ ] `npm run build` and `npm run lint` succeed with 0 errors.

---

## 10. Verification Commands

Execute the following exact commands in `frontend/`:

```powershell
cd d:\CS Projects\writing-ai\frontend

# 1. Run AI client unit tests
npm run test

# 2. Run TypeScript build
npm run build

# 3. Run lint
npm run lint
```

---

## 11. Completion Report & Documentation

Upon successful execution:
1. Create completion report:
   `docs/implementation-playbook/reports/M2-T04-REPORT.md`  
   Use `docs/implementation-playbook/templates/IMPLEMENTATION_REPORT_TEMPLATE.md`.
2. Update `docs/implementation-playbook/progress/IMPLEMENTATION_STATUS.md`:
   - Set `M2-T04` status to `VERIFIED`.
   - Check if `M3-T01` prerequisites are satisfied.
   - Record completion date.

---

## 12. Stop Conditions

The coding agent MUST immediately stop execution, make no further edits, and report to the user if:
1. Prerequisite `M2-T03` is not verified.
2. The browser's native `fetch` / `ReadableStream` environment requires third-party polyfills that conflict with Vite.
3. Abort signals fail to propagate to the underlying network layer in testing.
