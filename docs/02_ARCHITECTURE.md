# Architecture

Version: 2.0

> **ARCHITECTURAL CHANGE NOTICE**
> The application architecture has shifted from a database-backed document model to a local filesystem-backed workspace model. The backend no longer handles CRUD for documents. Instead, the frontend uses the File System Access API to act as a local writing IDE. Please refer to docs/ADR-001-FILESYSTEM_WORKSPACE.md for the authoritative architecture.
# Architecture

> This document describes the overall architecture of the Local AI Writing Studio.

Rather than documenting only the implementation, this document explains the reasoning behind each architectural decision, the responsibilities of every component, and how the system is expected to evolve over time.

---

# Purpose

Software architecture is not about drawing boxes and arrows.

Architecture is the process of deciding:

- how components communicate,
- where responsibilities belong,
- what should remain independent,
- how future changes can be accommodated,
- and how complexity is controlled as the project grows.

A good architecture should allow the application to grow from Version 1 to Version 10 without requiring major rewrites.

---

# Why Architecture Matters

Imagine building Version 1 as a single FastAPI route.

```python
@app.post("/rewrite")
def rewrite(text):
    prompt = ...
    result = ollama.chat(...)
    return result
```

For a weekend project this is perfectly acceptable.

But eventually we want:

- Grammar checking
- Multiple AI models
- Prompt templates
- Story memory
- Character retrieval
- Timeline analysis
- RAG
- Evaluation
- Streaming
- Multiple editor tools
- Plugins
- User preferences

If everything lives inside one route, the project becomes increasingly difficult to understand and maintain.

Architecture exists to prevent this problem.

---

# Architectural Goals

This project optimizes for the following qualities.

## 1. Maintainability

New features should be added with minimal modification to existing code.

Adding a "Dialogue Improver" should not require rewriting the grammar system.

---

## 2. Modularity

Each component should have one clear responsibility.

For example:

Prompt Builder

↓

Creates prompts.

Retriever

↓

Retrieves context.

LLM Service

↓

Communicates with Ollama.

Evaluator

↓

Scores responses.

Each component should be replaceable without affecting the others.

---

## 3. Testability

Business logic should be testable independently of FastAPI.

For example, rewriting a paragraph should be possible without running the web server.

This makes automated testing significantly easier.

---

## 4. Scalability

Although this application is initially intended for personal use, the architecture should not prevent future expansion.

Examples:

- Additional AI models
- Cloud inference
- Multiple users
- Team collaboration
- Plugin marketplace
- REST API
- Desktop application

Good architecture makes these changes evolutionary rather than revolutionary.

---

## 5. Learnability

Perhaps the most important goal.

Every architectural decision should reinforce AI engineering concepts.

The project should help answer questions such as:

- Why does a Service Layer exist?
- Why separate prompts?
- Why use dependency injection?
- Why isolate retrieval?
- Why use repositories?
- Why abstract AI providers?

The repository itself should become a learning resource.

---

# Core Philosophy

One principle guides every architectural decision.

> Every component should have one responsibility.

This is closely related to the Single Responsibility Principle (SRP).

When responsibilities are mixed together, software becomes difficult to understand and difficult to change.

---

# Layers Instead of Files

One common beginner mistake is thinking about projects in terms of files.

Instead, think in terms of layers.

Instead of asking:

"Where should this Python file go?"

Ask:

"What responsibility does this feature belong to?"

Architecture is about responsibilities rather than filenames.

---

# High-Level System

At the highest level, the application consists of several independent systems.

```text
                   User
                     │
                     ▼
              Frontend (Next.js)
                     │
                     ▼
               FastAPI Backend
                     │
         ┌───────────┼───────────┐
         │           │           │
         ▼           ▼           ▼
     Services    AI Pipeline   Analysis
         │           │           │
         └───────────┼───────────┘
                     ▼
              Infrastructure
         (Database, Qdrant, Ollama)
```

Notice that the AI model is only one part of the system.

This is intentional.

The application should never become tightly coupled to a single model.

Instead, the model is treated as another infrastructure dependency, similar to a database.

---

# The AI Is Not the Application

Many beginners build applications like this:

```text
Frontend

↓

LLM

↓

Done
```

This works for prototypes.

Professional AI applications rarely follow this pattern.

Instead:

```text
Frontend

↓

API

↓

Business Logic

↓

Prompt Builder

↓

Retriever

↓

LLM

↓

Evaluation

↓

Formatter

↓

Frontend
```

The language model becomes only one stage within a larger processing pipeline.

This approach provides several advantages:

- easier testing
- reusable prompts
- multiple models
- structured outputs
- retrieval
- evaluation
- monitoring
- logging
- caching

The application owns the workflow.

The LLM performs one specific task within that workflow.

---

