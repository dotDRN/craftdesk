# Frontend, Editor Engine, Formats & State Architecture

The frontend is a **React 19 + TypeScript 6** application styled with **Tailwind CSS v4** and powered by **Meta Lexical**, **Zustand 5**, and a lossless **Canonical Document AST** for multi-format writing.

---

## 1. App Shell, Destinations & Themes (`frontend/src/App.tsx`)

The top navigation switches across four primary destinations without losing workspace or chat state:
1. **`home`** (`HomeScreen.tsx`): Recent workspaces, folder opener, starter project creation (`CreateProjectModal`).
2. **`workspace`** (`Sidebar` + `EditorWorkspace`): Multi-tab manuscript editor, collapsible file explorer/search sidebar, `DocumentOutlinePanel`, `StoryCanonPanel`, `BottomAIBar` / `AIEditFloatingBar`, and inline `ProposalPanel`.
3. **`chat`** (`ChatSidebar` + `ChatContainer`): Full-screen conversational workspace with mode switcher, context usage popover, context preview, and attached file manifest.
4. **`settings`** (`SettingsView`): Searchable 11-tab control center.

### Built-In Studio Themes (`frontend/src/stores/useThemeStore.ts`)

| Theme ID | Display Name | Palette Style |
| :--- | :--- | :--- |
| `light` | **Studio Light** | Clean Google Docs-inspired daylight writing surface (`#FFFFFF` paper / `#1A73E8` accent) |
| `dark` | **Studio Dark** | Deep charcoal focus palette (`#1E2227` paper / `#2563EB` accent) |
| `sepia` | **Warm Paper** | Novelist & Scrivener warm parchment (`#FAF7F2` paper / `#A05A2C` accent) |
| `sage` | **Soft Sage** | Subtle pine-on-whisper-green sanctuary (`#F6F9F6` paper / `#2E6E4D` accent) |

Focus Mode (`F11`) hides top headers and menu bars for distraction-free drafting (`Esc` exits).

---

## 2. Rich Editor & Canonical Document Engine

### Lexical Editor (`LexicalEditorComponent.tsx`)
- Supports headings (`H1`–`H6`), inline formatting (`bold`, `italic`, `underline`, `strikethrough`, `code`, `subscript`, `superscript`, `highlight`, custom fonts/colors/sizes), alignment, indentation, line spacing, bullet/numbered/check lists, blockquotes, syntax-labeled code blocks, tables (`TableGridPicker`), callouts (`note`, `tip`, `important`, `warning`, `caution`), footnotes, bookmarks, images, horizontal rules, page breaks, and table-of-contents blocks.
- Supports **Paginated** (A4 / US Letter, configurable margins & gaps via `pageConfig.ts`) and **Continuous** layout modes.

### Canonical AST & Format Adapters (`frontend/src/features/formats/`)

Every opened file passes through `CanonicalDocument` (`CanonicalDocument.ts`) so editor blocks, AI patch operations (`canonicalPatchApplier.ts`), and exports share one structured intermediate representation:

| Adapter | File | Import & Export Support | Notes |
| :--- | :--- | :--- | :--- |
| **Markdown** | `MarkdownFormatAdapter.ts` | `.md` | Exact portable round-tripping across headings, tables, checklists, callouts, footnotes & bookmarks |
| **HTML** | `HtmlFormatAdapter.ts` | `.html` | Full structural & inline style preservation |
| **Word Document** | `DocxFormatAdapter.ts` | `.docx` (binary, via `docx` & `mammoth`) | Headings, lists, quotes, code, tables, bookmarks & inline typography |
| **Rich Text** | `RtfFormatAdapter.ts` | `.rtf` | Lightweight rich formatting, headings, lists & tables |
| **Plain Text** | `TextFormatAdapter.ts` | `.txt` | Fast, clean plain prose extraction/serialization |

Before exporting (`ExportModal.tsx`), `ExportFidelityAnalyzer.ts` (`analyzeExportFidelity`) inspects the `CanonicalDocument` and warns the user if any elements (e.g., images in `.rtf`, inline fonts in `.md`, or formatting in `.txt`) will be simplified (`EXACT` / `HIGH` / `PARTIAL` / `LOSSY`).

---

## 3. Proposal Workflow & Diff Engine (`frontend/src/core/diff/`)

