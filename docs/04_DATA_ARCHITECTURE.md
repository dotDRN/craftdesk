# Data Architecture

Version: 2.0 (Updated: 2026-10-08)

> **ARCHITECTURAL CHANGE NOTICE**
> The application architecture has shifted from a database-backed document model to a local filesystem-backed workspace model. The user's filesystem is the authoritative source of truth for all writing content.

Unlike the Architecture document, which explains how the application is structured, this document explains **what data exists**, **where it lives**, and **how it flows** between different storage systems.

This project uses multiple persistence systems because different kinds of data have different requirements.

---

# Purpose

The writing assistant manages much more than text. It stores workspace files, application settings, AI provider configurations, prompt versions, and future semantic embeddings.

No single system is suitable for every type of data. Instead, each persistence system has a clearly defined responsibility.

---

# Data Philosophy

The project follows several principles.

## Source of Truth

Every important piece of information has exactly one authoritative owner. Derived data should never replace the original data.

---

## Filesystem vs Metadata

User-created content (documents, chapters, notes) belongs on the user's filesystem. Application metadata (configurations, settings, history) belongs in SQLite.

Never confuse these responsibilities. The application should not lock writing content inside a database.

---

## Rebuildable Data

Embeddings (future RAG) are derived data. If necessary, they should always be regenerated from the original filesystem documents. The application should never depend solely on vector storage.

---

# Persistence Overview

The application uses three persistence systems:

`	ext
                    Local AI Writing Studio
                           |
        +------------------+------------------+
        |                  |                  |
   Filesystem           SQLite            IndexedDB
        |                  |                  |
  User Content        App Metadata    Session Persistence
`

Each system complements the others.

---

# Filesystem (Source of Truth)

## Purpose

The user's local filesystem is the authoritative source for all writing content. 
The application acts as a local writing IDE (like VS Code), operating on actual directories and files.

## Stores
- Writing documents (.md, .txt)
- Folder hierarchies
- Research notes
- User-created writing resources
- Exported manuscripts

## Why Filesystem?
- Complete user ownership and privacy.
- No vendor lock-in or database trapping.
- Direct access via standard OS tools.
- Compatible with Git and external sync tools.

---

# SQLite

## Purpose

SQLite stores supporting application state and metadata. It is **not** the owner of writing content.

## Stores
- AI provider configurations (Base URLs, API keys)
- Active model preferences
- Application settings
- Workspace metadata (Recent workspaces)
- UI preferences
- AI interaction metadata / Prompt history
- Future indexing/analysis metadata

## Why SQLite?
- Fast, local, serverless structured storage.
- Perfect for configuration and relational metadata that doesn't belong in plain text files.

---

# IndexedDB (Browser)

## Purpose

IndexedDB (via Zustand persist or raw API) manages browser-side session persistence.

## Stores
- Filesystem File/Directory Handles (File System Access API)
- UI window state
- Unsaved draft/debounce recovery (if applicable)

## Why IndexedDB?
- Browser security requires persisting File System Access API handles in IndexedDB to request re-verification on application restart without forcing the user to manually re-select the workspace.

---

# Core Domain Entities

## Workspace
Represents the root filesystem folder selected by the user.
Owns all actual folders and files within it.

## Document
A real filesystem-backed file (e.g., chapter_1.md).
- Loaded from filesystem -> parsed to Lexical -> edited -> serialized -> autosaved back to filesystem.

## Prompt
Represents an AI prompt template. Stored as external .md files in the backend codebase (prompts/), not in SQLite.

---

# Data Ownership Rules

**Rule 1:** Filesystem is always the source of truth for user writing content.
**Rule 2:** SQLite stores metadata and application state only. It must not become a shadow copy of the document content.
**Rule 3:** Embeddings (Future) are derived semantic data only and must always reference their source filesystem document.
**Rule 4:** Prompt templates remain versioned independently as markdown files.
**Rule 5:** Normal editing autosaves directly to the actual filesystem file.

---

# Summary

The application's persistence layer is intentionally divided into specialized systems:
- **Filesystem** stores and owns the actual user content.
- **SQLite** stores structured application metadata and configurations.
- **IndexedDB** maintains browser-side session persistence and filesystem handles.

By clearly separating these responsibilities, the application provides a true local-first IDE experience without trapping user data in proprietary databases.
