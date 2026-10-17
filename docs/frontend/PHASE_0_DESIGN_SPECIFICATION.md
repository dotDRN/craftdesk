# Phase 0: Frontend Design Audit & UI/UX Specification
## Local AI Writing Studio — Architectural Design Blueprint

**Document Version:** 1.0.0  
**Status:** Approved for Review (Pre-Implementation Baseline)  
**Author:** Senior Software Architect & Frontend/UX Specialist  
**Target Platform:** Desktop-First (Chromium / Modern Desktop Browsers)  
**Authoritative Architectural Grounding:** Filesystem-First Workspace (ADR-001)

---

## Executive Summary

The **Local AI Writing Studio** is transitioning from its initial functional prototype to a clean, focused, desktop-first writing application inspired by the usability, simplicity, and document-first elegance of **Google Docs**, while retaining its unique identity as an offline-first, local AI-augmented writing environment.

This specification documents the exhaustive Phase 0 design audit, diagnoses existing UI/UX and architectural layout defects, establishes the target Information Architecture (IA), provides a concrete dimension and layout state matrix, designs a Google Docs-inspired editor toolbar roadmap, formalizes a 4-palette theme system with complete CSS token definitions, maps component changes, and presents a 6-phase implementation plan with strict acceptance criteria.

---

## Table of Contents

