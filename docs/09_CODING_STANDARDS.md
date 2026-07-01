# Coding Standards

---

# General

- Prefer readability over cleverness.
- Write self-explanatory code.
- Keep functions small.
- Keep classes focused.
- Avoid premature optimization.

---

# Naming

Classes

```
RewriteService
StoryRepository
PromptBuilder
```

Functions

```
rewrite_text()
build_prompt()
search_context()
```

Variables

```
story
chapter
paragraph
response
```

Constants

```
MAX_CONTEXT_SIZE
DEFAULT_MODEL
```

---

# Services

Services contain business logic.

Services should never:

- execute SQL
- build HTTP responses
- contain UI logic

---

# Routes

Routes should:

- validate requests
- call services
- return responses

Nothing more.

---

# Repositories

Repositories:

- read/write data
- contain persistence only

Never contain business logic.

---

# Prompts

- Store in Markdown
- Never hardcode inside Python
- Version important prompts

---

# Logging

Log:

- startup
- shutdown
- AI requests
- errors
- warnings

Never log sensitive data.

---

# Testing

Every major feature should have:

- Unit tests
- Integration tests

Bug fixes should include tests.

---

# Git

Commits should be small.

Examples:

```
Add RewriteService

Fix prompt variables

Implement streaming
```

Avoid:

```
Update project
```

---

# Documentation

Document:

- new architecture
- new features
- breaking changes

Keep documentation synchronized with the code.