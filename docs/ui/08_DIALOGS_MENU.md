# Dialogs & Menus

Version: 1.0

---

# Overview

Dialogs and menus provide secondary actions throughout the application. They should be lightweight, consistent, keyboard-accessible, and should never interrupt the writing flow unnecessarily.

---

# Dialogs

## New Project

Purpose

- Create a new writing project.

Fields

- Project Name
- Location
- Template (Optional)

Actions

- Create
- Cancel

---

## Rename

Purpose

Rename a file or folder.

Actions

- Save
- Cancel

---

## Delete Confirmation

Purpose

Confirm deletion of a file or folder.

Actions

- Delete
- Cancel

---

## Settings

Purpose

Configure application preferences.

Categories

- General
- Editor
- AI
- Appearance
- Shortcuts
- About

---

# Context Menu

Available in

- Sidebar
- Editor
- AI Workspace

Common Actions

- Cut
- Copy
- Paste
- Rename
- Delete
- Duplicate
- AI Actions

Context-specific actions may be added.

---

# Command Palette

Shortcut

```
Ctrl + Shift + P
```

Purpose

Quickly search and execute application commands.

Examples

- Open File
- New Chapter
- Switch Workspace
- AI Rewrite
- Toggle Focus Mode
- Open Settings

---

# Toast Notifications

Purpose

Display non-blocking feedback.

Examples

- Project Saved
- AI Response Completed
- File Deleted
- Settings Updated

Position

Bottom Right

Auto-dismiss after a short duration.

---

# Behavior

- Dialogs trap keyboard focus.
- Escape closes dialogs and menus where applicable.
- Clicking outside closes menus but not confirmation dialogs.
- All actions should be keyboard accessible.

---

# States

- Open
- Closed
- Loading
- Disabled

---

# Dependencies

- App Shell
- Sidebar
- Editor
- AI Workspace
- Design System

---

# Future Enhancements

- Prompt Library
- Export Wizard
- Import Wizard
- Plugin Manager
- Workspace Manager

---

# Acceptance Checklist

- [ ] All dialogs open and close correctly.
- [ ] Context menus display appropriate actions.
- [ ] Command Palette searches commands.
- [ ] Toast notifications display correctly.
- [ ] Keyboard navigation works in all dialogs.
- [ ] Escape closes supported dialogs and menus.