# Long-Term Architectural Vision

The architecture should evolve gradually.

Version 1

Simple paragraph improvement.

↓

Version 2

Rich editor.

↓

Version 3

Writing analysis.

↓

Version 4

Retrieval-Augmented Generation.

↓

Version 5

Writing memory.

↓

Version 6

Story intelligence.

↓

Version 7

AI agents.

↓

Version 8

Complete writing ecosystem.

Each version should build upon the previous one without requiring major architectural changes.

This is one of the primary indicators of a good architecture.

---

# Architecture Is About Decisions

One of the biggest misconceptions is that architecture means diagrams.

It does not.

Architecture is the collection of important decisions made throughout the project.

Examples include:

- Why FastAPI instead of Flask?
- Why Qdrant instead of pgvector?
- Why prompt templates?
- Why Ollama instead of direct Transformers?
- Why services instead of fat routes?
- Why modular AI tools?
- Why evaluation after generation?
- Why dependency injection?

Every one of these decisions should be documented and justified.

Future contributors—including future versions of yourself—should understand not only what was built, but why it was built that way.

# Part 2 — System Overview

This section describes every major subsystem in the application and how they interact.

The purpose is not to define implementation details, but to establish clear boundaries between components.

A well-designed system allows each subsystem to evolve independently without affecting unrelated parts of the application.

---

# Architectural Style

The application follows a layered architecture inspired by Clean Architecture and Domain-Driven Design (DDD).

It is intentionally simpler than full enterprise implementations while retaining the same principles.

The project is divided into independent layers.

```text
Presentation Layer
        │
        ▼
Application Layer
        │
        ▼
AI Layer
        │
        ▼
Infrastructure Layer
```

Each layer has clearly defined responsibilities.

Communication always flows downward.

Lower layers should never depend on higher layers.

---

# Why Layered Architecture?

Without layers:

```text
Frontend
    │
    ▼
FastAPI Route
    │
    ▼
Ollama
```

Initially this appears simple.

However, once features like grammar checking, RAG, prompt templates, evaluation, logging, user preferences, and multiple AI models are added, every route becomes increasingly complex.

Eventually one route performs:

- validation
- prompt construction
- retrieval
- AI communication
- formatting
- logging
- evaluation

This violates the Single Responsibility Principle.

Instead we divide responsibilities into independent components.

---

# Complete System

```text
                          User
                            │
                            ▼
                 ┌────────────────────┐
                 │    Next.js Client   │
                 └────────────────────┘
                            │
                            ▼
                 ┌────────────────────┐
                 │      FastAPI        │
                 │   Presentation API  │
                 └────────────────────┘
                            │
                            ▼
                 ┌────────────────────┐
                 │ Application Services│
                 └────────────────────┘
                            │
      ┌──────────────┬──────────────┬──────────────┐
      ▼              ▼              ▼
 Prompt Engine   Analysis Engine   Retrieval Engine
      │              │              │
      └──────────────┼──────────────┘
                     ▼
             AI Provider Layer
                     │
             (Ollama / Future APIs)
                     │
                     ▼
                Language Models
                     │
                     ▼
             Response Evaluation
                     │
                     ▼
              Response Formatter
                     │
                     ▼
                  Frontend
```

This diagram intentionally separates **business logic** from **AI logic**.

The AI model should never become the center of the application.

Instead, it becomes one service among many.

---

# Major Components

The application consists of several independent subsystems.

Each subsystem owns one responsibility.

---

## 1. Frontend

Responsibilities:

- Rich text editor
- User interaction
- Settings
- History
- Diff viewer
- Prompt selection
- Streaming display

The frontend should contain almost no AI logic.

Its purpose is presentation.

---

## 2. API Layer

Responsibilities:

- Receive HTTP requests
- Validate data
- Authentication (future)
- Return responses
- Stream AI output

The API layer should **never** contain business logic.

Bad example:

```python
@app.post("/rewrite")
def rewrite():
    # build prompt
    # call qdrant
    # call ollama
    # evaluate
    # save database
```

Good example:

```python
@app.post("/rewrite")
def rewrite(request):
    return rewrite_service.execute(request)
```

Routes should remain extremely small.

---

## 3. Application Services

This is the heart of the backend.

Every feature becomes a service.

Examples:

```text
GrammarService

RewriteService

DialogueService

AnalysisService

StoryService

MemoryService

PromptService
```

Services coordinate work.

They do not perform every task themselves.

For example:

RewriteService

↓

Prompt Builder

↓

Retriever

↓

LLM

↓

Evaluator

↓

Formatter

↓

Return

---

## 4. Prompt Engine

The Prompt Engine is responsible for constructing prompts.

It should never communicate directly with users.

Instead, it receives structured information.

Example:

