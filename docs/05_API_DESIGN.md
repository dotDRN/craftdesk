# API Design

> This document defines how the frontend communicates with the backend of the Local AI Writing Studio.

The API is the communication contract between the user interface and the application logic.

It is intentionally independent of implementation details such as FastAPI decorators, routers, or database queries.

---

# Purpose

The API exists to expose the application's capabilities in a predictable and consistent manner.

It should:

- Accept requests from the frontend.
- Validate incoming data.
- Delegate work to the appropriate service.
- Return structured responses.

The API should **never contain business logic**.

---

# API Philosophy

The API follows several guiding principles.

## Thin Controllers

Routes should only:

- Receive requests
- Validate input
- Call the appropriate service
- Return the response

Business logic belongs in Services.

---

## Feature-Oriented Design

Endpoints are grouped by feature rather than database entity.

Good:

```
/rewrite
/grammar
/analysis
/story
```

Avoid exposing internal implementation details.

---

## Consistent Responses

Every endpoint should return predictable response structures.

A successful request should always contain:

- status
- data
- metadata (when applicable)

Errors should always contain:

- status
- error code
- human-readable message

---

## Stateless Requests

Each request should contain everything required to complete the operation.

The server should not depend on hidden session state for core functionality.

---

# High-Level API Flow

```text
Frontend

↓

HTTP Request

↓

FastAPI Route

↓

Validation

↓

Service

↓

Response

↓

Frontend
```

The route acts as a translator between HTTP and the application's internal services.

---

# API Modules

The API is organized around application features.

```
/rewrite

/grammar

/analysis

/story

/project

/history

/settings

/documents
```

Each module owns a specific responsibility.

---

# Rewrite Module

Purpose:

Generate improved versions of user-selected text.

Responsibilities:

- Rewrite paragraphs
- Expand text
- Condense text
- Improve descriptions
- Improve dialogue
- Continue writing

Typical Flow:

```
Frontend

↓

Rewrite API

↓

Rewrite Service

↓

Prompt Builder

↓

AI

↓

Response
```

---

# Grammar Module

Purpose:

Improve grammar while preserving meaning.

Responsibilities:

- Grammar correction
- Spelling correction
- Punctuation correction

Uses:

- LanguageTool
- AI (when necessary)

---

# Analysis Module

Purpose:

Analyze writing without modifying it.

Responsibilities:

- Readability
- Passive voice
- Statistics
- Word repetition

Unlike Rewrite, Analysis primarily relies on deterministic algorithms.

---

# Story Module

Purpose:

Manage story-related data.

Responsibilities:

- Stories
- Chapters
- Characters
- Locations
- Timeline

This module communicates primarily with PostgreSQL.

---

# History Module

Purpose:

Store and retrieve previous AI generations.

Responsibilities:

- Rewrite history
- Previous analyses
- User decisions

This enables undo, comparison, and auditing.

---

# Settings Module

Purpose:

Manage application preferences.

Examples:

- Preferred writing style
- Theme
- AI configuration
- Default prompts

---

# Document Module

Purpose:

Manage imported and exported files.

Examples:

- Markdown
- DOCX
- PDF (future)

---

# Request Lifecycle

Every API request follows the same pipeline.

```text
Request

↓

Validation

↓

Service Selection

↓

Business Logic

↓

Persistence (if required)

↓

Response

↓

Frontend
```

This consistency makes the application easier to understand and test.

---

# Response Philosophy

The backend should return structured information rather than raw model output.

For example, a rewrite operation should include:

- Original text
- Rewritten text
- Optional explanation
- Metadata

This enables richer user interfaces such as:

- Side-by-side comparison
- Diff highlighting
- Accept/Reject actions

---

# Error Handling

Errors should be predictable.

Examples include:

- Invalid request
- Missing resource
- AI unavailable
- Validation failure
- Internal error

The frontend should never need to inspect stack traces or provider-specific messages.

---

# API Versioning

The initial application uses a single version.

Future breaking changes should introduce explicit API versions rather than silently changing existing behavior.

Example:

```
/api/v1/
/api/v2/
```

---

# Security Considerations

Although the application is intended for personal use, the API should still validate:

- Request structure
- Input size
- File uploads
- Unsupported operations

Never assume frontend input is correct.

---

# Streaming

Long-running AI operations should support streaming responses.

Streaming improves perceived performance and provides immediate feedback during generation.

The frontend should treat streamed responses as first-class citizens rather than a special case.

---

# API Design Rules

1. Routes remain thin.
2. Business logic lives in Services.
3. Every endpoint owns one responsibility.
4. Responses are structured.
5. Errors are predictable.
6. Validation happens before business logic.
7. The API never communicates directly with databases.
8. The API never constructs prompts.
9. The API never communicates directly with Ollama.

---

# Future Evolution

As the application grows, new API modules should be added rather than expanding existing ones beyond their responsibility.

Examples include:

- Memory
- Search
- Timeline
- Plugins

Each new module should follow the same architectural principles defined in this document.

---

# Summary

The API is the communication boundary between the frontend and the backend.

It should remain simple, predictable, and focused on translating HTTP requests into application services.

By keeping the API thin and feature-oriented, the application remains easier to maintain, test, and extend as new capabilities are added.