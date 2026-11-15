# App Shell

Version: 1.0

---

# Overview

The App Shell defines the overall application layout and how users navigate between different workspaces. It is responsible only for arranging visible UI regions and managing their behavior. Individual components are documented separately.

---

# Purpose

The application should feel like a modern desktop IDE designed specifically for writers.

Primary goals:

- Prioritize the writing experience.
- Keep AI one click away.
- Reduce context switching.
- Keep the interface clean and predictable.
- Support future expansion without redesigning the layout.

---

# Layout

The application uses a desktop-first three-panel layout.

```
+------------------------------------------------------------------------------------+
| Header                                                                             |
+------------------------------------------------------------------------------------+
| Sidebar |                    Main Workspace                     | Right Panel       |
|         |                                                       |                   |
|         |                                                       |                   |
|         |                                                       |                   |
|         |                                                       |                   |
|         |                                                       |                   |
|         |                                                       |                   |
+------------------------------------------------------------------------------------+
| Status Bar                                                                         |
+------------------------------------------------------------------------------------+
```

---

# Regions

| Region | Description |
|----------|-------------|
| Header | Top navigation and global controls |
| Sidebar | Project explorer and navigation |
| Main Workspace | Active working area (Editor or AI) |
| Right Panel | Contextual information panel |
| Status Bar | Document and application status |

---

# Workspace Model

The Main Workspace supports multiple tabs.

Example:

```
Editor | AI Assistant
```

Only one workspace is active at a time.

Switching workspaces should never:

- reload the project
- lose scroll position
- clear AI conversations
- close opened documents

The application should preserve state whenever possible.

---

# Workspace Types

## Editor

Used for writing and editing.

Primary workspace.

Occupies most of the available width.

---

## AI Assistant

Used for:

- Research
- Brainstorming
- Planning
- Editing discussions
- General questions

The AI workspace behaves like another editor tab rather than a separate application.

---

# Default Layout

```
Sidebar       260 px

Right Panel   320 px

Header         52 px

Status Bar     28 px

Workspace     Remaining Space
```

These values are defaults only and may be adjusted during implementation.

---

# Resizing

Sidebar

- Resizable
- Collapsible
- Remember previous width

Right Panel

- Resizable
- Collapsible
- Remember previous width

Workspace

- Automatically fills remaining space.

---

# Window Behavior

Support:

- Minimize
- Maximize
- Restore
- Fullscreen

The layout should adapt without breaking component positions.

---

# Navigation

Users should be able to navigate the application using:

- Mouse
- Keyboard
- Command Palette

No feature should require mouse-only interaction.

---

# Focus Mode

Focus Mode hides:

- Sidebar
- Right Panel
- Unnecessary controls

Only the Header, Editor and Status Bar remain visible.

Future versions may support a completely distraction-free mode.

---

# Responsive Behavior

The application targets desktop devices.

Minimum supported width:

```
1280 px
```

Recommended width:

```
1600 px+
```

Panels should resize gracefully without overlapping content.

---

# Dependencies

- Header
- Sidebar
- Editor
- AI Workspace
- Right Panel
- Status Bar
- Design System

---

# Future Enhancements

Not included in V1.

- Multiple editor splits
- Floating panels
- Dockable panels
- Multiple windows
- Custom workspace layouts
- Workspace presets

---

# Acceptance Checklist

- [ ] Header is always visible.
- [ ] Sidebar is resizable.
- [ ] Sidebar is collapsible.
- [ ] Right Panel is resizable.
- [ ] Right Panel is collapsible.
- [ ] Main Workspace supports multiple tabs.
- [ ] Editor and AI can switch without losing state.
- [ ] Layout adapts to window resizing.
- [ ] Focus Mode functions correctly.
- [ ] Keyboard navigation works across all regions.