```text
Operation

Grammar Improvement

+

Retrieved Context

+

Writing Style

+

User Settings

↓

Prompt
```

Separating prompt construction provides several advantages:

- reusable prompts
- versioning
- easier testing
- prompt experimentation
- model independence

---

## 5. Retrieval Engine

The Retrieval Engine manages contextual knowledge.

It knows how to retrieve:

- previous chapters
- character profiles
- writing style guides
- world information
- reference documents

Importantly:

It does **not** generate text.

Its only responsibility is finding relevant information.

---

## 6. Analysis Engine

The Analysis Engine performs deterministic analysis.

Unlike the LLM, it uses algorithms and NLP libraries.

Examples:

- readability
- passive voice
- repeated words
- sentence length
- dialogue percentage
- paragraph statistics

This makes analysis:

- faster
- cheaper
- deterministic
- easier to test

---

## 7. AI Provider Layer

This layer abstracts language models.

Instead of directly calling Ollama everywhere:

```python
ollama.chat(...)
```

Everything communicates through an AI Provider.

Example:

```text
RewriteService

↓

AIProvider

↓

Ollama
```

Later we could replace Ollama with:

- OpenAI
- Anthropic
- LM Studio
- llama.cpp
- vLLM

without modifying business logic.

This abstraction protects the rest of the application from infrastructure changes.

---

## 8. Response Evaluation

Generating text is not the final step.

The response should be evaluated.

Examples:

- Did grammar improve?
- Was tone preserved?
- Were unnecessary changes introduced?
- Is formatting correct?

Future versions may use another LLM to critique the generated output before returning it.

---

## 9. Infrastructure Layer

Infrastructure includes:

- PostgreSQL
- Qdrant
- Ollama
- File Storage
- Logging
- Configuration
- Docker

Infrastructure should remain isolated.

Business logic should never know implementation details.

For example:

Business Logic

↓

Repository

↓

PostgreSQL

NOT

Business Logic

↓

SQL Query

Keeping infrastructure separate makes future migration much easier.

---

# Communication Rules

The following rules apply throughout the project.

## Rule 1

Presentation never talks directly to infrastructure.

Bad:

Frontend

↓

Qdrant

Good:

Frontend

↓

API

↓

Services

↓

Retriever

↓

Qdrant

---

## Rule 2

Services communicate through interfaces.

Avoid hardcoded dependencies whenever practical.

---

## Rule 3

Each component owns one responsibility.

If a component starts doing unrelated work, split it.

---

## Rule 4

Prompt templates are data.

They are not business logic.

Store them separately from Python code.

---

## Rule 5

AI providers are interchangeable.

The rest of the application should not care whether responses come from:

- Qwen
- Gemma
- GPT
- Claude
- DeepSeek

Only the AI Provider should know.

---

# Dependency Direction

Dependencies always point inward.

```text
Frontend

↓

API

↓

Services

↓

Domain Logic

↓

Interfaces

↓

Infrastructure
```

The domain should remain independent.

Everything else supports it.

---

# Summary

At this point we have identified the major building blocks of the application.

In the next section we will zoom in further and follow a single request from the moment the user clicks **"Improve Paragraph"** until the final response appears on the screen.

That request lifecycle will become the foundation for nearly every feature implemented in the project.

# Part 3 — Request Lifecycle

One of the most valuable ways to understand an application is to follow a single request from beginning to end.

Rather than thinking in terms of files or classes, think in terms of data flowing through a pipeline.

This section follows the complete lifecycle of a request after a user clicks **"Improve Paragraph."**

Understanding this lifecycle makes almost every other architectural decision easier to understand.

---

# The Complete Journey

```text
                 User
                  │
                  ▼
          Rich Text Editor
                  │
                  ▼
         FastAPI HTTP Endpoint
                  │
                  ▼
          Request Validation
                  │
                  ▼
          Rewrite Service
                  │
                  ▼
      ┌───────────┼────────────┐
      ▼           ▼            ▼
 Prompt Builder Retrieval Analysis
      │           │            │
      └───────────┼────────────┘
                  ▼
          Context Assembly
                  │
                  ▼
           AI Provider Layer
                  │
                  ▼
             Ollama / LLM
                  │
                  ▼
        Response Evaluation
                  │
                  ▼
         Response Formatter
                  │
                  ▼
         Streaming Response
                  │
                  ▼
             Frontend UI
```

Notice something important.

The LLM appears almost in the middle.

It is **not** the application.

It is one stage within a much larger workflow.

---

# Stage 1 — User Interaction

Everything begins with the editor.

Example:

```text
The castle was very old.
```

The user highlights the paragraph.

Clicks

```
Improve Description
```

The frontend should only collect information.

Example payload:

```json
{
  "operation": "description",
  "text": "The castle was very old.",
  "story_id": "...",
  "chapter_id": "...",
  "selection_start": 0,
  "selection_end": 24
}
```

