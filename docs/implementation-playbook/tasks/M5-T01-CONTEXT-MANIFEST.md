# Task Prompt: M5-T01 — Context Manifest & Explicit File Attachment

---

## 1. Task Metadata

- **Task ID:** `M5-T01`
- **Title:** Context Manifest & Explicit File Attachment
- **Milestone:** M5 — Context System & AI Workspace
- **Priority:** P2 (Enhancement)
- **Status:** BLOCKED
- **Prerequisites:** `M3-T03` (Must be `VERIFIED` before starting)
- **Scope & Complexity:** Medium
- **Blocks Subsequent Tasks:** Yes (`M5-T02`)

---

## 2. Objective

Implement explicit, user-controlled context assembly. Enable writers to attach workspace files (such as character bibles, worldbuilding notes, outlines, or style guides) to the AI context payload. Provide an inspectable Context Manifest panel displaying included files, estimated token consumption, budget warnings, and a raw context preview so writers maintain complete visibility over what text is transmitted to the AI provider.

---

## 3. Repository Inspection

Before writing or editing code, inspect these specific files:
- `frontend/src/stores/useContextStore.ts`: Inspect existing context store definitions.
- `frontend/src/stores/useWorkspaceStore.ts`: Inspect file tree and file handle reading capabilities.
- `frontend/src/components/FileTree.tsx`: Inspect file explorer rendering and action triggers.
- `docs/implementation-playbook/progress/IMPLEMENTATION_STATUS.md`: Confirm `M3-T03` is `VERIFIED`.

---

## 4. Current-State Verification

Before making modifications, confirm the baseline:
- [ ] Confirm `M3-T03` is marked `VERIFIED` in `IMPLEMENTATION_STATUS.md`.
- [ ] Observe that `useContextStore` is disconnected from the active workspace file tree.
- [ ] Confirm that rewrite proposals currently only receive immediate selection context and cannot reference external character notes or worldbuilding files.
- [ ] **Do NOT assume:** Do not implement automated vector retrieval (RAG) or silent background directory scraping. All context inclusion must be explicit, transparent, and user-initiated (Product Principle 9).

---

## 5. Implementation Procedure

Follow these steps in exact order:

1. **Harden `useContextStore` (`frontend/src/stores/useContextStore.ts`):**
   - Track attached context items:
     ```typescript
     export interface AttachedContextFile {
       path: string;
       name: string;
       content: string;
       charCount: number;
       estimatedTokens: number; // Math.ceil(charCount / 4)
     }
     ```
   - Store actions:
     - `attachFile(path: string, name: string, content: string): void`
     - `detachFile(path: string): void`
     - `clearContext(): void`
     - `getCompiledContext(maxTokens?: number): string`
     - `getTotalTokens(): number`

2. **Add Attachment Controls in File Explorer (`frontend/src/components/FileTree.tsx`):**
   - Add a pin / context toggle icon on hover or in file context menu:
     - "Pin to AI Context" (Pin icon).
   - Show a visual badge/pin indicator next to pinned files in the tree.
   - Pinned files automatically read file content using `BrowserFileSystemAdapter` and register with `useContextStore`.

3. **Build Context Manifest Panel (`frontend/src/components/context/ContextManifest.tsx`):**
   - Render attached files as interactive chips:
     - Chip displays file name, token count, and "×" remove button.
   - Token Budget Indicator:
     - Progress bar showing current token total vs context limit (e.g. 8,192 tokens).
     - Color coding: Green (< 60%), Yellow (60–90%), Red (> 90%).
     - Warning message if total tokens exceed model context limit.
   - "Inspect Context" button:
     - Opens a dialog displaying the exact assembled text that will be sent under the `{{context}}` template variable.

4. **Integrate Context into AI Request Payloads:**
   - In `ProposalPanel.tsx` and `useProposalStore.ts`:
     - When dispatching `streamRewrite`, retrieve `compiledContext = useContextStore.getState().getCompiledContext()`.
     - Concatenate selection surrounding context with compiled file context:
       ```typescript
       const fullContext = [
         `[Surrounding Text]:\n${snapshot.contextBefore}\n[Selection]\n${snapshot.contextAfter}`,
         compiledContext ? `\n[Attached Reference Notes]:\n${compiledContext}` : ''
       ].join('\n\n');
       ```
     - Pass `fullContext` into the request payload.

5. **Automated Unit & Component Tests:**
   - Write tests in `frontend/src/stores/__tests__/useContextStore.test.ts`.
   - Verify token estimation math (~4 chars per token).
   - Verify attaching/detaching files updates token budget.
   - Run `npm run test` and `npm run build`.

---

## 6. Files to Modify

### Files to Create:
- `frontend/src/components/context/ContextManifest.tsx`: Manifest panel.
- `frontend/src/components/context/ContextPreviewDialog.tsx`: Raw context preview modal.
- `frontend/src/stores/__tests__/useContextStore.test.ts`: Context store tests.

### Files to Modify:
- `frontend/src/stores/useContextStore.ts`: Update store schema and compile methods.
- `frontend/src/components/FileTree.tsx`: Add context pinning actions.
- `frontend/src/components/proposal/ProposalPanel.tsx`: Include compiled context in rewrite payload.

### Files to Delete:
- None.

---

## 7. API and Data Contracts

### Context Compilation Format:
```text
=== FILE: Characters.md ===
Protagonist: Evelyn Vance, 28, archivist.
Antagonist: Director Morris.

=== FILE: Style_Guide.md ===
Tone: Atmospheric gothic noir.
Voice: Third person limited.
```

---

## 8. Testing Requirements

- **Unit Tests:** Verify `getCompiledContext()` formats headers and separates multiple files cleanly.
- **Budgeting Tests:** Assert adding files increases token count accurately.
- **Deduplication Tests:** Attaching the same file twice updates content rather than duplicating entry.

---

## 9. Acceptance Criteria

- [ ] Users can pin/unpin workspace files to the AI context directly from the file tree.
- [ ] Context Manifest displays all pinned files, individual token counts, and total budget usage.
- [ ] "Inspect Context" displays the exact compiled text sent to the AI.
- [ ] Pinned files are included in the `context` parameter of rewrite requests.
- [ ] `npm run test` and `npm run build` pass with 0 errors.

---

## 10. Verification Commands

Execute the following exact commands in `frontend/`:

```powershell
cd d:\CS Projects\writing-ai\frontend

# 1. Run context store tests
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
   `docs/implementation-playbook/reports/M5-T01-REPORT.md`  
   Use `docs/implementation-playbook/templates/IMPLEMENTATION_REPORT_TEMPLATE.md`.
2. Update `docs/implementation-playbook/progress/IMPLEMENTATION_STATUS.md`:
   - Set `M5-T01` status to `VERIFIED`.
   - Check if `M5-T02` prerequisites are satisfied.
   - Record completion date.

---

## 12. Stop Conditions

The coding agent MUST immediately stop execution, make no further edits, and report to the user if:
1. Prerequisite `M3-T03` is not verified.
2. Context assembly attempts to read binary, unsupported, or non-text files without filtering.
3. Memory consumption grows uncontrollably when attaching large reference files (> 50,000 words).