- **`wordDiff.ts` & `hunkDiff.ts`:** Computes token-level word diffs and paragraph-level hunks between the current manuscript and AI proposals.
- **`ProposalPanel.tsx` & `WordDiffView.tsx`:** Renders side-by-side or inline word-level additions/deletions with **Accept**, **Reject**, and **Undo** controls.
- **`AIConfirmationModal.tsx`:** Prompts the user explicitly whenever the AI requests confirmation-gated actions (such as `delete_file` / `delete_folder`, or write actions under `Review First` permissions).

---

## 4. State Management: 14 Zustand Stores (`frontend/src/stores/`)

| Store | Responsibility |
| :--- | :--- |
| `useAppBootStore` | App boot initialization & backend health sync |
| `useWorkspaceStore` | Workspace folder tree, open document tabs, save/conflict state, project ID |
| `useUIStore` | Active destination, left explorer tab/width, menu bar, zoom level, Focus Mode, modals, active Settings tab |
| `useChatStore` | Conversations, message history, SSE streaming buffer, rolling summaries |
| `useAIAgentStore` | Multi-step agent session state & pending confirmations |
| `useAIPermissionsStore` | Per-project authority presets (`standard`, `review_first`, `turbo`, `custom`), `maxAgentSteps`, highlights |
| `useContextStore` | Attached files, workspace pins, RAG context receipts & token usage inspection |
| `useProposalStore` | Active edit proposals, hunk/word diffs & undo snapshots |
| `useProviderStore` | Configured providers, active/utility models, discovered model lists & quota statuses |
| `useSettingsStore` | Client workspace, editor, layout, trash & context preferences + JSON import/export |
| `useThemeStore` | Theme palette selection (`light`, `dark`, `sepia`, `sage`) & `data-theme` DOM attribute sync |
| `useInteractionBarStore` | Bottom AI prompt bar / inline rewrite state & quick operations |
| `useFileClipboardStore` | Explorer copy/cut/paste clipboard state |
| `useToastStore` | Non-blocking toast notification queue |

---

## 5. Settings Architecture (11 Searchable Categories)

Configured in `frontend/src/components/settings/SettingsView.tsx`:

| Group | Settings Sections |
| :--- | :--- |
| **Workspace** | **General** (recent projects, toast timing, search debounce), **Appearance** (4 themes, scale/zoom, density, reduced motion), **Editor & Writing** (font, size, line spacing, spellcheck, WPM), **Page Layout** (paginated A4/Letter vs. continuous, margins), **Files & Trash** (trash retention days, autosave delay, default extension, ignored folders) |
| **Intelligence** | **AI & Context** (token budget allocation, max attachment limits, `top_k`), **AI Providers** (Ollama/cloud setup, vault keys, connection test, routing/failover & spend caps), **AI Permissions** (presets & per-domain allow/ask/deny), **Engine & Retrieval** (backend chunk sizes, `token_safety_margin`, timeout, temperature, cross-thread memory) |
| **System** | **Data & Storage** (SQLite size inspection, selective cache clearing, DB `VACUUM`), **Backup & Reset** (export/import settings JSON, factory reset) |

---

## 6. Verified Keyboard Shortcuts

Implemented across `App.tsx`, `EditorWorkspace.tsx`, `WorkspaceOverlays.tsx`, and Lexical:

| Shortcut | Scope | Action |
| :--- | :--- | :--- |
| `Ctrl + Shift + P` | Workspace | Open Command Palette (`>` command mode) |
| `Ctrl + P` | Workspace | Quick Open workspace file |
| `Ctrl + Shift + F` | Workspace | Focus Sidebar Search panel |
| `Ctrl + S` | Editor | Flush debounced save immediately to disk |
| `Ctrl + Alt + S` | Workspace | Save all open tabs |
| `Ctrl + N` | Workspace | Create new file in Explorer |
| `Ctrl + O` | Workspace | Open workspace folder |
| `Ctrl + W` | Workspace | Close active tab (with unsaved guard) |
| `Ctrl + B` | Workspace (outside editor) / Editor | Toggle Explorer sidebar / Bold selection |
| `Ctrl + I` / `Ctrl + U` | Editor | Italic / Underline selection |
| `Ctrl + Tab` / `Ctrl + Shift + Tab` | Workspace | Cycle forward / backward across open tabs |
| `Ctrl + ,` | Global | Open Settings |
| `Ctrl + =` / `Ctrl + -` / `Ctrl + 0` | Workspace | Zoom in (`+10%`), zoom out (`-10%`), reset zoom (`100%`) |
| `F11` / `Esc` | Workspace | Toggle Focus Mode / Exit Focus Mode |
