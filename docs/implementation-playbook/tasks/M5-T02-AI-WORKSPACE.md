# Task Prompt: M5-T02 — AI Workspace (Chat Panel)

---

## 1. Task Metadata

- **Task ID:** `M5-T02`
- **Title:** AI Workspace (Chat Panel)
- **Milestone:** M5 — Context System & AI Workspace
- **Priority:** P2 (Enhancement)
- **Status:** BLOCKED
- **Prerequisites:** `M5-T01`, `M4-T01` (Both must be `VERIFIED` before starting)
- **Scope & Complexity:** Medium
- **Blocks Subsequent Tasks:** Yes (`M6-T01`)

---

## 2. Objective

Build the conversational AI Workspace chat panel in the right sidebar. Enable writers to brainstorm plot developments, discuss character arcs, and workshop dialogue with real-time SSE streaming. Support multi-turn conversation history, visible context attachment chips, Markdown message rendering, and an "Insert as Proposal" action that routes assistant responses into the deterministic Milestone M3 review and diff pipeline.

---

## 3. Repository Inspection

Before writing or editing code, inspect these specific files:
- `frontend/src/api/aiClient.ts`: Inspect `streamChat` implementation from `M2-T04`.
- `frontend/src/stores/useContextStore.ts`: Inspect compiled context retrieval from `M5-T01`.
- `frontend/src/stores/useProposalStore.ts`: Inspect proposal review triggering from `M3-T01`.
- `frontend/src/components/AIWorkspace.tsx` (if present): Check existing UI placeholders.
- `docs/implementation-playbook/progress/IMPLEMENTATION_STATUS.md`: Confirm `M5-T01` and `M4-T01` are `VERIFIED`.

---

## 4. Current-State Verification

Before making modifications, confirm the baseline:
- [ ] Confirm `M5-T01` and `M4-T01` are marked `VERIFIED` in `IMPLEMENTATION_STATUS.md`.
- [ ] Confirm that no conversational chat interface is currently wired to the streaming backend.
- [ ] Confirm that AI generation outside the editor lacks an easy bridge back to the manuscript.
- [ ] **Do NOT assume:** Do not persist chat history to disk or backend SQLite without user consent. Session chat history is maintained in-memory for the active workspace session.

---

## 5. Implementation Procedure

Follow these steps in exact order:

1. **Create Chat State Store (`frontend/src/stores/useChatStore.ts`):**
   ```typescript
   export interface ChatMessage {
     id: string;
     role: 'user' | 'assistant' | 'system';
     content: string;
     timestamp: number;
   }
   ```
   - Store properties: `messages: ChatMessage[]`, `isStreaming: boolean`, `activeResponse: string`.
   - Actions: `addMessage`, `appendStreamToken`, `finishStream`, `clearMessages`, `abortStream`.

2. **Build Message Component (`frontend/src/components/chat/ChatMessageItem.tsx`):**
   - Render Markdown formatted text with code/dialogue styling.
   - User messages: right-aligned, distinct background color.
   - Assistant messages: left-aligned with model avatar.
   - Action buttons on assistant messages:
     - **"Copy"**: Copies text to clipboard.
     - **"Insert as Proposal"**:
       - Captures current editor selection or cursor position.
       - Dispatches proposal to `useProposalStore.setSnapshot(...)` with `proposedText = message.content`.
       - Opens `ProposalPanel` so the writer can review the diff before inserting into their manuscript!

3. **Build Chat Container (`frontend/src/components/chat/ChatContainer.tsx`):**
   - Header: Model name badge, Clear Chat button, and Context Indicator (e.g. `[2 files attached]`).
   - Scrollable message viewport with auto-scroll to bottom on new streaming tokens.
   - Input Box:
     - Multi-line textarea (auto-growing up to 150px).
     - Keyboard shortcut: `Enter` to send (with `Shift+Enter` for newline).
     - Send button (or "Stop" button while streaming).
   - Wire to `aiClient.streamChat`:
     - Pass previous conversation messages.
     - Inject `compiledContext` from `useContextStore.getCompiledContext()` as system context.

4. **Integrate into Application Sidebar / Dock:**
   - Mount `<ChatContainer />` into the right sidebar panel in `frontend/src/App.tsx`.
   - Provide toggle button in the main window toolbar to show/hide the AI Workspace.

5. **Automated Unit & Component Tests:**
   - Write tests in `frontend/src/components/chat/__tests__/ChatContainer.test.ts`.
   - Verify sending message triggers `streamChat` with context and messages.
   - Verify clicking "Insert as Proposal" mounts proposal into `useProposalStore`.
   - Run `npm run test` and `npm run build`.

---

## 6. Files to Modify

### Files to Create:
- `frontend/src/stores/useChatStore.ts`: Chat session store.
- `frontend/src/components/chat/ChatMessageItem.tsx`: Message bubble and action buttons.
- `frontend/src/components/chat/ChatContainer.tsx`: Chat container and input form.
- `frontend/src/components/chat/__tests__/ChatContainer.test.ts`: Chat component tests.

### Files to Modify:
- `frontend/src/App.tsx`: Dock AI Workspace in right sidebar.
- `frontend/src/components/Toolbar.tsx`: Add toggle button for AI Workspace panel.

### Files to Delete:
- None.

---

## 7. API and Data Contracts

### Request Payload (`POST /api/ai/chat`):
```json
{
  "messages": [
    { "role": "user", "content": "What are 3 ways Evelyn could react to discovering the letter?" }
  ],
  "context": "=== FILE: Characters.md ===\nEvelyn: Guarded, secretive...",
  "temperature": 0.7
}
```

---

## 8. Testing Requirements

- **Stream Accumulation Test:** Tokens append to the active message bubble without re-rendering the full chat history.
- **Context Inclusion Test:** Pinned context files are passed in the request payload.
- **Bridge to Proposal Test:** Clicking "Insert as Proposal" opens `ProposalPanel` without altering editor text directly.

---

## 9. Acceptance Criteria

- [ ] Chat panel streams assistant responses with markdown rendering and auto-scrolling.
- [ ] Users can halt generation at any time with the "Stop" button.
- [ ] Pinned context files are attached to chat requests.
- [ ] Clicking "Insert as Proposal" opens the proposal review panel for safe verification.
- [ ] `npm run test` and `npm run build` pass with 0 errors.

---

## 10. Verification Commands

Execute the following exact commands in `frontend/`:

```powershell
cd d:\CS Projects\writing-ai\frontend

# 1. Run chat component unit tests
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
   `docs/implementation-playbook/reports/M5-T02-REPORT.md`  
   Use `docs/implementation-playbook/templates/IMPLEMENTATION_REPORT_TEMPLATE.md`.
2. Update `docs/implementation-playbook/progress/IMPLEMENTATION_STATUS.md`:
   - Set `M5-T02` status to `VERIFIED`.
   - Update `M6-T01` status from `BLOCKED` to `READY`.
   - Record completion date.

---

## 12. Stop Conditions

The coding agent MUST immediately stop execution, make no further edits, and report to the user if:
1. Prerequisites `M5-T01` or `M4-T01` are not verified.
2. Chat messages auto-apply to the editor without going through the proposal review workflow.
3. Chat stream leaks memory or causes performance stuttering during long multi-turn conversations (> 50 messages).