Notice:

The frontend doesn't build prompts.

The frontend doesn't call Ollama.

The frontend doesn't retrieve memories.

Its responsibility is presentation.

---

# Stage 2 — Request Validation

FastAPI receives the request.

Before AI is involved, we validate.

Examples:

✓ Required fields

✓ Maximum text length

✓ Invalid request types

✓ Unsupported operations

✓ Empty input

This protects the application from invalid requests.

Bad requests should never reach the AI layer.

---

# Stage 3 — Service Selection

The endpoint determines which service owns the request.

Example:

```text
Grammar

↓

GrammarService

Dialogue

↓

DialogueService

Description

↓

DescriptionService

Rewrite

↓

RewriteService
```

Every service owns exactly one feature.

This prevents enormous "god classes."

---

# Stage 4 — Context Collection

The selected service now gathers everything required.

Possible sources include:

- User preferences
- Character database
- Story database
- Writing style
- Previous chapters
- Prompt template
- Retrieved documents

None of these are generated by the LLM.

They already exist.

The service simply collects them.

---

# Stage 5 — Retrieval (Optional)

Some requests require no external context.

Grammar correction usually doesn't.

Story consistency does.

Suppose the user asks:

```
Improve John's dialogue.
```

The system retrieves:

```text
Character

↓

John

Personality

↓

Reserved

Vocabulary

↓

Formal

Relationships

↓

Emily

Speech Pattern

↓

Short Sentences
```

Now the AI has context before generation.

Without retrieval:

The model guesses.

With retrieval:

The model reasons using actual project knowledge.

---

# Stage 6 — Prompt Construction

This is one of the most important stages.

Never construct prompts inside services.

Instead:

```
Rewrite Service

↓

Prompt Builder

↓

Prompt
```

The Prompt Builder combines:

- system instructions
- retrieved context
- writing style
- user request
- formatting rules

Result:

A complete prompt.

Prompt construction should be deterministic.

Two identical inputs should produce identical prompts.

---

# Stage 7 — AI Generation

Only now do we call the language model.

```
Prompt

↓

AI Provider

↓

Ollama

↓

Qwen

↓

Generated Text
```

Notice how much work happened before the LLM was involved.

Professional AI systems spend significant effort preparing high-quality inputs.

Better input generally produces better output.

---

# Stage 8 — Post Processing

Generation is not the end.

The response may require additional work.

Examples:

- Markdown cleanup
- Remove unwanted prefixes
- Validate JSON
- Normalize whitespace
- Restore formatting

This stage ensures consistency regardless of model behavior.

---

# Stage 9 — Evaluation

Future versions should evaluate responses.

Possible checks include:

Grammar Score

↓

Readability

↓

Similarity

↓

Tone Preservation

↓

Formatting

↓

Safety

Evaluation answers questions such as:

Did the rewrite actually improve the paragraph?

Was unnecessary information introduced?

Was the author's voice preserved?

Evaluation allows continuous improvement.

---

# Stage 10 — Response Formatting

Different operations return different data.

Grammar:

```json
{
  "corrected_text": "...",
  "changes": [...]
}
```

Rewrite:

```json
{
  "original": "...",
  "rewritten": "...",
  "explanation": "..."
}
```

Analysis:

```json
{
  "score": 82,
  "passive_voice": 2,
  "sentence_length": 17
}
```

The frontend receives structured data instead of raw model output.

---

# Stage 11 — Streaming

Long generations should stream.

Instead of waiting:

```
████████████

↓

Done
```

The frontend receives tokens continuously.

Advantages:

- Faster perceived performance
- Better user experience
- Ability to cancel
- Live editing

Streaming should become the default for generation tasks.

---

# Stage 12 — History

Future versions should save requests.

Example:

```
Original

↓

Prompt Version

↓

Retrieved Documents

↓

Model

↓

Output

↓

Evaluation

↓

Timestamp
```

This provides:

- undo
- history
- debugging
- prompt comparison
- model comparison

Many commercial AI products maintain similar histories for reproducibility and quality analysis.

---

# Why This Pipeline Matters

Imagine adding a new feature.

```
Improve Horror Atmosphere
```

Do we need:

- new API?

No.

- new AI provider?

No.

- new retrieval system?

No.

Only:

```
HorrorService

↓

Prompt Template
```

Everything else already exists.

This is one hallmark of a good architecture:

New features reuse existing infrastructure.

---

# Common Beginner Architecture

```
Route

↓

Prompt

↓

Ollama

↓

Return
```

Works for prototypes.

Poor for large applications.

---

# Professional Architecture

```
Route

↓

Service

↓

Retriever

↓

Prompt Builder

↓

AI Provider

↓

Evaluator

↓

Formatter

↓

Response
```