1. [Section A: Frontend Audit & Diagnostic](#section-a-frontend-audit--diagnostic)
2. [Section B: Frontend Design Specification & Information Architecture](#section-b-frontend-design-specification--information-architecture)
3. [Section C: Layout Dimensions & State Matrix](#section-c-layout-dimensions--state-matrix)
4. [Section D: Editor Feature Matrix & Google Docs Roadmap](#section-d-editor-feature-matrix--google-docs-roadmap)
5. [Section E: Theme & Design-Token System](#section-e-theme--design-token-system)
6. [Section F: Component Change Map](#section-f-component-change-map)
7. [Section G: Phased Implementation Plan](#section-g-phased-implementation-plan)
8. [Section H: Implementation Risks & Architectural Decisions](#section-h-implementation-risks--architectural-decisions)

---

## Section A: Frontend Audit & Diagnostic

### 1. Current Component Hierarchy

The current frontend layout is rendered directly inside `frontend/src/App.tsx`:

```
App
├── BrowserNotice (conditionally shown for non-Chromium browsers)
├── Header (h-14, 56px, bg-gray-900, 'Workspace' | 'Settings' buttons)
├── Toolbar (h-10, 40px, bg-white, full-width AI panel toggles)
├── main (flex-1 flex overflow-hidden)
│   ├── [currentView === 'editor']
│   │   ├── Sidebar (w-64, 256px, fixed width, no collapse mechanism)
│   │   ├── EditorWorkspace (flex-1 flex flex-col)
│   │   │   ├── Document Tabs (overflow-x-auto, min-w-[120px])
│   │   │   ├── EditorContainer (flex-1 relative)
│   │   │   │   ├── Absolute Floating Status ('Saving...', 'Export As...')
│   │   │   │   └── LexicalEditorComponent
│   │   │   │       ├── ToolbarPlugin (sticky top-0, raw text buttons)
│   │   │   │       ├── RichTextPlugin (max-w-3xl mx-auto)
│   │   │   │       ├── SelectionMenuPlugin -> FloatingActionMenu (fixed)
│   │   │   │       └── ProposalPlugin
│   │   ├── RightPanel (w-80, 320px, tabs: 'chat' | 'context')
│   │   │   ├── ChatContainer
│   │   │   └── ContextManifest
│   │   └── ProposalPanel (fixed bottom-8 right-8 w-120 drawer)
│   └── [currentView === 'settings']
│       └── ProviderSettings (max-w-4xl mx-auto)
└── StatusBar (h-7, 28px, bg-gray-100)
```

### 2. Current Layout & State Architecture

- **Layout Model:** A vertical flex column (`h-screen w-screen flex flex-col overflow-hidden`).
- **State Store Distribution:**
  - `src/store/useWorkspaceStore.ts`: Filesystem handles (`rootHandle`, `rootFolder`), directory tree, open document tabs (`openTabs`), active document (`activeTabPath`), clean snapshots, dirty flags, disk conflict resolution, IndexedDB draft recovery.
  - `src/store/useProviderStore.ts`: AI provider configurations (Ollama / OpenAI-compatible) synced with the backend SQLite database.
  - `src/stores/useContextStore.ts`: Attached workspace files and external files for AI context compilation, token budgeting.
  - `src/stores/useProposalStore.ts`: Selection snapshots, editing operations, streaming tokens, diff review modal state.
  - `src/stores/useChatStore.ts`: Chat message history, streaming tokens, right panel toggle state (`isChatPanelOpen`), and right tab state (`activeRightTab`).
  - *Note:* Alias forwarding exists in `src/store/useContextStore.ts` and `src/store/useProposalStore.ts` pointing to `src/stores/*`, reflecting a historical directory migration artifact.

### 3. Existing Strengths

1. **Rock-Solid Filesystem Workspace Foundation (ADR-001):** The user's local directory is the unquestioned source of truth for manuscript content. No database locks or backend sync barriers obstruct writing.
2. **Defensive Content Safety:** Tri-level persistence guarantees zero data loss:
   - 500ms debounced IndexedDB emergency draft backup (`DraftManager`).
   - 1000ms debounced disk write with `lastModified` conflict detection (`browserFileSystemAdapter`).
   - 3-way conflict dialog (Save as Copy, Overwrite, Reload Disk).
3. **Robust Selection Anchoring:** The `SelectionSnapshot` system records immutable node keys, character offsets, and 500-character surrounding context buffers with buffer versioning to prevent applying stale AI rewrites.
4. **Deterministic Word Diffs:** High-quality inline diffing via `WordDiffView` using `diff` library tokens.
5. **Clean Test Suite:** 16 test files and 121 vitest test cases passing with 100% success.

---

### 4. UI/UX Defects & Root Cause Diagnosis

#### Defect 1: The "Four-Tier Horizontal Stacking" Clutter
- **Root Cause:** Four distinct horizontal action bars are stacked vertically before any document text is reached:
  1. `Header.tsx`: 56px (`h-14`)
  2. `Toolbar.tsx`: 40px (`h-10`) — falsely named; only houses panel toggle buttons.
  3. `EditorWorkspace.tsx` Tabs: ~38px
  4. `LexicalEditorComponent.tsx` Toolbar: ~42px
- **Impact:** **176px of vertical screen real estate is lost.** On a standard 1080p laptop display (1920x1080 with 125% OS scaling = 864px logical height), ~20.3% of the entire screen height is consumed by chrome before the first line of manuscript is visible.

#### Defect 2: Floating Status & Export Collision
- **Root Cause:** In `EditorWorkspace.tsx` (lines 284–339), an `absolute top-2 right-4 z-10` container renders save indicators and the "Export As..." button directly over `LexicalEditorComponent`'s sticky formatting toolbar.
- **Impact:** When the formatting toolbar wraps on narrower screens, the "Export As..." button visually collides with or obscures formatting controls.

#### Defect 3: Fixed, Non-Collapsible Left Sidebar
- **Root Cause:** `Sidebar.tsx` has a hardcoded class `w-64` (256px) with no collapse state, no toggle button, and no entry in any UI store.
- **Impact:** Writers working on smaller screens or wanting pure focus cannot hide the file tree.

#### Defect 4: Document Text Centering Jump (The "Zero-Jump" Failure)
- **Root Cause:** `EditorWorkspace.tsx` is set to `flex-1`. Inside it, the editor uses `max-w-3xl mx-auto`. When `RightPanel.tsx` is toggled open (width 320px) or closed (width 0px), the width of `flex-1` changes abruptly by 320px. The mathematical center of `flex-1` shifts by **160px**, causing the document text to instantly jump across the screen.
- **Impact:** Severe visual jarring and disorientation during writing.

#### Defect 5: Claustrophobic AI Chat Experience
- **Root Cause:** `ChatContainer.tsx` is squeezed into the 320px-wide `RightPanel.tsx`.
- **Impact:** Conversational brainstorming, long AI critiques, scene outlines, and code blocks cannot be comfortably read in a 320px column.

#### Defect 6: Disconnected / Stale Status Bar State
- **Root Cause:**
  - `StatusBar.tsx` inspects `(activeFile as any)?.isSaving`, but `EditorWorkspace.tsx` stores save status in local component state (`useState(false)`). The store's file object is never updated with `isSaving`. The status bar therefore never displays "Saving...".
  - `StatusBar.tsx` re-calculates word and character counts by recursively traversing the AST of `canonicalContent.children` on every render, while `LexicalEditorComponent.tsx` already calculates real-time counts on every keystroke and passes them to `EditorWorkspace`, where they are discarded.
  - Cursor position (line, column) is completely absent despite being documented in `07_STATUS_BAR.md`.

#### Defect 7: Fragmented Visual Styling & Absent Theme Engine
- **Root Cause:** Hardcoded Tailwind classes (`bg-gray-900`, `bg-gray-50`, `text-purple-700`, `bg-blue-600`) with no centralized CSS variable design tokens.
- **Impact:** The app cannot support Dark mode, Sepia/Warm Paper mode, or Sage mode without substantial ad-hoc class hacking.

---

### 5. Documentation vs. Implementation Inconsistencies

| Document | Stated Specification | Actual Implementation | Recommended Alignment |
|---|---|---|---|
| `docs/frontend/01_APP_SHELL.md` | Sidebar is collapsible and resizable. | Sidebar is fixed at `w-64` (256px) and cannot collapse. | Implement collapsible & resizable Left Sidebar. |
| `docs/frontend/02_HEADER.md` | Header height is 52px; contains Workspace switch (`Editor \| AI`). | Header is 56px (`h-14`); only has `Workspace \| Settings`. | Consolidate to 48px header with `Workspace \| AI Chat \| Settings`. |
| `docs/frontend/04_EDITOR.md` | Formatting toolbar includes Font Family, Font Size, Find & Replace. | Toolbar only has raw unstyled buttons (Undo, Redo, P, H1..H3, B, I, U, S). | Build Google Docs-inspired icon/dropdown toolbar. |
| `docs/frontend/07_STATUS_BAR.md` | Displays Line & Column cursor position, reading time, zoom level. | Displays only static word/char count and AI model pill. Cursor is missing. | Add Lexical cursor listener and estimated reading time. |
| `docs/frontend/10_FRONTEND_STACK.md` | Lists Electron, Framer Motion, React Hook Form, Zod, Sonner. | Not installed. App uses pure Vite + React 19 + Tailwind CSS v4 + Lucide. | Retain lightweight stack; do not add unneeded libraries. |

---

## Section B: Frontend Design Specification & Information Architecture

### 1. Product Design Principles

1. **Editor First:** The document editor receives the largest practical share of the screen.
2. **Readable Writing Surface:** The manuscript text is constrained to an optimal reading measure (65–75 characters per line, ~768px max width) centered on a neutral writing canvas.
3. **Two-Tier Chrome Architecture:** Eliminate 4 stacked toolbars. Consolidate into:
   - **Tier 1:** Global Application Header (48px).
   - **Tier 2:** Contextual Workspace Bar (Document Tabs + Explorer/Panel Toggles).
4. **Zero-Jump Layout Stability:** Toggling sidebars must never cause the manuscript page to jump or glitch horizontally.
5. **Decoupled AI Destinations:** Full conversational brainstorming belongs in the dedicated **AI Chat Workspace**; the editor side panel is reserved for **Context Manifest** and quick inline assists.
6. **Strict Content Integrity:** Appearance themes affect only UI chrome and canvas surfaces. Manuscript files (`.md`, `.txt`) remain pristine, standard, and portable.

---

### 2. Application Information Architecture

The application has three top-level destinations managed by a global UI state (`activeDestination: 'workspace' | 'chat' | 'settings'`):

```
+---------------------------------------------------------------------------------------+
| GLOBAL HEADER (48px)                                                                  |
| [PenIcon] Local AI Writing Studio | [ Workspace | AI Chat ] | [Model Pill] [Theme] [⚙]|
+---------------------------------------------------------------------------------------+
|                                                                                       |
|   IF activeDestination === 'workspace':                                               |
|   +-------------------------------------------------------------------------------+   |
|   | LEFT SIDEBAR (240px) | MAIN EDITOR WORKSPACE             | RIGHT PANEL (280px)|   |
|   | [Filesystem Explorer]| - Tabs Row (36px)                 | - Context Manifest |   |
|   | - New File/Folder    | - Google Docs Toolbar (40px)      | - Quick AI Prompts |   |
|   | - Workspace Tree     | - Centered Paper Surface (768px)  |                    |   |
|   |                      | - Lexical Rich Text Surface       |                    |   |
|   +-------------------------------------------------------------------------------+   |
|   | STATUS BAR (26px): Words | Chars | Reading Time | Ln X, Col Y | Saved             |   |
|                                                                                       |
|   IF activeDestination === 'chat':                                                    |
|   +-------------------------------------------------------------------------------+   |
|   | CHAT SIDEBAR (260px) | FULL-SIZE CONVERSATION STAGE                           |   |
|   | - New Conversation   | - Conversation Thread Header                           |   |
|   | - Conversation List  | - Markdown Message Bubbles (User / AI)                 |   |
|   |                      | - Action: "Insert as Proposal into Document"           |   |
|   |                      | - Composer Box (Context Attachments, Multiline Prompt) |   |
|   +-------------------------------------------------------------------------------+   |
|                                                                                       |
|   IF activeDestination === 'settings': (Rendered as Modal Dialog or View)             |
|   - Appearance (Theme Palettes, Accent Colors, Editor Typography)                     |
|   - AI Providers (Ollama, OpenAI-Compatible, Local Endpoints)                         |
|   - Editor Behavior (Autosave intervals, spellcheck, formatting defaults)             |
+---------------------------------------------------------------------------------------+
```

---

### 3. Detailed Component Specifications

#### A. Global Application Header
- **Height:** Fixed `48px` (`h-12`).
- **Left Region:** Application logo (`PenTool`), Title ("Local AI Writing Studio"), and optional active document breadcrumb (`Folder / Filename.md`).
- **Center Region:** Segmented Navigation Pill:
  - `Workspace` Button (Icon + Label, active indicator).
  - `AI Chat` Button (Icon + Label, active indicator).
- **Right Region:**
  - AI Provider & Active Model Indicator Pill (e.g. `qwen2.5:1.5b` with green online status dot).
  - Quick Theme Mode Toggle (Light / Dark / Sepia / Sage dropdown).
  - Settings Button (`Settings` icon, opens Settings Modal).
- **Styling:** Neutral surface with subtle bottom border (`border-b border-[var(--border-subtle)]`).

#### B. Document Navigation Row (Workspace Mode)
- **Height:** Fixed `36px` (`h-9`).
- **Left Anchor:** Sidebar Toggle Button (`PanelLeft` icon) with active/inactive indicator.
- **Center Region:** Horizontally scrollable document tabs:
  - Tab dimensions: `min-w-[120px] max-w-[220px] h-[36px]`.
  - Content: Document title truncated with ellipsis, unsaved indicator dot (amber), close button (`X`, visible on hover and active tab).
  - Active Tab: Grounded to the toolbar below with matching background surface and active accent bar (`border-t-2 border-[var(--accent-primary)]`).
- **Right Anchor:**
  - Right Utility Panel Toggle (`PanelRight` icon) with context badge count.
  - Quick Action Overflow: Document Export (`Export As...`).

#### C. Left File Explorer (Sidebar)
- **Width:** Default `240px`, Min `200px`, Max `360px`, Collapsed `0px`.
- **Header:** Workspace name (uppercase, tracking-wider, truncate), New File button, New Folder button, Refresh button.
- **Tree View:**
  - Single-click on folder expands/collapses directory.
  - Single-click on file opens tab in Editor.
  - Active file highlighted with subtle accent background (`bg-[var(--accent-subtle)]`).
  - Context menu (right-click): New File, New Folder, Rename, Delete, Pin to AI Context.
  - Pin icon indicator for files currently in AI Context.
- **Collapse Transition:** Smooth CSS transform/width animation (`transition-[width] duration-200 ease-in-out`). State stored in `useUIStore.isLeftSidebarOpen`.

#### D. Main Editor Workspace
- **Container Layout:** Flex column occupying all remaining horizontal space between sidebars.
- **Formatting Toolbar:** Attached directly above the writing canvas (Google Docs style, detailed in Section D).
- **Writing Canvas:**
  - Background: Neutral desk canvas (`bg-[var(--bg-canvas)]`).
  - Page Surface: Centered "paper sheet" container (`bg-[var(--bg-page)]`, `shadow-sm`, `border border-[var(--border-subtle)]`, `rounded-sm`).
  - Padding: `48px` top/bottom, `64px` left/right.
  - Content Width: Strict max-width `768px` (`max-w-3xl`) to guarantee optimal typographical line length (65–75 characters per line).
  - Scrolling: Dedicated vertical scrollbar for the canvas; toolbar and document tabs remain fixed in place.

#### E. Right Supporting Panel
- **Width:** Default `280px`, Min `240px`, Max `400px`, Collapsed `0px`.
- **Responsibilities:**
  - Tab 1: **Context Manifest** — files attached to prompt context, token meter, token limit slider, detach controls.
  - Tab 2: **Document Outline / Fast Prompts** — heading navigation tree and quick prompt chips.
- **Decoupling from Full Chat:** Full conversation history is moved to the **AI Chat** destination. The right panel in Workspace mode remains a light utility panel, dramatically reducing visual cognitive load.

#### F. Unified Status Bar
- **Height:** Fixed `26px` (`h-[26px]`).
- **Left Section:** Current document name, active encoding (`UTF-8`), line & column cursor indicator (`Ln 14, Col 22`).
- **Center Section:** Live statistics: `{wordCount} words` • `{charCount} characters` • `~{readingTime} min read`.
- **Right Section:**
  - Autosave state: `Saved` (green check) | `Saving...` (pulsing blue) | `Unsaved` (amber dot) | `Save Failed` (red warning).
  - Active AI Model indicator pill.
  - Zoom control dropdown (`100%`, `90%`, `110%`, `125%`).

---

## Section C: Layout Dimensions & State Matrix

### 1. Concrete Dimension Specifications

| Element | Default Dimension | Min Dimension | Max Dimension | Responsive / Collapse Behavior |
|---|---|---|---|---|
| **Global Header** | `48px` height | `48px` | `48px` | Fixed height; action labels hide on screens `< 1024px`. |
| **Document Tabs Bar** | `36px` height | `36px` | `36px` | Horizontal scroll on overflow; tabs shrink to `100px` min. |
| **Editor Formatting Toolbar** | `40px` height | `40px` | `80px` (wrapped) | Priority-based overflow menu when screen `< 1100px`. |
| **Left Sidebar** | `240px` width | `200px` | `360px` | Collapses to `0px` (`overflow: hidden`, transition 200ms). |
| **Right Utility Panel** | `280px` width | `240px` | `400px` | Collapses to `0px` (`overflow: hidden`, transition 200ms). |
| **Editor Canvas Width** | Flexible (`1fr`) | `400px` | Unbounded | Takes 100% of available space between open panels. |
| **Document Content Width** | `768px` | `320px` | `800px` | Strict max-width; centers inside canvas with `mx-auto`. |
| **Status Bar** | `26px` height | `26px` | `26px` | Secondary stats hide on `< 768px` screens. |

---

### 2. Four-State Sidebar Matrix & Zero-Jump Centering

```
+-----------------------------------------------------------------------------------+
| State 1: Both Panels Open (Explorer + Context)                                    |
| [ Left: 240px ] | [ Center Canvas: flex-1 (Page max 768px centered) ] | [ Right: 280px ] |
| Total Panel Width: 520px. Available Editor Width at 1440px: 920px (Comfortable). |
+-----------------------------------------------------------------------------------+
| State 2: Left Open, Right Closed                                                  |
| [ Left: 240px ] | [ Center Canvas: flex-1 (Page max 768px centered) ] | [ 0px ]   |
| Available Editor Width at 1440px: 1200px (Generous canvas margins).              |
+-----------------------------------------------------------------------------------+
| State 3: Left Closed, Right Open                                                  |
| [ 0px ]         | [ Center Canvas: flex-1 (Page max 768px centered) ] | [ Right: 280px ] |
| Available Editor Width at 1440px: 1160px.                                         |
+-----------------------------------------------------------------------------------+
| State 4: Both Closed (Distraction-Free Focus Mode)                                |
| [ 0px ]         | [ Center Canvas: flex-1 (Page max 768px centered) ] | [ 0px ]   |
| Maximum writing immersion. Available Editor Width: 100% of viewport.             |
+-----------------------------------------------------------------------------------+
```

#### The Zero-Jump Centering Architecture

**Why the document previously jumped:**
When `RightPanel` mounted or unmounted, the DOM container for the editor changed width instantly by 320px, shifting the coordinate center by 160px.

**The Solution:**
1. **CSS Grid Shell or CSS Flex with Transition:** Use a CSS flex structure with explicit width transitions on both sidebars:
   ```css
   .sidebar-panel {
     transition: width 200ms cubic-bezier(0.4, 0, 0.2, 1),
                 opacity 150ms ease-in-out;
     will-change: width;
   }
   ```
2. **Centered Paper Surface with Margin Clamping:** The writing canvas uses:
   ```css
   .editor-canvas {
     display: flex;
     justify-content: center;
     overflow-y: auto;
     width: 100%;
   }
   .paper-sheet {
     width: 100%;
     max-width: 768px;
     margin-left: auto;
     margin-right: auto;
     transition: max-width 200ms ease;
   }
   ```
3. During sidebar collapse/expand animations, the center transitions smoothly over 200ms without abrupt snapping or selection reset.

---

## Section D: Editor Feature Matrix & Google Docs Roadmap

To elevate the writing experience to Google Docs standards without cluttering the screen or risking serialization corruption, features are classified into four architectural tiers:

### 1. Feature Classification Matrix

| Feature | Category | Implementation Complexity | Lexical / Format Dependency | Target Phase |
|---|---|---|---|---|
| **Undo / Redo** | Essential | Low | Lexical History Plugin (`UNDO_COMMAND`, `REDO_COMMAND`) | Phase 2 |
| **Heading / Style Dropdown** | Essential | Low | Lexical RichText (`$setBlocksType`, H1–H3, P, Quote, Code) | Phase 2 |
| **Font Family Selector** | Essential | Low | Custom typography CSS classes / font-family node styling | Phase 2 |
| **Font Size Selector** | Essential | Low | Text formatting styles (10pt, 11pt, 12pt, 14pt, 18pt, 24pt) | Phase 2 |
| **Bold, Italic, Underline, Strikethrough** | Essential | Low | `FORMAT_TEXT_COMMAND` (already partially present) | Phase 2 |
| **Text Color & Text Highlight** | Essential | Medium | Lexical TextNode style attributes (palette dropdown) | Phase 2 |
| **Alignment (Left, Center, Right, Justify)** | Essential | Low | `FORMAT_ELEMENT_COMMAND` ('left' \| 'center' \| 'right' \| 'justify') | Phase 2 |
| **Lists (Bullet & Numbered)** | Essential | Low | `INSERT_UNORDERED_LIST_COMMAND`, `INSERT_ORDERED_LIST_COMMAND` | Phase 2 |
| **Indentation (Indent / Outdent)** | Essential | Low | `INDENT_CONTENT_COMMAND`, `OUTDENT_CONTENT_COMMAND` | Phase 2 |
| **Hyperlink Insertion Dialog** | Essential | Medium | `@lexical/link`, `TOGGLE_LINK_COMMAND` | Phase 2 |
| **Clear Formatting** | Essential | Low | Strip inline formats back to normal text | Phase 2 |
| **Find and Replace Bar** | Productivity | Medium | Lexical Search plugin / search highlight nodes | Phase 5 |
| **Live Word / Character / Reading Time** | Productivity | Low | Real-time Lexical state reader into `useWorkspaceStore` | Phase 5 |
| **Cursor Position (Ln, Col)** | Productivity | Low | `SELECTION_CHANGE_COMMAND` position calculator | Phase 5 |
| **Focus / Distraction-Free Mode** | Productivity | Low | Toggle both sidebars + collapse global header | Phase 5 |
| **Keyboard Shortcuts Modal** | Productivity | Low | Modal dialog mapping all standard shortcuts | Phase 5 |
| **Tables** | Advanced | High | `@lexical/table`, TableNode, markdown table serialization | Post-MVP |
| **Horizontal Rule / Divider** | Advanced | Low | `@lexical/react/LexicalHorizontalRuleNode` | Post-MVP |
| **Page Margins & Print Preview** | Advanced | High | CSS `@page` print styles, pagination engine | Post-MVP |
| **Footnotes & Comments** | Advanced | High | Custom Lexical MarkNode / anchor annotations | Post-MVP |

---

### 2. Google Docs-Inspired Toolbar Layout & Visual Hierarchy

The Phase 2 toolbar replaces raw buttons with organized, grouped controls:

```
[ Undo | Redo ] | [ Styles Dropdown ▼ ] | [ Font Dropdown ▼ ] | [ Size - 12 + ] | [ B | I | U | S ] | [ Text Color | Highlight ] | [ Link ] | [ Align ▼ ] | [ List ▼ ] | [ Indent | Outdent ] | [ More ••• ]
```

- **Group 1 (History):** Undo (`RotateCcw`), Redo (`RotateCw`).
- **Group 2 (Styles):** Dropdown showing current block type (e.g. `Normal text`, `Heading 1`, `Heading 2`, `Heading 3`, `Quote`, `Code block`).
- **Group 3 (Typography):**
  - Font Family Dropdown (`Inter (Sans)`, `Merriweather (Serif)`, `Georgia`, `JetBrains Mono`).
  - Font Size Step Control (`-` button, editable input or dropdown `12`, `+` button).
- **Group 4 (Inline Styles):** Bold (`Bold`), Italic (`Italic`), Underline (`Underline`), Strikethrough (`Strikethrough`), Inline Code (`Code`).
- **Group 5 (Colors):** Text Color (`Baseline` icon with color bar), Highlight Color (`Highlighter` icon).
- **Group 6 (Alignment & Spacing):** Alignment Dropdown (`AlignLeft`, `AlignCenter`, `AlignRight`, `AlignJustify`).
- **Group 7 (Lists & Indent):** Bullet list (`List`), Numbered list (`ListOrdered`), Outdent (`Outdent`), Indent (`Indent`).
- **Group 8 (Overflow / Tools):** Find & Replace (`Search`), Clear Formatting (`RemoveFormatting`).

---

## Section E: Theme & Design-Token System

### 1. Theme System Principles

1. **Strict Separation of Chrome vs. Content:** Switching from Light to Dark or Sepia alters application background, panel surfaces, borders, and UI text. It **never modifies manuscript markdown files or injects inline styling** into saved documents.
2. **WCAG AA Compliance:** All text tokens meet minimum 4.5:1 contrast ratios against their respective surfaces.
3. **Restrained, Paper-Inspired Aesthetics:** Low-saturation neutrals prevent eye strain during 4+ hour writing sessions.

---

### 2. Four Master Theme Palettes

#### A. Light Theme ("Studio Light" — Google Docs inspired)
- Best for daytime writing, high-ambient-light environments.
- `--bg-app`: `#F8F9FA` (Soft neutral cool gray)
- `--bg-surface`: `#FFFFFF` (Pure white for panels and menus)
- `--bg-canvas`: `#F1F3F4` (Docs-style neutral desk background)
- `--bg-page`: `#FFFFFF` (Clean white paper surface)
- `--text-primary`: `#202124` (High-legibility charcoal)
- `--text-secondary`: `#5F6368` (Google Docs muted slate)
- `--border-subtle`: `#DADCE0` (Delicate divider line)
- `--accent-primary`: `#1A73E8` (Google Docs cobalt blue)
- `--accent-subtle`: `#E8F0FE` (Soft blue selection tint)

#### B. Dark Theme ("Studio Dark" — Carbon focus)
- Best for night writing, reduced eye fatigue, OLED displays.
- `--bg-app`: `#121316` (Deep near-black)
- `--bg-surface`: `#1A1D21` (Refined dark charcoal)
- `--bg-canvas`: `#16181C` (Subtle desk depression)
- `--bg-page`: `#1E2227` (Slightly elevated dark writing surface)
- `--text-primary`: `#E8EAED` (Crisp off-white)
- `--text-secondary`: `#9AA0A6` (Muted gray)
- `--border-subtle`: `#2D3139` (Subtle border)
- `--accent-primary`: `#8AB4F8` (Luminous sky blue)
- `--accent-subtle`: `#1E2E4A` (Deep navy tint)

#### C. Warm Paper Theme ("Sepia / Novelist" — Kindle & Scrivener inspired)
- Best for fiction drafting, evening writing, warm ambient light.
- `--bg-app`: `#F2ECE4` (Warm parchment background)
- `--bg-surface`: `#E8E0D5` (Soft warm card surface)
- `--bg-canvas`: `#EDE4D8` (Warm desk canvas)
- `--bg-page`: `#FAF7F2` (Rich cream paper)
- `--text-primary`: `#2C241E` (Deep espresso ink)
- `--text-secondary`: `#6B5E55` (Warm walnut muted text)
- `--border-subtle`: `#D9CEBF` (Warm paper border)
- `--accent-primary`: `#A05A2C` (Terracotta / warm cognac)
- `--accent-subtle`: `#F5EBE1` (Warm cream tint)

#### D. Soft Sage Theme ("Evergreen / Calm" — Focused sanctuary)
- Best for long-form research, meditative essay writing.
- `--bg-app`: `#EBF0EC` (Subtle sage wash)
- `--bg-surface`: `#DFE7E0` (Soft moss surface)
- `--bg-canvas`: `#E5ECE6` (Calm desk canvas)
- `--bg-page`: `#F6F9F6` (Whisper-green paper surface)
- `--text-primary`: `#1D2E24` (Deep pine forest ink)
- `--text-secondary`: `#55685B` (Muted sage slate)
- `--border-subtle`: `#C8D6CA` (Gentle green border)
- `--accent-primary`: `#2E6E4D` (Rich forest green)
- `--accent-subtle`: `#E2EFE6` (Mint tint)

---

### 3. CSS Custom Properties Specification

Tokens will be defined in `frontend/src/index.css` using Tailwind v4 `@theme` and CSS variables:

```css
@import "tailwindcss";

:root, [data-theme="light"] {
  --bg-app: #F8F9FA;
  --bg-surface: #FFFFFF;
  --bg-canvas: #F1F3F4;
  --bg-page: #FFFFFF;
  --text-primary: #202124;
  --text-secondary: #5F6368;
  --text-muted: #80868B;
  --border-subtle: #DADCE0;
  --border-focus: #1A73E8;
  --accent-primary: #1A73E8;
  --accent-hover: #1557B0;
  --accent-subtle: #E8F0FE;
  --accent-text: #1967D2;
  --status-success: #1E8E3E;
  --status-warning: #F9AB00;
  --status-error: #D93025;
  --shadow-page: 0 1px 3px rgba(60,64,67,0.15), 0 1px 2px rgba(60,64,67,0.06);
}

[data-theme="dark"] {
  --bg-app: #121316;
  --bg-surface: #1A1D21;
  --bg-canvas: #16181C;
  --bg-page: #1E2227;
  --text-primary: #E8EAED;
  --text-secondary: #9AA0A6;
  --text-muted: #5F6368;
  --border-subtle: #2D3139;
  --border-focus: #8AB4F8;
  --accent-primary: #8AB4F8;
  --accent-hover: #AECBFA;
  --accent-subtle: #1E2E4A;
  --accent-text: #D2E3FC;
  --status-success: #81C995;
  --status-warning: #FDD663;
  --status-error: #F28B82;
  --shadow-page: 0 2px 6px rgba(0,0,0,0.4);
}

[data-theme="sepia"] {
  --bg-app: #F2ECE4;
  --bg-surface: #E8E0D5;
  --bg-canvas: #EDE4D8;
  --bg-page: #FAF7F2;
  --text-primary: #2C241E;
  --text-secondary: #6B5E55;
  --text-muted: #94877D;
  --border-subtle: #D9CEBF;
  --border-focus: #A05A2C;
  --accent-primary: #A05A2C;
  --accent-hover: #7D441F;
  --accent-subtle: #F5EBE1;
  --accent-text: #82441D;
  --status-success: #43734A;
  --status-warning: #BA7D18;
  --status-error: #B03A2E;
  --shadow-page: 0 1px 3px rgba(44,36,30,0.1);
}

[data-theme="sage"] {
  --bg-app: #EBF0EC;
  --bg-surface: #DFE7E0;
  --bg-canvas: #E5ECE6;
  --bg-page: #F6F9F6;
  --text-primary: #1D2E24;
  --text-secondary: #55685B;
  --text-muted: #7E9484;
  --border-subtle: #C8D6CA;
  --border-focus: #2E6E4D;
  --accent-primary: #2E6E4D;
  --accent-hover: #225139;
  --accent-subtle: #E2EFE6;
  --accent-text: #24573D;
  --status-success: #2E6E4D;
  --status-warning: #B38600;
  --status-error: #A83232;
  --shadow-page: 0 1px 3px rgba(29,46,36,0.1);
}
```

---

## Section F: Component Change Map

| Existing Component Path | Current Responsibility | Proposed Responsibility | Scope of Change | Dependencies | Architectural Risk Level |
|---|---|---|---|---|---|
| `frontend/src/App.tsx` | App shell, renders Header, full-width Toolbar, main, StatusBar | Host global destination view (`workspace` \| `chat` \| `settings`), manage dialogs | Major refactor: remove separate outer Toolbar, integrate 2-tier layout | `useUIStore`, `Header`, `WorkspaceView`, `ChatView` | **Medium** (Core Shell) |
| `frontend/src/components/Header.tsx` | 56px dark header with Workspace & Settings buttons | 48px consolidated app header with Segmented Workspace/Chat switch, Theme toggle, Settings trigger | Redesign: adjust height, add AI Chat navigation tab, add theme selector | `useUIStore`, `useThemeStore`, `useProviderStore` | **Low** |
| `frontend/src/components/Toolbar.tsx` | 40px full-width bar above main with AI panel toggles | **Decommission / Consolidate**: Move panel toggles into Document Navigation Row and Header | Delete file; relocate actions to `DocumentTabBar` | `useUIStore`, `useContextStore` | **Low** |
| `frontend/src/components/Sidebar.tsx` | Fixed 256px filesystem tree, new file/folder, context menu | Resizable & collapsible (200px–360px), collapse toggle integration | Refactor container styling, add collapse animation, respect `isLeftSidebarOpen` | `useWorkspaceStore`, `useUIStore` | **Low** |
| `frontend/src/components/EditorWorkspace.tsx` | Document tabs + `EditorContainer` + floating save status | Document tab row (with sidebar toggle buttons) + Editor canvas wrapper | Refactor: remove absolute save status, host Google Docs toolbar | `useWorkspaceStore`, `LexicalEditorComponent` | **Medium** |
| `frontend/src/components/LexicalEditorComponent.tsx` | Lexical composer, raw `ToolbarPlugin`, content editable | Houses Google Docs toolbar plugin, centered paper canvas, selection hooks | Major toolbar redesign: replace raw buttons with grouped dropdowns and icons | Lexical commands, theme tokens | **Medium** |
| `frontend/src/components/RightPanel.tsx` | 320px sidebar with ChatContainer & ContextManifest | Context Manifest & Quick AI prompts supporting panel (collapsible) | Remove embedded full chat; streamline to Context Manifest & Quick Assist | `useContextStore`, `useUIStore` | **Low** |
| `frontend/src/components/chat/ChatContainer.tsx` | Embedded 320px chat container in RightPanel | Full-size conversational workspace stage in AI Chat destination | Adapt for wide screens; add conversation sidebar & wide composer | `useChatStore`, `useProviderStore` | **Medium** |
| `frontend/src/components/StatusBar.tsx` | 28px bottom bar with word count, char count, AI provider | 26px unified bar with live word count, char count, reading time, Ln/Col cursor, save state | Fix save status subscription, connect live cursor listener | `useWorkspaceStore`, Lexical selection | **Low** |
| `frontend/src/stores/useUIStore.ts` | *(New Store)* | Manages UI layout state: `activeDestination`, `isLeftSidebarOpen`, `isRightPanelOpen`, zoom | Create new Zustand store with `localStorage` persistence | Zustand | **Low** |
| `frontend/src/stores/useThemeStore.ts` | *(New Store)* | Manages active theme (`light` \| `dark` \| `sepia` \| `sage`), accent colors | Create new Zustand store with `localStorage` persistence | Zustand | **Low** |

---

## Section G: Phased Implementation Plan

```mermaid
flowchart TD
    P1["Phase 1: Application Shell & Layout Architecture"]
    P2["Phase 2: Editor Canvas & Google Docs Toolbar"]
    P3["Phase 3: Theme System & Design Tokens"]
    P4["Phase 4: Dedicated AI Chat Workspace Shell"]
    P5["Phase 5: Status Bar & Writing Productivity"]
    P6["Phase 6: Integration, Polish & Regression Testing"]

    P1 --> P2
    P2 --> P3
    P1 --> P4
    P3 --> P5
    P4 --> P6
    P5 --> P6
```

### Phase 1: Application Shell & Layout Architecture
- **Scope:**
  - Create `useUIStore.ts` for layout states (`activeDestination`, `isLeftSidebarOpen`, `isRightPanelOpen`).
  - Redesign `Header.tsx` (48px height, segmented destination switch: `Workspace` | `AI Chat`, settings trigger).
  - Decommission redundant outer `Toolbar.tsx`.
  - Introduce `DocumentTabBar` inside `EditorWorkspace` with left/right panel toggle buttons.
  - Implement smooth collapse/expand for `Sidebar.tsx` and `RightPanel.tsx`.
  - Validate Zero-Jump document centering during sidebar transitions.
- **Dependencies:** None.
- **Acceptance Criteria:**
  - Header is 48px; clicking `Workspace` and `AI Chat` switches views without page reload.
  - Left Sidebar collapses to 0px and re-expands cleanly; state persists.
  - Right Panel collapses to 0px and re-expands cleanly.
  - Writing area remains centered and does not abruptly jump when panels toggle.
  - Zero TypeScript or lint errors.

### Phase 2: Editor Canvas & Google Docs-Style Toolbar
- **Scope:**
  - Redesign the writing canvas: neutral desk background with centered white paper sheet (`max-w-3xl`, subtle drop shadow).
  - Remove floating absolute save/export buttons from `EditorWorkspace.tsx`; integrate export into tab row or menu.
  - Implement the Google Docs-inspired formatting toolbar in `LexicalEditorComponent.tsx`:
    - History (Undo, Redo).
    - Block Styles dropdown (Normal Text, H1, H2, H3, Blockquote, Code Block).
    - Font Family dropdown (Inter, Georgia, Garamond, JetBrains Mono).
    - Font Size selector.
    - Inline formatting (Bold, Italic, Underline, Strikethrough, Code).
    - Color picker dropdowns (Text Color, Highlight).
    - Alignment dropdown (Left, Center, Right, Justify).
    - Lists (Bullet, Numbered) and Indentation.
- **Dependencies:** Phase 1.
- **Acceptance Criteria:**
  - Toolbar fits neatly in one row on standard desktop screens (>= 1280px) with clean overflow handling.
  - All formatting commands execute reliably and reflect active selection state.
  - Markdown/Plain text export and import round-trips preserve clean formatting without corruption.

### Phase 3: Theme System & Design Tokens
- **Scope:**
  - Create `useThemeStore.ts` with `light`, `dark`, `sepia`, and `sage` palettes.
  - Configure CSS custom property tokens in `index.css`.
  - Bind theme data attribute to `document.documentElement` (`data-theme`).
  - Add theme selector dropdown in Header and Appearance tab in Settings dialog.
  - Ensure theme switching strictly updates CSS variables without modifying document AST or manuscript files.
- **Dependencies:** Phase 1, Phase 2.
- **Acceptance Criteria:**
  - Switching between all 4 themes instantly recolors header, sidebars, editor canvas, paper surface, and dialogs.
  - Text contrast meets WCAG AA standards across all themes.
  - Saving a document after switching themes produces zero changes to the underlying `.md` file.

### Phase 4: Dedicated AI Chat Workspace Shell
- **Scope:**
  - Implement the `AI Chat` destination view.
  - Left column: Conversation history sidebar (New Chat button, conversation list, delete chat).
  - Center/Right stage: Wide message thread container (`ChatContainer`) with spacious user/assistant bubbles, syntax-highlighted code blocks, and markdown tables.
  - Bottom: Full-featured composer with multiline auto-expanding textarea, context attachment badges, model picker, and send/stop buttons.
  - Preserve the "Insert as Proposal into Document" action bridging chat responses to the editor.
- **Dependencies:** Phase 1.
- **Acceptance Criteria:**
  - Navigating between Workspace and AI Chat preserves editor tabs, cursor position, and chat message history.
  - Long chat responses and code blocks read comfortably without horizontal cramping.
  - "Insert as Proposal" opens the proposal diff viewer targeting the active document buffer.

### Phase 5: Status Bar & Writing Productivity
- **Scope:**
  - Rebind `StatusBar.tsx` save state to `useWorkspaceStore`'s active tab dirty and saving status.
  - Connect live Lexical word count, character count, and calculate estimated reading time (`words / 200`).
  - Implement real-time cursor tracking (`Ln X, Col Y`) via Lexical selection listener.
  - Add zoom level selector (`90%`, `100%`, `110%`, `125%`).
  - Implement Distraction-Free Focus Mode (shortcut `F11` or toggle button).
- **Dependencies:** Phase 2, Phase 3.
- **Acceptance Criteria:**
  - Status bar displays accurate "Saving...", "Saved", and "Unsaved changes" matching disk activity.
  - Cursor line and column numbers update in real time as user types or moves the caret.
  - Word count updates immediately without performance lag or AST re-traversals.

### Phase 6: Integration, Polish & Regression Testing
- **Scope:**
  - Execute full end-to-end regression tests across all 18 existing verified milestone capabilities (M0 through M6).
  - Verify File System Access API resilience, draft recovery, and external conflict detection under all layout configurations.
  - Test keyboard navigation across all menus, toolbars, and dialogs.
  - Verify responsive behavior down to 1024px viewport width.
- **Dependencies:** Phases 1–5.
- **Acceptance Criteria:**
  - 100% passing automated unit tests (`vitest run`).
  - Zero lint warnings (`oxlint`).
  - Clean production build (`tsc -b && vite build`).

---

## Section H: Implementation Risks & Architectural Decisions

### 1. Architectural Risk Log

| Risk Description | Probability | Impact | Mitigation Strategy |
|---|---|---|---|
| **R1: Lexical Serialization Leaks**<br>Adding font family, font size, or color formatting to Lexical could produce proprietary inline HTML styles that corrupt plain Markdown files. | Medium | High | Restrict Markdown format adapter to canonical Markdown tags (headings, bold, italic, code, lists). Store cosmetic fonts/sizes as workspace display preferences or filter them out during markdown serialization in `MarkdownFormatAdapter.ts`. |
| **R2: Panel Animation Layout Thrashing**<br>CSS width transitions on sidebars could trigger continuous reflow of the Lexical editor text node layout, causing stutter. | Low | Medium | Use CSS `transform` or GPU-accelerated width transitions (`will-change: width`). Debounce Lexical selection bounding-box calculations during panel animation (200ms). |
| **R3: State Loss on Workspace Switching**<br>Switching between `Workspace` and `AI Chat` could unmount Lexical or reset editor selection and scroll position. | Medium | High | Keep `EditorWorkspace` mounted in DOM using CSS display toggling (`hidden` / `block`) or maintain active Lexical state in `useWorkspaceStore` without remounting composer. |
| **R4: Status Bar Performance Degradation**<br>Calculating line and column numbers on every keystroke in large 50,000-word manuscripts could cause typing latency. | Medium | Medium | Throttle cursor coordinate calculation to 50ms and calculate line/column using offset indexes from the active text node rather than whole-document scans. |
| **R5: Chromium API Compatibility**<br>Users on Firefox or Safari cannot use `showDirectoryPicker`. | Low | Medium | Maintain existing `BrowserNotice.tsx` and provide non-Chromium advisory without breaking Chromium-first capabilities. |

---

### 2. Explicit Architectural Decisions & Recommendations

#### Decision 1: Relocate AI Chat out of RightPanel into Top-Level Destination
- **Status:** **RECOMMENDED & ADOPTED**.
- **Rationale:** A 320px sidebar is inadequate for conversational story drafting, brainstorming, and reviewing lengthy outlines. Elevating AI Chat to a first-class top-level destination aligns with the user's explicit objective while decluttering the writing workspace.

#### Decision 2: Two-Tier Navigation instead of Four-Tier Stacking
- **Status:** **RECOMMENDED & ADOPTED**.
- **Rationale:** Eliminating the separate outer "Toolbar" recovers 40px of vertical space. Placing panel toggles into the Document Tabs row and formatting tools directly on top of the writing canvas creates an intuitive, industry-standard Google Docs experience.

#### Decision 3: Document Theme Decoupling
- **Status:** **RECOMMENDED & ADOPTED**.
- **Rationale:** The user's choice of "Warm Paper / Sepia" or "Dark" mode is strictly an application viewport preference. The document's raw files remain pure markdown / plain text, preventing vendor lock-in and file pollution.

---

## Conclusion & Next Steps

This Phase 0 Specification provides a rigorous, complete architectural foundation for the frontend evolution of **Local AI Writing Studio**. 

**No source code or configuration files have been altered during this audit.**

Upon user review and approval of this specification, implementation will commence in strict accordance with the **Phased Implementation Plan (Phases 1 through 6)**.
