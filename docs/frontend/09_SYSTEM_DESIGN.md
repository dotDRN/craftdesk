# Design System

Version: 1.0

---

# Overview

The Design System defines the visual language and reusable UI standards for the application. All components should follow these guidelines to maintain consistency.

---

# Design Principles

- Minimal
- Clean
- Professional
- Desktop-first
- Writing-focused
- Consistent
- Accessible

---

# Color Palette

## Themes

- Dark (Default)
- Light

## UI Colors

| Token | Purpose |
|--------|---------|
| Background | Application background |
| Surface | Panels & Cards |
| Border | Dividers & Outlines |
| Primary | Primary actions |
| Secondary | Secondary actions |
| Accent | Highlights |
| Text Primary | Main text |
| Text Secondary | Muted text |
| Success | Success states |
| Warning | Warning states |
| Error | Error states |

Actual color values will be defined during implementation.

---

# Typography

## UI Font

- Inter

## Editor Fonts

- Inter
- Times New Roman
- Georgia
- JetBrains Mono

Users can change the editor font independently.

---

# Spacing

Use an 8px spacing system.

```
4
8
16
24
32
48
64
```

---

# Border Radius

Small

- Buttons
- Inputs

Medium

- Cards
- Panels

Large

- Dialogs

---

# Icons

Library

- Lucide React

Guidelines

- Simple
- Consistent
- Outline style

---

# Buttons

Types

- Primary
- Secondary
- Ghost
- Destructive

States

- Default
- Hover
- Active
- Disabled
- Loading

---

# Inputs

Components

- Text Field
- Text Area
- Search Box
- Dropdown
- Checkbox
- Toggle
- Slider

---

# Panels

Should support

- Resize
- Collapse
- Scroll
- Empty State

---

# Animations

Use subtle animations only.

Examples

- Panel transitions
- Dialog open/close
- Hover effects
- Loading indicators

Avoid unnecessary motion.

---

# Accessibility

- Keyboard accessible
- Visible focus states
- High contrast support
- Screen reader friendly

---

# Dependencies

Used by every UI component.

---

# Future Enhancements

- Custom Themes
- User-defined Accent Colors
- Density Options
- Custom Icon Packs

---

# Acceptance Checklist

- [ ] All components follow the same spacing system.
- [ ] Typography is consistent.
- [ ] Icons are consistent.
- [ ] Buttons share common styles.
- [ ] Inputs share common styles.
- [ ] Animations remain subtle.
- [ ] Accessibility guidelines are followed.