Each stage owns one responsibility.

This makes the application:

- easier to understand
- easier to test
- easier to replace
- easier to extend

---

# Design Patterns Used

Several design patterns naturally emerge.

## Service Layer

Coordinates business logic.

---

## Builder Pattern

Constructs prompts.

---

## Strategy Pattern

Different rewrite strategies.

Grammar

Description

Dialogue

Summary

---

## Repository Pattern

Accesses databases.

---

## Adapter Pattern

Wraps Ollama.

Future adapters can wrap:

- OpenAI
- Anthropic
- llama.cpp
- vLLM

without changing business logic.

---

## Pipeline Pattern

The request flows through independent stages.

Each stage performs one operation before passing control to the next.

Many production AI systems use some variation of this pattern.

---

# Summary

Every request should flow through a predictable, modular pipeline.

The application—not the LLM—owns the workflow.

The language model performs one specialized task within a larger architecture that includes validation, retrieval, prompt construction, evaluation, formatting, and persistence.

Keeping these responsibilities separate makes the system easier to maintain, extend, and reason about as it grows.

# Part 4 — Backend Architecture

The backend is responsible for orchestrating the entire AI application.

It is important to understand that the backend is **not** the AI.

The backend coordinates many independent systems, including prompt construction, retrieval, NLP analysis, persistence, AI inference, and response formatting.

The backend owns the workflow.

The AI performs one step within that workflow.

---

# Backend Philosophy

The backend should follow several core principles.

## 1. Small Components

Every module should have one responsibility.

Avoid creating classes that perform many unrelated tasks.

Good:

GrammarService

RewriteService

PromptBuilder

Retriever

Evaluator

Bad:

AIService

that contains

- grammar
- rewriting
- retrieval
- prompts
- evaluation
- logging

Large classes quickly become difficult to maintain.

---

## 2. Business Logic Lives in Services

FastAPI routes should remain extremely small.

Bad

```
Route

↓

Build Prompt

↓

Retrieve Context

↓

Call Ollama

↓

Format Response

↓

Save History
```

Good

```
Route

↓

RewriteService.execute()
```

Routes should only:

- validate requests
- call a service
- return a response

Nothing more.

---

## 3. Infrastructure Should Be Replaceable

The backend should never assume:

- Ollama
- PostgreSQL
- Qdrant

will always exist.

Instead, business logic communicates through interfaces.

Example

```
Rewrite Service

↓

AI Provider Interface

↓

Ollama Provider
```

Later we could replace

Ollama

with

OpenAI

without modifying RewriteService.

---

# High-Level Backend Structure

```
backend/

├── app/
│
├── api/
│
├── core/
│
├── services/
│
├── prompts/
│
├── ai/
│
├── retrieval/
│
├── analysis/
│
├── repositories/
│
├── models/
│
├── schemas/
│
├── database/
│
├── evaluation/
│
├── utils/
│
└── tests/
```

Every folder exists for a specific reason.

---

# app/

This is the application entry point.

Responsibilities:

- create FastAPI instance
- load configuration
- register routers
- startup events
- shutdown events

Example

```
main.py

↓

FastAPI()

↓

Include Routers

↓

Run
```

Nothing else belongs here.

---

# api/

Contains HTTP endpoints.

Example

```
rewrite.py

grammar.py

analysis.py

memory.py

stories.py
```

Each endpoint should contain almost no business logic.

Think of routes as translators between HTTP and Python.

---

# core/

Contains application-wide configuration.

Examples

- settings
- dependency injection
- logging
- constants
- middleware
- authentication (future)

Anything shared across the application belongs here.

---

# services/

This is the heart of the backend.

Every feature becomes a service.

Example

```
RewriteService

GrammarService

DialogueService

StoryService

MemoryService

AnalysisService

PromptService
```

Services coordinate work.

They don't own infrastructure.

They don't own databases.

They orchestrate.

---

# prompts/

One of the most important folders.

Contains prompt templates.

Example

```
rewrite.md

grammar.md

dialogue.md

descriptive.md

continue.md

summary.md

critique.md
```

Notice

Markdown

not Python.

Prompts are data.

Treat them like configuration.

Benefits

- easier editing
- version control
- experimentation
- A/B testing
- non-programmers can improve prompts

---

# ai/

Responsible for AI providers.

Example

```
BaseProvider

↓

OllamaProvider

↓

Future:

OpenAIProvider

AnthropicProvider

LMStudioProvider
```

Business logic never communicates directly with Ollama.

Everything goes through this abstraction.

---

# retrieval/

Everything related to RAG.

Examples

```
Chunker

Embedder

Retriever

Indexer

Document Loader

Metadata Filter

Ranking
```

This folder knows everything about retrieving knowledge.

