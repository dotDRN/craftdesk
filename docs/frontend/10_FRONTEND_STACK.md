# Frontend Stack

Version: 1.0

---

# Overview

This document defines the frontend technologies, project structure, and development conventions for the application.

The goal is to build a scalable, maintainable, and desktop-first application with clear separation of concerns.

---

# Tech Stack

| Category | Technology |
|----------|------------|
| Language | TypeScript |
| Framework | React 19 |
| Desktop Runtime | Electron |
| Build Tool | Vite |
| Styling | Tailwind CSS |
| UI Components | shadcn/ui |
| Rich Text Editor | Lexical |
| State Management | Zustand |
| Routing | React Router |
| Icons | Lucide React |
| Forms | React Hook Form |
| Validation | Zod |
| Notifications | Sonner |
| Animations | Framer Motion |
| Local Database | SQLite |

---

# Project Structure

```
src/
│
├── assets/
├── components/
│   ├── common/
│   ├── editor/
│   ├── ai/
│   ├── sidebar/
│   ├── header/
│   ├── status-bar/
│   ├── dialogs/
│   └── ui/
│
├── hooks/
├── layouts/
├── pages/
├── services/
├── stores/
├── styles/
├── types/
├── utils/
│
├── App.tsx
└── main.tsx
```

---

# Component Structure

Each component should contain:

```
Component/

Component.tsx

index.ts

types.ts (Optional)

constants.ts (Optional)

hooks.ts (Optional)
```

---

# State Management

Use Zustand for global state.

Examples

- Current Project
- Active File
- Open Tabs
- Editor State
- AI State
- Theme
- Settings

Keep component-specific state local whenever possible.

---

# Styling

- Tailwind CSS
- shadcn/ui components
- CSS variables for theming
- Utility-first approach

Avoid custom CSS unless necessary.

---

# Routing

Application routes should represent pages or major workspaces only.

Internal navigation should rely on component state rather than excessive routing.

---

# Naming Conventions

Components

```
PascalCase
```

Hooks

```
useSomething
```

Files

```
kebab-case
```

Types

```
PascalCase
```

Constants

```
UPPER_SNAKE_CASE
```

---

# Code Guidelines

- Prefer functional components.
- Prefer composition over inheritance.
- Keep components focused on a single responsibility.
- Reuse shared UI components whenever possible.
- Avoid duplicated logic.

---

# Future Enhancements

- Plugin API
- Internationalization (i18n)
- Storybook
- E2E Testing
- Offline Update System

---

# Acceptance Checklist

- [ ] Project follows the defined folder structure.
- [ ] Tech stack matches the specification.
- [ ] Zustand manages global state.
- [ ] Components remain modular.
- [ ] Styling follows the Design System.
- [ ] Shared components are reused where applicable.