# Status Bar

Version: 1.0

---

# Overview

The Status Bar provides real-time information about the current document and application state. It remains visible at the bottom of the application and updates dynamically as users work.

---

# Layout

Position: Bottom

Height: 28px

Resizable: No

Visible: Always

---

# UI Elements

| Element | Purpose |
|----------|---------|
| Word Count | Total words in current document |
| Character Count | Total characters |
| Reading Time | Estimated reading time |
| Cursor Position | Current line and column |
| Auto Save Status | Saving status |
| Active AI Model | Current AI model |
| Zoom Level | Editor zoom percentage |

---

# Behavior

- Updates automatically.
- Reflects the active document.
- Auto Save status changes in real time.
- AI model updates immediately after switching models.

---

# Auto Save States

- Saved
- Saving...
- Error

---

# Cursor Information

Displays

```
Line 42, Column 15
```

Updates while typing.

---

# States

- Default
- Saving
- Error

---

# Dependencies

- App Shell
- Editor
- AI Workspace
- Design System

---

# Future Enhancements

- Writing Goal
- Session Timer
- Reading Level
- Document Language
- Git Status
- Sync Status

---

# Acceptance Checklist

- [ ] Status Bar is always visible.
- [ ] Word count updates automatically.
- [ ] Character count updates automatically.
- [ ] Reading time updates automatically.
- [ ] Cursor position is accurate.
- [ ] Auto Save status updates correctly.
- [ ] Active AI model displays correctly.
- [ ] Zoom level updates correctly.