It knows nothing about grammar.

---

# analysis/

Contains deterministic NLP.

Examples

```
Grammar Statistics

Readability

Passive Voice

Sentence Length

Dialogue Ratio

Description Ratio
```

This layer should use

- spaCy
- LanguageTool
- textstat

instead of LLMs whenever possible.

Rule:

Prefer deterministic algorithms before AI.

---

# repositories/

Repositories communicate with databases.

Example

```
StoryRepository

CharacterRepository

PromptRepository

HistoryRepository
```

Business logic never executes SQL.

Instead

```
RewriteService

↓

StoryRepository

↓

PostgreSQL
```

This separation makes changing databases significantly easier.

---

# models/

Contains internal domain models.

Examples

```
Story

Character

Prompt

Chapter

Analysis

History
```

These represent business concepts.

Not HTTP.

Not SQL.

---

# schemas/

Contains API models.

Examples

```
RewriteRequest

RewriteResponse

GrammarRequest

AnalysisResponse
```

These are Pydantic models.

Used for

- validation
- serialization
- documentation

---

# database/

Responsible for

- database connection
- sessions
- migrations
- ORM configuration

No business logic belongs here.

---

# evaluation/

Future AI evaluation.

Examples

```
Quality Score

Prompt Benchmark

Model Comparison

Regression Testing

Automatic Critique
```

Initially this folder may remain small.

Later it becomes increasingly important.

---

# utils/

Shared helper functions.

Examples

```
File Utilities

Text Utilities

Date Utilities

Formatting

Hashing
```

Avoid turning utils into a dumping ground.

If utilities become large enough,

they deserve their own module.

---

# tests/

Tests should mirror the application.

Example

```
tests/

api/

services/

retrieval/

analysis/

repositories/

evaluation/
```

The testing structure should closely resemble the source tree.

---

# Dependency Flow

Dependencies always move downward.

```
API

↓

Services

↓

Repositories

↓

Infrastructure
```

Never reverse this direction.

Repositories should never call services.

Services should never call routes.

Routes should never call SQL.

Maintaining one-way dependencies keeps the architecture understandable.

---

# Service Collaboration

Suppose the user requests

Improve Dialogue

The flow becomes

```
Dialogue Route

↓

Dialogue Service

↓

Prompt Builder

↓

Retriever

↓

AI Provider

↓

Evaluator

↓

Response
```

Notice

DialogueService

doesn't perform every task itself.

It coordinates specialists.

---

# Why Not One AIService?

Many beginners create

```
AIService
```

containing

- rewrite
- grammar
- prompts
- embeddings
- retrieval
- memory
- evaluation

Eventually this file grows to thousands of lines.

Instead

many small services

↓

one responsibility each

↓

easy to understand

↓

easy to test

↓

easy to replace

---

# Future Growth

This architecture allows new features to be added with minimal disruption.

Adding

Scene Analysis

requires

```
SceneService

+

scene.md

+

Route
```

Everything else already exists.

This reuse is one of the strongest indicators of good software architecture.

---

# Common Beginner Mistakes

## Fat Routes

Routes contain all logic.

Avoid this.

---

## Massive Services

One service does everything.

Avoid this.

---

## Hardcoded Prompts

Prompts inside Python strings.

Avoid this.

---

## Direct Database Access

Services execute SQL.

Avoid this.

---

## Direct Ollama Calls

Business logic imports Ollama everywhere.

Avoid this.

Always communicate through the AI Provider layer.

---

# Industry Perspective

Most modern AI products—including AI coding assistants, document editors, and chat applications—follow a variation of this architecture.

While the names of folders and layers differ, the underlying ideas are remarkably consistent:

- Thin API layer
- Service-oriented business logic
- Isolated AI providers
- Retrieval as a separate subsystem
- Dedicated prompt management
- Independent infrastructure
- Clear dependency boundaries

Our goal is not to copy a particular framework but to understand the principles that make these architectures scalable and maintainable.

# Part 5 — AI Layer

The AI Layer is responsible for all communication with language models.

It acts as an abstraction between the application's business logic and the underlying AI providers.

The rest of the application should never know:

- which model is being used,
- where the model is running,
- what API format it expects,
- or how responses are streamed.

This separation makes the system flexible, maintainable, and future-proof.

---

# Why an AI Layer Exists

A common beginner implementation looks like this.

```python
response = ollama.chat(...)
```

Now imagine later switching to:

- OpenAI
- Claude
- Gemini
- LM Studio
- llama.cpp
- vLLM

Every file importing Ollama now needs to change.

The application becomes tightly coupled to one provider.

Instead, the business logic should communicate with an interface.

```
Rewrite Service

↓

AI Provider

↓

Ollama
```

Later:

```
Rewrite Service

↓

AI Provider

↓

OpenAI
```

