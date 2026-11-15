# Open Questions & Default Assumptions

**Project:** Local AI Writing Studio  
**Date:** 2026-10-14  

---

## Overview

This document records architectural and product decisions that require author/user input, alongside the **working default** assumed by the implementation playbook. If you decide to change any working default, update this document and re-verify dependent task prompts.

---

## 1. Questions & Working Defaults

### Question 1: Manuscript Granularity
*How are manuscripts typically organized? One file per chapter, or one monolithic file per novel?*
- **Significance:** Determines chunking boundaries, memory consumption in Lexical, and chapter reordering UX.
- **Playbook Working Default:** **One file per chapter** (plus separate notes/character files). The editor is optimized for chapter-scale documents (< 15,000 words per file). Monolithic 100,000-word files are not targeted for the MVP.

### Question 2: Deployment & Packaging Target
*Who installs and runs the studio? Developers/technical writers or non-technical authors?*
- **Significance:** Dictates whether browser-hosted File System Access API is sufficient, or if Electron/Tauri desktop bundling is mandatory immediately.
- **Playbook Working Default:** **Developer / Local Web IDE.** The user runs the FastAPI backend service and opens the React app in a Chromium browser (Chrome/Edge/Brave). Desktop wrapping is deferred to Post-MVP.

### Question 3: Remote LLM Egress
*Will writers ever intentionally connect to remote models (e.g., OpenAI, Anthropic), or run strictly offline with Ollama?*
- **Significance:** Determines whether external network consent dialogs, egress warnings, and key encryption are critical path.
- **Playbook Working Default:** **Local-first with optional, explicit remote support.** Ollama on `localhost:11434` is the default. If an OpenAI-compatible remote provider is selected, the UI displays a clear "Data leaves this machine" indicator and requires explicit confirmation.

### Question 4: Language Scope
*In what language(s) are manuscripts written?*
- **Significance:** Deterministic analysis (readability, passive voice, grammar heuristics) are heavily language-dependent.
- **Playbook Working Default:** **English first.** All initial prompt templates and future NLP heuristics assume English prose.

### Question 5: File Format Boundaries
*Are formats beyond Markdown and plain text required?*
- **Significance:** Importing Word (`.docx`) or Scrivener projects introduces heavy parser dependencies and lossy conversion challenges.
- **Playbook Working Default:** **Markdown (`.md`), Plain Text (`.txt`), and Basic HTML (`.html`).** DOCX and PDF are explicitly out of scope for the MVP.

### Question 6: Edit History / Sidecar Storage
*Where should the accepted-edit journal and metadata live?*
- **Significance:** Storing manuscript history in SQLite violates `04_DATA_ARCHITECTURE` Rule 2 (SQLite must not be a shadow copy of writing content).
- **Playbook Working Default:** **Workspace Sidecar.** Future proposal histories and edit journals will be stored in a `.writing-studio/` hidden folder within the workspace root, allowing history to travel with the manuscript and be tracked in Git.
