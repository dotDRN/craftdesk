# Sidebar

Version: 1.0

---

# Overview

The Sidebar is the primary navigation panel for the current project. It allows users to browse, create and manage project files and folders.

---

# Layout

Position: Left

Default Width: 260px

Resizable: Yes

Collapsible: Yes

Visible: Always (except Focus Mode)

---

# Structure

```
Project

▼ Chapters
    Chapter 1
    Chapter 2

▼ Notes
    Ideas
    Research

▼ Drafts

▼ Trash
```

Folders can be expanded or collapsed independently.

---

# UI Elements

| Element | Purpose |
|----------|---------|
| Project Name | Current project |
| Tree View | Display folders and files |
| Folder | Organize content |
| File | Open in workspace |
| Collapse Toggle | Expand or collapse folders |

---

# Supported Items

### Folders

- Chapters
- Notes
- Research
- Drafts
- Trash

### Files

- Chapter
- Note
- Rich Text Document

---

# Interactions

Click

- Open file
- Expand folder

Double Click

- Rename (optional)

Right Click

- New Chapter
- New Folder
- Rename
- Delete

Drag & Drop

- Move files
- Reorder chapters
- Move folders

---

# Behavior

- Only one project is open at a time.
- Open files appear in the Main Workspace.
- Expanded folders remain expanded after reopening the project.
- Sidebar width is remembered between sessions.

---

# States

- Default
- Hover
- Selected
- Expanded
- Collapsed
- Dragging
- Disabled

---

# Dependencies

- App Shell
- Editor
- AI Workspace
- Design System

---

# Future Enhancements

- Favorites
- Tags
- File Pinning
- Multiple Projects
- File Filters
- Custom Folder Icons

---

# Acceptance Checklist

- [ ] Sidebar is resizable.
- [ ] Sidebar is collapsible.
- [ ] Files open in the Main Workspace.
- [ ] Folders expand and collapse correctly.
- [ ] Drag & Drop works.
- [ ] Context menu functions correctly.
- [ ] Sidebar state persists between sessions.