Only one implementation changes.

Everything else continues working.

---

# The AI Layer Is Infrastructure

One of the most important architectural ideas in this project is:

> The language model is infrastructure.

It is not business logic.

Just as the application does not care whether data comes from PostgreSQL or MySQL, it should not care whether text comes from Qwen or GPT-4.

Business logic asks for capabilities.

Infrastructure provides implementations.

---

# Responsibilities

The AI Layer should own:

- Model communication
- Streaming
- Structured outputs
- Retry logic
- Timeouts
- Provider configuration
- Token counting
- Model parameters
- Error handling
- Response normalization

It should **not** own:

- Grammar logic
- Story logic
- Prompt creation
- Retrieval
- Business rules

---

# High-Level Design

```
Application Services

↓

AI Provider Interface

↓

Provider Implementation

↓

Model Runtime

↓

Language Model
```

Everything above the interface remains unchanged regardless of the provider.

---

# AI Provider Interface

Every provider should expose the same capabilities.

Example responsibilities:

- generate()
- stream()
- embeddings()
- health_check()

Business logic depends on these capabilities rather than provider-specific APIs.

This is an application of the Dependency Inversion Principle.

---

# Provider Implementations

Each provider knows how to communicate with a specific runtime.

Examples:

```
BaseProvider

↓

OllamaProvider

↓

Future

OpenAIProvider

AnthropicProvider

GeminiProvider

LMStudioProvider

LlamaCppProvider
```

Every provider translates a common internal request into the format expected by its API.

---

# Why This Matters

Imagine adding cloud support.

Without abstraction:

Every service imports OpenAI.

Every service changes.

With abstraction:

Only one provider changes.

This dramatically reduces maintenance.

---

# Model Configuration

Model settings should never be scattered throughout the application.

Avoid:

```python
temperature = 0.7
```

inside business logic.

Instead:

```
Model Profile

↓

Temperature

↓

Top P

↓

Context Window

↓

Max Tokens

↓

Seed

↓

Stop Tokens
```

Every operation should load a configuration profile.

For example:

Grammar

↓

Low temperature

Creative Rewrite

↓

Higher temperature

Critique

↓

Reasoning-focused configuration

Each task may require different generation settings.

---

# Prompt Independence

Prompts should never depend on specific models.

Avoid writing prompts like:

> "Because you are Qwen..."

Instead write prompts that describe behavior.

Example:

```
You are an experienced fiction editor.
```

This allows providers to be swapped without rewriting prompts.

---

# Streaming Architecture

Generation should support two modes.

## Standard

```
Prompt

↓

Model

↓

Complete Response
```

Suitable for short operations.

---

## Streaming

```
Prompt

↓

Token

↓

Token

↓

Token

↓

Frontend
```

Streaming improves perceived performance and user experience.

The AI Layer should hide provider-specific streaming implementations.

Business logic simply requests a stream.

---

# Structured Output

Language models often return inconsistent formatting.

The AI Layer should normalize responses.

Example:

Raw response

↓

Validation

↓

Normalization

↓

Structured object

↓

Business logic

Whenever possible, downstream services should receive structured data rather than raw text.

---

# Error Handling

The AI Layer should isolate model failures.

Possible issues include:

- timeout
- model unavailable
- malformed output
- context overflow
- connection failure
- provider errors

Business logic should receive meaningful application-level exceptions rather than provider-specific errors.

---

# Model Routing

Future versions may use different models for different tasks.

Example:

Grammar

↓

Small fast model

Dialogue

↓

Creative model

Planning

↓

Reasoning model

Embeddings

↓

Embedding model

The application chooses the model.

The user does not need to know which model performed the task.

---

# Context Windows

Every model has limits.

The AI Layer should understand:

- maximum context
- available memory
- truncation strategy

Services should not implement token management.

This belongs entirely within the AI Layer.

---

# Conversation Management

Although this project focuses on writing rather than chat, some operations require maintaining context.

Examples:

Continue Writing

↓

Previous Paragraphs

Story Discussion

↓

Conversation History

The AI Layer should provide optional conversation support without forcing every operation into a chat paradigm.

---

# Caching

Future versions may cache responses.

Example:

Identical prompt

↓

Identical settings

↓

Cached response

Benefits:

- lower latency
- reduced inference time
- deterministic repeated operations

Caching policies belong in the AI Layer.

---

# Logging

Every AI request should be observable.

Useful information includes:

- model
- duration
- token usage
- prompt version
- response length
- success/failure

This information is invaluable when debugging prompt quality or measuring performance.

---

# Design Patterns

Several design patterns naturally fit this layer.

## Adapter Pattern

Each provider adapts its native API into a common interface.

---

## Strategy Pattern

Different providers implement different generation strategies.

---

## Factory Pattern

