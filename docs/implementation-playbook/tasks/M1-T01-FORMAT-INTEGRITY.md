# Task Prompt: M1-T01 — Format Adapter Verification & Round-Trip Tests

---

## 1. Task Metadata

- **Task ID:** `M1-T01`
- **Title:** Format Adapter Verification & Round-Trip Tests
- **Milestone:** M1 — Filesystem & Editor Integrity
- **Priority:** P1 (Core MVP)
- **Status:** BLOCKED
- **Prerequisites:** `M0-T03` (Must be `VERIFIED` before starting)
- **Scope & Complexity:** Medium
- **Blocks Subsequent Tasks:** Yes (`M1-T02`)

---

## 2. Objective

Verify and harden the document serialization layer in `frontend/src/core/format/`. Ensure `MarkdownFormatAdapter`, `TextFormatAdapter`, and `HtmlFormatAdapter` losslessly convert manuscript content to and from `CanonicalDocument` representation without text truncation, formatting corruption, or unexpected structural alterations. Implement an automated unit test suite verifying round-trip fidelity across standard markdown and plain text fixtures.

---

## 3. Repository Inspection

Before writing or editing code, inspect these specific files:
- `frontend/src/core/format/MarkdownFormatAdapter.ts`: Inspect parse and serialize methods.
- `frontend/src/core/format/TextFormatAdapter.ts`: Inspect plain-text conversion.
- `frontend/src/core/format/HtmlFormatAdapter.ts`: Inspect HTML serialization.
- `frontend/src/core/format/FormatRegistry.ts`: Inspect extension-to-adapter resolution.
- `frontend/src/core/canonical/CanonicalDocument.ts`: Inspect canonical node tree definitions.
- `docs/implementation-playbook/progress/IMPLEMENTATION_STATUS.md`: Confirm `M0-T03` is `VERIFIED`.

---

## 4. Current-State Verification

Before making modifications, confirm the baseline:
- [ ] Confirm `M0-T03` is marked `VERIFIED` in `IMPLEMENTATION_STATUS.md`.
- [ ] Inspect `frontend/package.json` to verify whether a test runner (Vitest or Jest) is configured.
- [ ] Note that format adapters currently lack automated round-trip regression tests.
- [ ] **Do NOT assume:** Do not introduce heavy third-party parsing engines unless existing adapters have unfixable AST edge cases. Fix existing adapter code first.

---

## 5. Implementation Procedure

Follow these steps in exact order:

1. **Configure Frontend Test Runner (if not already installed):**
   - If `vitest` is not present in `frontend/package.json`, install it as a dev dependency:
     ```powershell
     cd frontend
     npm install -D vitest @vitest/ui
     ```
   - Add `"test": "vitest run"` and `"test:adapters": "vitest run src/core/format"` to `scripts` in `frontend/package.json`.

2. **Create Round-Trip Test Fixtures (`frontend/src/core/format/__tests__/fixtures.ts`):**
   - Create test fixtures covering common fiction writing patterns:
     - Headings (H1 `#`, H2 `##`, H3 `###`)
     - Paragraphs with single and double blank lines
     - Inline styles: bold (`**bold**`), italics (`*italic*`), inline code (`` `code` ``)
     - Mixed inline styles (`**bold *italic* text**`)
     - Blockquotes (`> Quoted dialogue or text`)
     - Bulleted lists and numbered lists
     - Scene dividers (`---` or `* * *`)

3. **Implement Adapter Round-Trip Tests (`frontend/src/core/format/__tests__/FormatAdapters.test.ts`):**
   - Test Markdown round-trip:
     ```typescript
     const canonical = adapter.parse(fixtureMarkdown);
     const serialized = adapter.serialize(canonical);
     expect(serialized.trim()).toEqual(fixtureMarkdown.trim());
     ```
   - Test Plain Text round-trip: Ensure plain text preserves line breaks and tabs without formatting tags.
   - Test Format Registry: Verify file extensions `.md`, `.markdown`, `.txt`, `.html` map to appropriate adapters.

4. **Fix Discovered Adapter Deficiencies:**
   - If `MarkdownFormatAdapter` strips paragraph breaks or mangles inline styling during serialize, patch the AST traversal in `MarkdownFormatAdapter.ts`.
   - Ensure trailing newlines are handled predictably without compounding whitespace on every save.

5. **Verify Build and Test Execution:**
   - Run `npm run test:adapters` to ensure all format tests pass.
   - Run `npm run build` to verify no TypeScript compilation errors.

---

## 6. Files to Modify

### Files to Create:
- `frontend/src/core/format/__tests__/fixtures.ts`: Test manuscript samples.
- `frontend/src/core/format/__tests__/FormatAdapters.test.ts`: Round-trip unit tests.

### Files to Modify:
- `frontend/package.json`: Add test script and vitest dependency if missing.
- `frontend/src/core/format/MarkdownFormatAdapter.ts`: Fix formatting or whitespace anomalies if discovered.

### Files to Delete:
- None.

---

## 7. API and Data Contracts

### Canonical Document Contract:
- `parse(raw: string): CanonicalDocument` — Parses raw file text into canonical block and inline nodes.
- `serialize(doc: CanonicalDocument): string` — Emits raw text conforming to the target format.
- **Invariance Rule:** For any supported Markdown subset $M$, `serialize(parse(M)) \equiv M` (up to normalized whitespace).

---

## 8. Testing Requirements

- **Round-Trip Tests:** Minimum 8 comprehensive fixtures covering headings, dialogue, emphasis, scene breaks, and lists.
- **Edge Cases:** Empty string, multiple consecutive blank lines, leading/trailing whitespace, special characters (`<`, `>`, `&`).
- **Performance:** Parsing and serialization of a 10,000-word chapter must execute under 50ms.

---

## 9. Acceptance Criteria

- [ ] `npm run test:adapters` executes and all round-trip tests pass.
- [ ] Markdown headings, bold, italics, blockquotes, and lists survive parse ➔ serialize cycles without corruption.
- [ ] No extra blank lines are accumulated across multiple parse/serialize passes.
- [ ] `npm run build` and `npm run lint` succeed with 0 errors.

---

## 10. Verification Commands

Execute the following exact commands in `frontend/`:

```powershell
cd d:\CS Projects\writing-ai\frontend

# 1. Run format adapter unit tests
npm run test:adapters

# 2. Verify TypeScript build
npm run build

# 3. Verify linting
npm run lint
```

---

## 11. Completion Report & Documentation

Upon successful execution:
1. Create completion report:
   `docs/implementation-playbook/reports/M1-T01-REPORT.md`  
   Use `docs/implementation-playbook/templates/IMPLEMENTATION_REPORT_TEMPLATE.md`.
2. Update `docs/implementation-playbook/progress/IMPLEMENTATION_STATUS.md`:
   - Set `M1-T01` status to `VERIFIED`.
   - Update `M1-T02` status from `BLOCKED` to `READY`.
   - Record completion date.

---

## 12. Stop Conditions

The coding agent MUST immediately stop execution, make no further edits, and report to the user if:
1. Prerequisite `M0-T03` is not verified.
2. The canonical document AST requires a major redesign that would break existing Lexical node bridges.
3. Tests require network access or native platform binaries not available on the machine.
