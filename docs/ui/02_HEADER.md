# Header

Version: 1.0

---

# Overview

The Header is the application's global navigation bar. It provides access to project information, workspace switching, search, AI model selection, and application settings.

The Header remains visible at all times.

---

# Layout

```
+---------------------------------------------------------------------------------------------+
| Logo | Project | Editor | AI | Search | AI Model | Settings | Min | Max | Close |
+---------------------------------------------------------------------------------------------+
```

Height: **52px**

Resizable: No

Always Visible: Yes

---

# UI Elements

| Element | Purpose |
|----------|---------|
| Logo | Application branding |
| Project Name | Current project |
| Workspace Switch | Switch between Editor and AI |
| Global Search | Search chapters, notes, prompts *(Future)* |
| AI Model Selector | Active AI model |
| Settings | Open application settings |
| Window Controls | Minimize, Maximize, Close |

---

# Workspace Switch

Supports two workspaces.

- Editor
- AI Assistant

Requirements:

- Instant switching
- Preserve editor state
- Preserve AI conversation
- No reload

Keyboard Shortcut:

```
Ctrl + Tab
```

---

# Search

V1

- Placeholder only

Future

- Search chapters
- Search notes
- Search characters
- Search AI conversations
- Semantic search

---

# AI Model Selector

Displays the active AI model.

Examples:

```
Gemma 3

Qwen

Llama

Claude (Future)

GPT (Future)
```

Changing models should not restart the application.

---

# Window Controls

Desktop only.

- Minimize
- Maximize / Restore
- Close

Use native operating system behavior.

---

# States

- Default
- Hover
- Active
- Disabled

---

# Dependencies

- App Shell
- Design System
- AI Workspace

---

# Future Enhancements

- Recent Projects
- Breadcrumb Navigation
- Global Notifications
- User Profile
- Sync Status
- Quick Actions

---

# Acceptance Checklist

- [ ] Header is always visible.
- [ ] Workspace switching works.
- [ ] AI model can be changed.
- [ ] Settings open correctly.
- [ ] Native window controls function correctly.
- [ ] Header follows the Design System.