Responsible for creating provider instances.

---

## Facade Pattern

The AI Layer presents one simplified interface to the rest of the application.

---

# Common Beginner Mistakes

## Importing Ollama Everywhere

Creates tight coupling.

Avoid.

---

## Hardcoding Parameters

Temperature values scattered across files become impossible to manage.

---

## Mixing Prompt Logic with Provider Logic

Prompt creation belongs to the Prompt Engine.

Provider communication belongs to the AI Layer.

Keep them separate.

---

## Assuming One Model

Applications should be designed to support multiple providers from the beginning.

Even if only one is used initially.

---

# Industry Perspective

Modern AI products rarely communicate directly with a single model throughout the codebase.

Instead, they build an abstraction layer that isolates provider-specific behavior.

This enables:

- provider switching
- model experimentation
- routing
- fallback strategies
- monitoring
- A/B testing
- gradual migrations

The AI Layer is therefore not merely a convenience—it is a foundational architectural component that allows the application to evolve without repeatedly rewriting business logic.

# Part 6 — Feature Architecture

Describe the standard structure that every feature follows.

Explain that every feature is composed of multiple collaborating components rather than a single file.

Example:

Grammar Feature

Route
↓

Service
↓

Prompt Template
↓

Schema
↓

Analysis (Optional)
↓

AI Layer
↓

Response Formatter
↓

Frontend

Responsibilities:

- Route receives HTTP requests.
- Service coordinates the workflow.
- Prompt template defines AI behavior.
- Schemas validate input/output.
- Analysis performs deterministic processing when applicable.
- AI Layer generates text.
- Formatter prepares structured responses.

Every future feature should follow this same architecture.

Examples:

- Grammar
- Rewrite
- Dialogue
- Continue Writing
- Story Analysis
- Character Analysis

Adding a new feature should require creating only the components specific to that feature while reusing existing infrastructure.

# Part 7 — Folder Relationships

The folders are not isolated.

They collaborate according to well-defined dependency rules.

Example:

api/

↓

services/

↓

repositories/

↓

database/

Another example:

services/

↓

prompts/

↓

ai/

↓

formatter/

The dependency direction should always remain one-way.

Rules:

- Routes call Services.
- Services call Repositories.
- Services use Prompt Templates.
- Services communicate with AI.
- AI never communicates directly with Routes.
- Repositories never know about Prompts.
- Prompts never access databases.

# Part 8 — Application Startup

Describe what happens when the application starts.

Typical startup sequence:

Load configuration

↓

Initialize logging

↓

Connect PostgreSQL

↓

Connect Qdrant

↓

Verify Ollama availability

↓

Load Prompt Templates

↓

Initialize Services

↓

Register API Routes

↓

Start FastAPI

Every startup task should fail fast.

If a required dependency is unavailable, the application should stop rather than running in a partially initialized state.

# Part 9 — Component Ownership

Every important object has one owner.

Examples:

RewriteService

Owns:

- Rewrite workflow
- Rewrite orchestration

Does NOT own:

- Prompt files
- Database
- Ollama communication

Prompt Builder

Owns:

- Prompt loading
- Prompt variables
- Prompt assembly

Retriever

Owns:

- Semantic search
- Context retrieval
- Metadata filtering

Database Layer

Owns:

- Persistence
- Queries
- Transactions

Clear ownership prevents duplicated logic and keeps responsibilities well-defined.

# Part 10 — Architecture Rules

The following rules should never be violated.

Routes

- Never contain business logic.
- Never communicate directly with Ollama.
- Never execute SQL.

Services

- Coordinate workflows.
- Never return HTTP responses.
- Never perform UI formatting.

Repositories

- Only communicate with databases.
- Never call AI.
- Never load prompt templates.

Prompt Templates

- Contain instructions only.
- Never contain business logic.

Analysis

- Prefer deterministic algorithms.
- Avoid calling AI unless necessary.

AI Layer

- Generates text.
- Does not own business rules.

Frontend

- Never builds prompts.
- Never communicates directly with databases.
- Never communicates directly with Ollama.

# Part 11 — Adding New Features

Every new feature should follow the same development process.

Example:

Add "Dialogue Improver"

1. Create API Route
2. Create Service
3. Create Prompt Template
4. Create Schemas
5. Add Frontend Action
6. Write Tests
7. Register Route

No existing infrastructure should require modification.

The architecture should encourage extension rather than modification.

# Part 12 — Architecture Checklist

Before introducing a new feature, verify:

✓ Single Responsibility maintained

✓ Prompt template separated from code

✓ Route remains thin

✓ Business logic inside Services

✓ Database access through Repositories

✓ AI communication through AI Layer

✓ Tests added

✓ Documentation updated

✓ Existing features unaffected

If any answer is "No", reconsider the implementation.
