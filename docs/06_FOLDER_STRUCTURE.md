# Folder Structure

> This document defines the physical organization of the Local AI Writing Studio codebase.

Unlike the Architecture document, which explains responsibilities and communication, this document defines **where those responsibilities live inside the repository.**

Every file added to the project should have one obvious location.

If there is uncertainty about where a file belongs, the architecture should be reconsidered before adding it.

---

# Purpose

A consistent folder structure improves:

- Readability
- Discoverability
- Scalability
- Collaboration
- Maintainability

The goal is to organize the project around **responsibilities**, not file types.

---

# Guiding Principles

## Responsibility First

Folders represent responsibilities.

Not technologies.

Good:

```
services/
analysis/
retrieval/
```

Avoid:

```
helpers/
misc/
common/
```

unless their purpose is clearly defined.

---

## Feature Independence

Each feature should reuse existing infrastructure instead of creating duplicate code.

---

## One Responsibility Per Folder

Every folder should answer one question:

> "Why does this folder exist?"

If the answer becomes

> "It contains random utilities."

the folder should be redesigned.

---

# Repository Structure

```
writing-ai/

├── backend/
├── frontend/
├── docs/
├── prompts/
├── tests/
├── scripts/
├── docker/
├── datasets/
├── experiments/
└── README.md
```

---

# Backend

The backend contains all application logic.

```
backend/

├── app/
├── api/
├── services/
├── prompts/
├── ai/
├── retrieval/
├── analysis/
├── repositories/
├── database/
├── models/
├── schemas/
├── config/
├── utils/
└── tests/
```

---

# app/

Purpose:

Application entry point.

Contains:

- FastAPI initialization
- Startup
- Shutdown
- Router registration

Should NOT contain:

- Business logic
- SQL
- AI logic

---

# api/

Purpose:

HTTP endpoints.

Contains:

- Routers
- Request handling
- Response handling

Should NOT contain:

- Prompt construction
- Database queries
- AI communication

Dependencies:

```
api

↓

services
```

---

# services/

Purpose:

Business logic.

Contains:

- RewriteService
- GrammarService
- AnalysisService
- StoryService
- HistoryService

Services coordinate the application's workflows.

Should NOT contain:

- HTTP
- SQL
- UI formatting

Dependencies:

```
services

↓

repositories

↓

prompts

↓

analysis

↓

retrieval

↓

ai
```

---

# prompts/

Purpose:

Store prompt templates.

Contains:

```
rewrite.md

grammar.md

dialogue.md

description.md

continue.md

summary.md
```

Prompt templates are version-controlled resources.

They are **not Python code.**

---

# ai/

Purpose:

Communicate with Ollama.

Responsibilities:

- Model requests
- Streaming
- Response normalization

Should NOT contain:

- Prompt creation
- Story logic
- Grammar rules

---

# retrieval/

Purpose:

Semantic retrieval.

Contains:

- Chunking
- Embeddings
- Vector Search
- Qdrant communication

Should NOT generate text.

---

# analysis/

Purpose:

Deterministic writing analysis.

Contains:

- Readability
- Passive Voice
- Statistics
- Repetition Detection

Prefer algorithms over AI whenever possible.

---

# repositories/

Purpose:

Database access.

Contains:

- StoryRepository
- CharacterRepository
- HistoryRepository
- SettingsRepository

Repositories own persistence.

They do not own business logic.

---

# database/

Purpose:

Database configuration.

Contains:

- PostgreSQL connection
- ORM configuration
- Sessions
- Migrations

No application logic belongs here.

---

# models/

Purpose:

Internal domain models.

Examples:

- Story
- Chapter
- Character
- Rewrite

These represent business concepts.

---

# schemas/

Purpose:

API validation.

Contains:

- Request models
- Response models

Implemented using Pydantic.

These models should not contain business logic.

---

# config/

Purpose:

Application configuration.

Contains:

- Settings
- Environment loading
- Constants
- Dependency configuration

---

# utils/

Purpose:

Small reusable helpers.

Examples:

- File utilities
- Formatting helpers
- Date helpers

Avoid allowing this folder to become a dumping ground.

If utilities grow large enough, they deserve their own module.

---

# Frontend

```
frontend/

app/

components/

features/

hooks/

services/

styles/

public/
```

---

# app/

Next.js routing.

Contains:

Pages and layouts only.

---

# components/

Reusable UI components.

Examples:

- Button
- Dialog
- Sidebar
- Toolbar

Components should be presentation-focused.

---

# features/

Feature-specific UI.

Examples:

```
rewrite/

grammar/

editor/

analysis/
```

This mirrors the backend feature organization.

---

# hooks/

Reusable React hooks.

Example:

```
useRewrite()

useStreaming()

useEditor()
```

---

# services/

Frontend API communication.

Responsible for calling backend endpoints.

No business logic belongs here.

---

# prompts/

Although prompts are consumed by the backend, they remain outside the source code.

Benefits:

- Easier editing
- Version control
- Prompt experimentation
- Cleaner architecture

---

# tests/

Tests mirror the application structure.

```
tests/

api/

services/

analysis/

retrieval/

repositories/
```

Finding the correct test should be straightforward.

---

# docs/

Project documentation.

Every major architectural decision should eventually be documented here.

Documentation is treated as part of the codebase.

---

# scripts/

Small developer utilities.

Examples:

- Import documents
- Rebuild embeddings
- Backup database

Scripts should remain independent from application logic.

---

# datasets/

Example writing data.

May include:

- Sample stories
- Character sheets
- Grammar examples

Never include user-sensitive content.

---

# experiments/

Prototype work.

Examples:

- Prompt experiments
- New embedding models
- AI evaluations

Nothing in this folder should be considered production-ready.

---

# Dependency Rules

Dependencies always point inward.

```
Frontend

↓

API

↓

Services

↓

Repositories

↓

Database
```

Additional services may communicate with:

```
Analysis

Retrieval

AI
```

No reverse dependencies should exist.

---

# File Placement Checklist

Before adding a file, ask:

1. What responsibility does it have?
2. Which existing folder owns that responsibility?
3. Does this duplicate another component?
4. Does it introduce a new responsibility?
5. Does the architecture need to change instead?

Every file should have a clear answer.

---

# Anti-Patterns

Avoid folders such as:

```
misc/

random/

temp/

new/

test2/

backup/

helpers/
```

unless their purpose is precisely defined.

Similarly, avoid large files that attempt to perform many unrelated tasks.

---

# Future Growth

As the project grows, new folders should only be introduced when they represent genuinely new responsibilities.

Examples:

```
memory/

timeline/

plugins/
```

New responsibilities justify new folders.

New files do not.

---

# Summary

The folder structure reflects the application's architecture.

Folders represent responsibilities rather than technologies.

Maintaining clear boundaries between folders makes the project easier to understand, easier to navigate, and easier to extend throughout its lifetime.