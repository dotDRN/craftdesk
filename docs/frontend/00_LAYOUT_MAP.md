# Application Layout Map

Version: 1.0

## Purpose

This document provides a high-level overview of the application's UI layout and the relationship between major UI regions. Detailed behavior for each region is documented separately.

---

## Layout

+------------------------------------------------------------------------------------+
| Header                                                                             |
+------------------------------------------------------------------------------------+
| Sidebar |                    Main Workspace                     | Right Panel       |
|         |                                                       |                   |
|         |                                                       |                   |
|         |                                                       |                   |
+------------------------------------------------------------------------------------+
| Status Bar                                                                         |
+------------------------------------------------------------------------------------+

---

## Regions

| Region | Specification |
|---------|---------------|
| Header | 02_header.md |
| Sidebar | 03_sidebar.md |
| Main Workspace | 04_editor.md / 05_ai_workspace.md |
| Right Panel | 06_right_panel.md |
| Status Bar | 07_status_bar.md |

---

## Workspace Flow

```
Project
    │
    ▼
Sidebar
    │
    ▼
Main Workspace
 ├── Editor
 └── AI Workspace
    │
    ▼
Right Panel (Contextual)
```

---

## Navigation

- Header remains visible at all times.
- Sidebar manages project navigation.
- Main Workspace hosts the active tab.
- Right Panel displays contextual information.
- Status Bar provides document and application status.

---

## Notes

- Desktop-first layout.
- Panels are resizable where applicable.
- Workspace state should persist when switching tabs.
- Visual styling is defined in `09_design_system.md`.