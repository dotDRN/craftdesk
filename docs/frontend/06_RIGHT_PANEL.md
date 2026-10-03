# Right Panel

Version: 1.0

---

# Overview

The Right Panel displays contextual information related to the active workspace. Its content changes depending on whether the user is working in the Editor or the AI Workspace.

---

# Layout

Position: Right

Default Width: 320px

Resizable: Yes

Collapsible: Yes

Visible: Optional

---

# Workspace Modes

## Editor Mode

Displays document-related information.

## AI Workspace Mode

Displays AI-related information.

---

# Editor Mode

## UI Elements

| Element | Purpose |
|----------|---------|
| Document Outline | Navigate headings |
| Statistics | Document metrics |
| Document Info | Basic file information |

---

# AI Workspace Mode

## UI Elements

| Element | Purpose |
|----------|---------|
| Conversation Info | Current chat details |
| Model Information | Active AI model |
| Prompt History | Recent prompts |

---

# Behavior

- Updates automatically when the active workspace changes.
- Can be collapsed or expanded at any time.
- Width persists between sessions.
- Does not overlap the Main Workspace.

---

# States

- Hidden
- Visible
- Empty
- Loading

---

# Dependencies

- App Shell
- Editor
- AI Workspace
- Design System

---

# Future Enhancements

- Story Bible
- Characters
- Timeline
- Bookmarks
- References
- Worldbuilding
- Knowledge Graph
- Notes
- AI Memory

---

# Acceptance Checklist

- [ ] Panel is resizable.
- [ ] Panel is collapsible.
- [ ] Content changes with the active workspace.
- [ ] Width persists between sessions.
- [ ] Panel follows the Design System.