# Local AI Writing Studio — Architectural Concept

*Design rationale and product architecture · 14 October 2026*

This document answers one question: **what should Local AI Writing Studio be, and which architecture and interaction model best achieves that?** It is a design conclusion, not an implementation plan. Claims about the repository cite the supplied files (PRD, ADR-001, 02\_ARCHITECTURE, 04\_DATA\_ARCHITECTURE, IMPLEMENTATION\_PLAN, 07\_PROMPT\_GUIDE, REPOSITORY\_ARCHITECTURE\_AUDIT, and others). Where I am offering professional judgment rather than reporting what the repository says, I say so.

---

# Part I — Product identity

## 1. Executive conclusion

**Local AI Writing Studio should be a filesystem-native writing workspace in which AI is a proposal engine, not an author.** The writer's folder of Markdown/text files is the manuscript. The AI reads what the writer chooses to show it, produces *proposals* that live outside the document, and nothing touches the document until the writer accepts it. Everything else in this document follows from that sentence.

The headline decisions:

- **Identity:** a writing IDE first; AI assistance is an operating mode; manuscript intelligence is a later, *derived* capability built from the files. It is not a chatbot with an editor attached.
- **Architecture:** a browser SPA (React/Vite/Lexical) that owns the files through the File System Access API, plus a small, essentially stateless local Python service that owns AI execution (providers, prompts, context budgeting, streaming). SQLite holds configuration only. This confirms ADR-001 and the PRD's React + FastAPI direction.
- **AI architecture:** one shared LLM gateway, task-specific prompts, and ordinary deterministic code around every call (anchoring, diffing, validation, budgeting). **No agents.** Later manuscript questions use evidence-first retrieval (lexical search first, embeddings only if measured need appears) feeding a *fixed* pipeline with mandatory citations. If a bounded investigative loop ever proves better than the fixed pipeline on real test cases, it would be one read-only investigator, not a multi-agent system.
- **The decision most likely to be revisited:** who owns the filesystem once background indexing arrives (§31, §35). A browser-held directory handle cannot be read by a backend process. The MVP can live with that; the long-term product probably cannot.
- **State of the repository:** the audit shows an incomplete, partly broken implementation, but the *design intent* (ADR-001 + PRD) is sound. The real design risks are not the ones the audit foregrounds: they are lossy Markdown round-tripping, a provider interface too thin for real use, and contradictory legacy documents (§17, §19, §21).

## 2. Product purpose and target users

**Purpose.** Give writers a local-first environment where they work on real files, ask AI to improve passages, supply relevant context deliberately, and keep full control of their manuscript (PRD §1–§3).

**Primary users.** Fiction writers, novelists, and content creators who want AI help without surrendering voice, control, or privacy (PRD §4). They write long documents over months, care about their style, and are suspicious of tools that rewrite silently.

**Secondary user.** The developer, learning AI engineering through a real application (01\_PROJECT\_CONTEXT, Objective 2). I treat this as a *constraint on explanation*, not a license for complexity: 01\_PROJECT\_CONTEXT itself says "Prefer Simplicity" and "Complexity should only be introduced when it solves a real problem." The learning goal is best served by building the few techniques the product genuinely needs, and building them transparently.

## 3. Core user problems

1. **Loss of control.** Most AI writing tools generate text and blur whose words are whose. Writers need edits they can inspect, accept, or discard.
2. **Privacy.** Unpublished manuscripts are sensitive; cloud tools impose accounts, subscriptions, and retention the writer cannot verify (PRD §3).
3. **Context blindness.** A bare chatbot does not know the writer's characters, earlier chapters, or style. Pasting context by hand is tedious, and it is unclear what the model actually saw.
4. **Scale.** A novel exceeds anyone's working memory and any local model's context window. Writers lose track of facts they established 80,000 words ago.
5. **Trust.** A claim like "Elena's eyes were grey in chapter 2" is useless unless the writer can see the passage it came from.

## 4. Product philosophy and non-negotiable principles

The questions in the brief have direct answers. **Is it a writing IDE, an AI assistant, or a manuscript knowledge system?** It is a writing IDE whose identity is *files and a reviewable edit loop*. The assistant is a mode inside it. The knowledge system is a future view over the same files. **What should work without AI?** Everything about writing: open, browse, edit, save, search, count words, recover from errors. **What does local-first mean operationally?** Five concrete properties:

- It works offline with no account.
- Manuscripts live in open formats in a location the user chose.
- There are no hidden copies: anything derived (indexes, embeddings, caches) is disposable and rebuildable from the files (04\_DATA\_ARCHITECTURE, "Rebuildable Data").
- Default network egress is zero, and any egress is explicit, visible, and consented.
- The product does not depend on any vendor service being alive.

Six principles, each with its architectural consequence:

| # | Principle | Consequence |
| --- | --- | --- |
| P1 | **The files are the manuscript.** | Content never lives in SQLite; the backend never becomes a shadow copy (04\_DATA\_ARCHITECTURE Rule 2). Editing must not depend on the backend. |
| P2 | **AI proposes; the writer disposes.** | A first-class *Proposal* object exists outside the document. Accept is an explicit, atomic, verifiable operation. No code path lets the model write to a file. |
| P3 | **Nothing is invisible.** | Every request has a visible context manifest. The exact prompt is inspectable. Remote egress is labelled. |
| P4 | **Useful without AI.** | AI features degrade to disabled buttons with reasons, never to a broken editor. Deterministic features (counts, search, readability) are first-class, not AI leftovers. |
| P5 | **Evidence over assertion.** | Any analytical claim about the manuscript carries a citation to file and range, and "insufficient evidence" is a valid output. |
| P6 | **Earn every technique.** | A technique (retrieval, pipelines, agents, a vector store) enters only when a named workflow fails without it, and only after a simpler mechanism has been tried. |

**Data ownership.** The user owns manuscripts, notes, and attached material. The application retains only configuration (provider endpoints, model choice, UI preferences), minimal AI-interaction metadata, and disposable derived indexes. **Local versus remote providers.** From the user's perspective the editing experience is identical; the difference is a visible trust boundary: a local provider needs no consent, a remote provider requires explicit per-provider consent and always shows an "leaves this machine" indicator.

## 5. What differentiates the application

A "chatbot beside an editor" has a text box and a paste step. This product differs in five ways:

1. **A verifiable edit loop.** Selection → anchored snapshot → streamed proposal → deterministic diff → atomic accept, with a stale-selection check. The AI cannot apply a result to the wrong text.
2. **Context transparency.** The writer sees, and can edit, exactly what is sent.
3. **Files stay files.** Git, Obsidian, and any text editor keep working on the same folder (04\_DATA\_ARCHITECTURE, "Why Filesystem?").
4. **Cited manuscript knowledge** (later): answers point to passages rather than asserting from a model's imagination.
5. **Designed for local-model limits.** Small context windows, unreliable long reasoning, and imperfect structured output are treated as design inputs, which pushes toward narrow tasks and deterministic validation.

## 6. Explicit non-goals and complexity to avoid

The product should deliberately *not* become, or contain:

- A drafting engine that writes chapters unprompted. The PRD's own principle is "Assist, Don't Replace."
- Collaboration, cloud sync, publishing, or mobile (PRD §6 Out of Scope).
- Autonomous agents that browse the workspace and edit files. 02\_ARCHITECTURE and 08\_ROADMAP gesture at "AI agents" as a late version; I recommend dropping that as a roadmap item and replacing it with a conditional (§24).
- A standalone vector database server. At novel scale it is unjustified (§27).
- An automatically built knowledge graph of the story.
- A plugin system, event bus, message broker, microservices, or elaborate dependency injection.
- PostgreSQL. It appears in 02\_ARCHITECTURE (startup sequence, repositories) and in other legacy documents, but the PRD and ADR already resolved this to SQLite.
- Runtime "LLM judge" evaluation of every output. Evaluation belongs in offline prompt testing; at runtime, deterministic checks do the job.

---

# Part II — Intended application behavior

## 7. User mental model

> **A folder of manuscripts, with an editor you can summon.**

The writer thinks in three kinds of object:

- **Documents** — files in the folder. They are the writer's. They change only when the writer edits or accepts a proposal.
- **Proposals** — temporary, reviewable suggestions from the AI. They are visibly *not yet part of the document*. They are discarded or accepted.
- **Context** — other files or passages the writer chooses to show the AI. The writer can always see what is currently in it.

Conversation is a way of *talking about* the folder. Text produced in conversation does not enter a document except through the same proposal-and-accept path as any other edit. This model has one rule the writer can internalize: **nothing changes my files unless I clicked Accept or typed it.**

## 8. Core workspace workflow

| Aspect | Behavior |
| --- | --- |
| **Goal** | Open a folder, move around it, write, and trust the saved result. |
| **Initiating action** | "Open Folder" (showDirectoryPicker); on later launches, restore the remembered handle. |
| **Information available** | Directory tree, file metadata (name, size, last-modified), file text, persisted handle (IndexedDB). |
| **Processing** | Enumerate tree; open a file → parse Markdown into the editor model; edit; debounced save serializes back to Markdown and writes through the file handle. |
| **Output** | Explorer tree, tabs with a dirty/saved indicator, status bar (words, characters, save state). |
| **User control** | Create/rename/delete with confirmation; explicit conflict choices; manual save always available. |
| **Failure and recovery** | See below. |
| **Responsibilities** | Frontend only. The backend plays no part in file operations (ADR-001; IMPLEMENTATION\_PLAN §E note). |

**Document integrity rules** (these are the application's real guarantees about the manuscript):

1. **Write only on a real edit.** Opening a file must never rewrite it. This matters because the pipeline Markdown → canonical AST → Lexical → canonical AST → Markdown (REPOSITORY\_ARCHITECTURE\_AUDIT §10.3) can silently normalise a user's Markdown (emphasis markers, list styles, spacing, front matter, constructs the AST does not model) even when the user changed nothing. Dirty tracking must compare editor state against the state at load, not merely fire on any Lexical update.
2. **Fidelity is a tested contract.** The supported Markdown subset (paragraphs, H1–H3, emphasis, lists, blockquote, scene breaks) must round-trip byte-stable for files that already use that subset; anything outside it must be preserved verbatim or the file opened read-only with a warning. This is the most important integrity risk in the product, and it is a risk the ADR names ("Markdown <-> Lexical conversion is lossy") but the audit does not stress.
3. **Check before writing.** Before every save, compare the file's current lastModified to the value recorded at load or last save. A mismatch is an external modification.
4. **External modification.** If the buffer is clean, reload silently with a small notice. If the buffer is dirty, show a conflict view (reusing the diff component): keep mine, take disk version, or save mine as a copy. Never overwrite silently.
5. **Atomicity.** The audit (§13.4) flags non-atomic writes. As I understand the File System Access specification, `createWritable()` writes to a temporary file and replaces the target only on `close()`, so a crash mid-write normally leaves the original intact. That mitigates the specific risk described, but should be verified empirically in the target browser rather than assumed; the larger risks are items 1 and 2 above.
6. **Permission loss.** If the browser revokes access, the editor keeps working on the in-memory buffer, autosave pauses with a persistent banner, and "Restore access" (which needs a user gesture) resumes it. Unsaved text is mirrored to an IndexedDB draft so a closed tab does not lose it (04\_DATA\_ARCHITECTURE lists draft recovery under IndexedDB).
7. **Unsupported browsers.** MVP targets Chromium (ADR-001 Open Decisions). A clear "unsupported browser" screen beats a half-working fallback.

## 9. Selection-based AI editing workflow

| Aspect | Behavior |
| --- | --- |
| **Goal** | Improve a specific passage and keep only what the writer likes. |
| **Initiating action** | Select text → choose an operation (Rewrite, Fix Grammar, Improve Description…) from a floating menu. |
| **Information captured** | Document identity; buffer version; selection anchors and an **exact text snapshot**; a bounded window of surrounding text; chosen operation; the context manifest (§11). |
| **Processing** | Request is validated, context assembled and budgeted, prompt built, model streamed (§20). |
| **Output** | A proposal panel, not the document: streamed text, then a deterministic diff against the snapshot. |
| **User control** | Accept, Reject, Edit-then-Accept, Try again, Cancel during generation. |
| **Failure and recovery** | Cancel aborts the stream and the provider call; provider errors show a retry; a partial result is marked incomplete and cannot be accepted as if complete. |
| **Responsibilities** | Frontend: selection, anchoring, diff, apply. Backend: context budget, prompt, provider call, stream, output sanity checks. |

Three design points deserve explicit decisions.

**Correct targeting.** Accept must apply to the right text. The rule: *the snapshot taken at request time must still equal the text at the anchor when Accept is clicked.* If the writer has edited that region meanwhile, Accept is disabled with "The selection changed since this suggestion was generated" and offers "Re-run on current text." This check is simple, deterministic, and sufficient; it needs no document locking. Edits elsewhere in the document do not invalidate the proposal.

**Presentation.** The proposal streams into a side panel and is reviewed there, with a word-level diff computed in the browser by ordinary code. This deliberately avoids the hardest Lexical problem (rendering inline diffs inside live editor state), which the PRD\_REPORT already flagged as risky. Inline diff presentation for small changes (grammar) can come later without changing the model. Accepting performs **one atomic editor transaction**, so a single Undo reverses the whole change.

**Alternatives.** Multiple simultaneous candidates multiply local inference time and add review burden; defer them (PRD Milestone 3). "Try again" is the MVP's answer.

**One pattern or several?** There are four interaction *shapes*, and operations should be grouped by shape, not by name:

- **Replace** (grammar, rewrite, improve description, dialogue improvement, expand/condense): selection in, replacement proposal out, diff review. These all share one pipeline and differ only by a registry entry: prompt template, generation profile (e.g., low temperature for grammar), output validation rules, default diff presentation.
- **Insert** (continue writing): no selection to replace; a proposed block at the cursor, reviewed as an addition, accepted into the document.
- **Findings** (analysis): anchored annotations that never modify text.
- **Conversation**: not a proposal at all (§10).

The benefit: adding "Improve Dialogue" means adding a prompt and a registry entry, not new orchestration. This is the practical meaning of 02\_ARCHITECTURE Part 11, without that document's elaborate per-feature service/schema/route stack.

## 10. AI conversation workflow

| Aspect | Behavior |
| --- | --- |
| **Goal** | Brainstorm, plan, critique, develop scenes, ask about the manuscript. |
| **Initiating action** | Open the chat panel; type; optionally attach chips (current selection, current document, any file). |
| **Information available** | Conversation so far plus only what the writer attached. |
| **Processing** | Same gateway, context mechanism, and streaming as editing operations; a system instruction preset per mode (brainstorm, critique, planning). |
| **Output** | Streamed Markdown. Actions on a reply: Copy, **Insert as proposal**, Save as note. |
| **User control** | Clear, regenerate, detach context chips, switch model. |
| **Failure and recovery** | Same error states as editing; the conversation survives a failed turn. |
| **Responsibilities** | One conversation component; no chat-specific context system. |

**Placement: a side panel that can be promoted to a full tab.** A separate workspace alone suits long brainstorming but disconnects the AI from the text being discussed; a panel alone is contextual but cramped. One component with two placements gives both, while avoiding two different context systems. The PRD specifies a tab (§8, §9); the audit shows the right panel currently hosts context attachment (RightPanel.tsx). I recommend the panel for context chips and the chat, with tab promotion as a layout feature, not a second implementation.

**Memory.** MVP conversations are session-scoped and isolated, as the PRD requires (§10 "Context Isolation"). Persistence is the writer's choice: "Save as note" writes a Markdown file into the workspace, which then becomes an ordinary attachable file. This avoids a hidden database of conversation memory, which would violate P3 and blur the line between what the writer authored and what the AI said.

**Critique, planning, and scene development** are chat modes with different system prompts, not separate agents. **Manuscript questions** ("What colour are Elena's eyes?") should not be answered from model memory; once retrieval exists they route to cited-answer mode (§12).

## 11. Context attachment and retrieval workflow

The brief asks which context the user selects, which could be retrieved, and how users understand what was supplied. Context comes in four tiers:

| Tier | Source | Who decides | When |
| --- | --- | --- | --- |
| **Local** | Selection plus a bounded window of the active document | Automatic, deterministic | Always, for editing operations |
| **Explicit** | Files and notes the writer attaches (character sheets, style guide, prior chapter) | Writer | Always available (RightPanel already supports it; the audit notes it is never sent, §9.3) |
| **Suggested** | Passages a search offers as candidates | Application proposes, writer confirms | After retrieval exists |
| **Injected** | Retrieved passages used inside a manuscript-analysis operation | Application, with citations | Only for operations whose purpose is manuscript search |

**Manually attaching a file is sufficient** for the MVP and for most editing operations: the writer knows which notes matter, and a rewrite rarely needs more than the local window plus a style or character note. **Automatic selection becomes justified** when the writer's needed context is scattered across material too large to attach (a novel), and the writer would otherwise have to remember where facts live.

**The context manifest** is the key trust device. Before sending, a compact row shows each item, its size, and whether it will be truncated; "View exact prompt" reveals the final assembled text. After generation, the proposal keeps the manifest it was generated from, so the writer can answer "what did the model see for this suggestion?" Budgeting is deterministic: the selection is never truncated; lower-priority items are trimmed or dropped in a fixed order; and the application *tells* the writer what was dropped. Silent truncation is a real hazard with local runtimes: a small default context window can cut a prompt without any error unless the window is set explicitly, so context limits must be known and configured per model, not assumed.

Prompt content from files is **data, not instructions**: attached text is delimited in the prompt and the system instruction states that it is reference material. With a no-tools design the blast radius of a hostile file is limited to a bad suggestion that the writer reviews anyway, another reason to prefer proposals over autonomous action.

## 12. Long-form manuscript analysis workflow

Questions about a large manuscript fall into three levels:

1. **Lookups:** "Where is the lighthouse mentioned?" Answerable by search alone, no LLM.
2. **Evidence-gathering questions:** "What do we know about Marcus's past?" Retrieval plus a model summarising *only retrieved passages*, with citations.
3. **Contradiction investigations:** "Is there any place that conflicts with Elena being left-handed?" A fixed pipeline: gather candidate passages, extract claims from each, compare deterministically, summarise with citations (worked in §36).

**Genuinely valuable:** full-text search; character and place notes written by the writer; cited question answering; continuity flags that show their evidence; explicit-date timeline checks. **Speculative or unnecessary for now:** automatic plot-thread detection, character-arc scoring, emotional-arc graphs, an automatically extracted knowledge graph, and any "story quality score." These produce confident-looking output that is hard to verify and easy to over-trust; they conflict with P5.

| Aspect | Behavior |
| --- | --- |
| **Goal** | Know what the manuscript already says, and catch contradictions. |
| **Initiating action** | A search box, or a question asked in analysis mode. |
| **Information available** | Workspace files via a derived index; writer-authored entity notes. |
| **Processing** | Retrieve; optionally extract and compare; summarise with required citations; validate citations deterministically. |
| **Output** | An answer or findings list. Each claim has citations (file, range) that open in a peek view; claims are labelled Fact (deterministic), Heuristic, or Model judgment. |
| **User control** | Open sources, dismiss a finding, correct an entity note, rerun with different scope. |
| **Failure and recovery** | "I found no passages that settle this" is a normal outcome; stale index prompts a rebuild. |
| **Responsibilities** | Index and search: analysis/retrieval module. Interpretation: single model calls inside a fixed pipeline. |

## 13. Review, trust, and recovery behavior

- **Comparing:** every AI change is a diff before it is a change.
- **Undoing:** within a session, the editor's history; each accepted proposal is one undo step. Across sessions, a journal of accepted edits (operation, prompt version, model, before/after text) is valuable, and belongs with PRD Milestone 2 ("rewrite history"). Because 04\_DATA\_ARCHITECTURE Rule 2 forbids SQLite becoming a shadow copy of content, I recommend the journal's text snapshots live in a sidecar folder inside the workspace (so they travel with the files and appear in Git) while SQLite keeps only non-content metadata. This is my proposal, not a repository requirement.
- **Inspecting findings:** every analytical claim is clickable to its sources, and labelled by kind (fact, heuristic, model judgment).

**What the application can guarantee:** it never writes AI output to a file without an explicit accept; an accepted change applies only to the text it was generated from; it never overwrites a file changed externally without asking; it shows what context was sent; it sends no telemetry; it contacts only the provider the user configured. **What it cannot guarantee:** that a model's suggestion preserves meaning or voice, that a model does not hallucinate, what a remote provider retains, or what other software on the machine does. The product should say so plainly rather than imply otherwise.

## 14. Behavior when AI or other dependencies are unavailable

| Dependency down | What still works | What the user sees |
| --- | --- | --- |
| Model/provider unreachable | All editing, saving, search, counts | AI actions disabled with the reason and a Test Connection button |
| Backend process down | Editing and saving (files are browser-owned; this is the payoff of ADR-001) | AI and settings unavailable; a clear banner |
| Model lacks capacity (context overflow) | Everything | Budget message naming what was trimmed, or a request to reduce scope |
| Provider timeout mid-stream | The partial text is kept and marked incomplete | Retry, or discard |
| Folder permission revoked | In-memory editing | Banner and one-click restore (needs a gesture) |
| File changed on disk | Editing | Conflict view (§8) |
| Non-Chromium browser | Nothing | Honest unsupported-browser screen |

The principle is that failure of any AI component must never degrade the writing surface. Today's audit notes the backend cannot start at all (dependencies.py imports deleted modules); the design above shows why that defect should not stop the editor, and in the current build it does not, because the editor depends only on browser APIs.

---

# Part III — Software architecture

## 15. Recommended overall architecture

Two runtimes, one clean split of ownership.

- The **browser SPA** owns everything about the manuscript: reading, editing, saving, selection anchoring, diffing, applying accepted changes. It keeps working with no backend.
- A **thin local service** owns everything about AI execution: provider connections, prompt templates, context budgeting, streaming, and later analysis and retrieval. It holds no manuscript content between requests.
- **SQLite** holds configuration, the **user's folder** holds the manuscript, and **IndexedDB** holds the browser's workspace handle and draft recovery.

&#91;embedded content: overall architecture · browser, local service, storage, providers\]

Solid boxes exist today or are required for the MVP (REPOSITORY\_ARCHITECTURE\_AUDIT §5 and §15; PRD §6). Dashed boxes are proposed or optional.

Verdicts on existing components (my professional judgment, tested against the audit's evidence):

| Component | Verdict | Reason |
| --- | --- | --- |
| React 19 + Vite SPA | **Keep** | PRD\_REPORT already rejected Next.js; this app needs no server-rendering concerns. |
| Lexical + canonical AST | **Keep, conditionally** | Good selection and rich-text model, but the Markdown → AST → Lexical → AST → Markdown chain is one more place for silent loss. The gate: byte-stable round-trip tests on the supported subset. Strongest alternative: CodeMirror 6 on raw Markdown, where no round trip exists. Switch if fidelity cannot be met. |
| Zustand | **Keep** | Small stores suit this. Editor content stays inside Lexical, not in a store. |
| FastAPI backend | **Keep** | Honest accounting: for a single rewrite it is thin, and a browser could call Ollama directly. It earns its place by (a) keeping API keys out of the browser, (b) hiding provider differences, (c) hosting Python NLP and retrieval later, (d) the learning goal. |
| Provider abstraction | **Keep, widen** | The audit (§8.2) shows `generate(prompt: str)` and `stream(prompt: str)`: one string, no system/user roles, no generation options, no cancellation, no token usage, no context-window information. Fine for a spike, too thin for the product. |
| PromptBuilder | **Keep, tighten** | Missing variables silently become empty strings (audit §9.2), contradicting 07\_PROMPT\_GUIDE (“Validate missing variables”). It should fail loudly. The relative `../prompts` path is brittle. |
| SQLite | **Keep, config-only** | ADR-001 and 04\_DATA\_ARCHITECTURE. |
| Project/Document tables, routes, `useProjectStore` | **Delete** | Superseded by ADR-001. The audit shows their leftovers crash backend startup and freeze the status bar. |
| Per-feature service classes and repositories everywhere (02\_ARCHITECTURE Parts 4, 9, 10) | **Simplify** | One repository for the `ai_providers` table is justified. A GrammarService, RewriteService and DialogueService are not: operations differ by *data* (prompt, profile, checks), not by code. |
| Electron or desktop shell | **Defer, likely revisit** | See §31. |
| PostgreSQL, Qdrant | **Drop / defer** | Already resolved by the PRD; 02\_ARCHITECTURE still lists both in its startup sequence and infrastructure layer. |

**Is a browser-based architecture right for the long-term product?** For the MVP through Milestone 3, yes. For retrieval, probably not as it stands: a File System Access handle lives in the browser and cannot be given to a background process, incremental indexing wants file watching, and a Chromium-only API with permission re-prompts is fragile for unattended work. The right long-term shape is the same SPA and the same service, with one process holding filesystem authority (a desktop shell, or the service given the workspace path). The design should preserve a seam for that now (§17) without building the shell.

## 16. Component responsibilities and boundaries

| Component | Owns | Must not |
| --- | --- | --- |
| Editor (Lexical) | Live document state, selection, undo history | Call providers or build prompts |
| Workspace module | File tree, handles, load/save, conflict detection, drafts | Know AI exists |
| Proposal module | Proposal lifecycle, anchors, diff, stale check, accept | Write files itself (it applies through the editor) |
| Context module | Attached items, manifest, size estimates | Add items silently |
| Frontend AI client | HTTP/SSE, abort | Build prompts |
| API routes | Validation, SSE framing, mapping errors to responses | Contain logic |
| Operation registry | Per-operation prompt, profile, output checks | Know provider details |
| Context budgeter, prompt builder | Fitting context, assembling prompts deterministically | Call models, read files |
| LLM gateway | Provider calls, streaming, timeouts, normalised errors | Hold business rules |
| Config store | Providers, settings | Hold manuscript content |
| Analysis (later) | Deterministic metrics | Call models |
| Retrieval (later) | Index, search, citations | Generate text |

Dependencies flow one way: UI → client → routes → registry → budgeter/prompt builder → gateway → provider. The frontend never builds prompts; the backend never touches manuscript files (until the §31 decision changes that).

## 17. Frontend architecture

Organise by capability, not by component type: **workspace** (tree, handles, load/save, conflicts), **editor** (Lexical plus format adapters), **proposals**, **context**, **chat**, **settings**.

- **State ownership.** Lexical owns document content. Zustand holds *workspace* state (tree, open tabs, save status), *proposal* state, *context* state and provider settings. The audit's StatusBar defect (§17.1: bound to a dead store) is a symptom of fragmented ownership; metrics should derive from the active editor and workspace store.
- **A seam for the filesystem.** All file access goes through one small `WorkspaceFileSystem` interface (list, read, write with last-modified check, create, rename, delete). Today its implementation is the File System Access API. Tomorrow it may call a local service. Nothing else in the frontend may touch a file handle. This is the cheapest insurance against the §31 decision.
- **Proposal as a state machine.** idle → capturing → generating → ready, then one of accepted, rejected, stale, cancelled, failed. A plain reducer is enough; no state library is needed. Each proposal carries its snapshot, anchors, manifest, operation, prompt version, and partial text.
- **Anchoring.** Use Lexical node keys and offsets *plus* the text snapshot. Keys locate; the snapshot verifies. Accept is one `editor.update()` so one undo reverses it.
- **Streaming client.** `fetch` with `AbortController` and an SSE parser; cancel aborts the request.
- **Deterministic tools in the browser.** Word and character counts, the diff, and (later) simple search can run client-side with no backend dependency.

## 18. Backend architecture

Keep it small and honest: thin routes, a handful of plain modules, one gateway.

- **Operations as data.** A registry maps an operation name to its prompt template, generation profile (temperature, max tokens), output checks and context rules. One generic route (`/api/ai/rewrite`, as IMPLEMENTATION\_PLAN §E names it) executes any Replace operation. Adding Dialogue Improvement is a registry entry plus a template.
- **Stateless for manuscripts.** Requests carry the text and context; the service stores none of it. This is what makes the browser-owns-files model coherent.
- **Gateway interface.** Evolve the provider protocol to accept messages (system and user roles), a generation profile, and a cancellation signal, and to return normalised errors, token usage where available, and the model's context window. These are the properties the lifecycle (§20) needs and the current string-in, string-out protocol lacks.
- **Prompt builder.** Deterministic, versioned, strict about missing variables, anchored to its own file location rather than the working directory.
- **Configuration.** The audit finds `config/settings.py` empty and the database URL hardcoded (§17.1). Settings should come from the environment.
- **Startup.** 02\_ARCHITECTURE Part 8 says every startup dependency should fail fast, including Ollama and Qdrant. I recommend reversing that for the model: *provider availability is a runtime state, not a startup condition* (P4). Fail fast only for what the service cannot run without, namely its own configuration database.
- **Layers.** Keep the route → service → repository pattern for provider configuration, where it is already built and tested (audit §14). Do not extend it into ceremony elsewhere.

## 19. Document and persistence architecture

| Store | Contains | Rule |
| --- | --- | --- |
| User's folder | Manuscripts, notes, character sheets, exports | Sole source of truth. Never rewritten without a user edit. |
| IndexedDB | Directory handle, draft recovery, UI state | Disposable; losing it loses convenience, not work. |
| SQLite | Providers, active model, settings, recent workspaces, non-content AI metadata | Never holds manuscript text (04\_DATA\_ARCHITECTURE Rule 2). |
| Backend memory | The current request only | Cleared on completion; not logged. |
| Workspace sidecar (proposed) | Accepted-edit journal with before/after text | Lives inside the workspace so it travels with the files. |
| Derived index (later) | Chunks, embeddings, lexical index | Rebuildable from files; deletable at any time. |

The workspace is the unit of identity: a folder is a project. Application metadata keyed by workspace (recent list, per-workspace provider consent) goes in SQLite, keyed by an identifier rather than by content.

## 20. AI request lifecycle

The brief's conceptual flow is right in outline but should not be treated as uniform. Most stages are ordinary code that applies to every operation; **step 6 is the only model call**.

&#91;embedded content: AI request lifecycle · 9 steps plus an optional journal\]

Decisions within the lifecycle:

- **Universal stages:** snapshot, context, validation, budget, prompt, inference, output checks, review, accept. **Optional stages:** retrieval (only for analysis operations), schema validation (only where output is structured), the repair retry, the journal.
- **Provider and model selection.** The active provider comes from configuration; the operation's *profile* (low temperature for grammar, higher for rewriting) comes from the registry. Per-operation model routing is deferred until a measured quality or speed difference justifies it (P6).
- **Plain text for Replace operations.** Ask for the replacement text only; compute the diff in code. Asking small local models to emit structured diffs is fragile and unnecessary. Use structured (schema-constrained, where the provider supports it) output only for extraction tasks in analysis.
- **Output checks are code, not another model.** Empty result; result identical to input; length ratio outside operation bounds; leaked preamble (“Here is the rewritten text:”) stripped; for grammar, a similarity floor so that a “correction” cannot become a rewrite; list or heading structure preserved when the input had it. A failed check shows the writer the raw output with the reason; nothing is applied silently.
- **Second model calls.** Never triggered automatically by a quality judgment. They occur only (a) when a pipeline is defined to contain several steps (§24) or (b) when the writer clicks Try again.
- **Avoiding unnecessary calls.** No operation runs without a user action; empty selections never reach the service; an identical request (same prompt hash, model and profile) can be served from a short-lived cache at the gateway.
- **Quality evaluation.** Offline, against saved example passages, when a prompt changes (07\_PROMPT\_GUIDE, “Prompt Testing”). Not at runtime.

## 21. Error handling, streaming, and cancellation

The stream is a sequence of typed events: `start`, `token`, `done`, `error` (with a machine-readable code). The browser renders tokens into the proposal panel only.

| Situation | Gateway raises | What the user sees |
| --- | --- | --- |
| Provider unreachable | `ProviderUnavailable` | AI disabled with reason; Test Connection |
| Model not installed | `ModelNotFound` | Message naming the model and where to change it |
| Context exceeds window | `ContextTooLarge` (or trimmed by the budgeter beforehand) | List of what was dropped, or a request to narrow scope |
| No token within the first-token limit | `Timeout` | Retry; local models can need long to load, so this limit is generous |
| Silence mid-stream | `StreamStalled` | Partial text kept, marked incomplete |
| Malformed output | `OutputRejected` | Raw output plus reason; one automatic repair attempt at most |
| User cancels | none (not an error) | Proposal returns to idle; partial text discarded or kept on request |

Two corrections to the current implementation (audit §8.4): a flat 60-second timeout is wrong for streaming, which needs a connect timeout, a generous first-token timeout and an *idle* timeout between tokens; and there are no retries. Retry only before the first token has been delivered, at most once, because after that a retry would show different text under the writer's cursor.

**Cancellation** must reach the provider: the browser aborts the request, the route notices the disconnect, and the gateway closes the upstream stream so a local GPU stops working. One active generation per proposal; one at a time per local provider is a sensible default.

## 22. Privacy and reliability boundaries

| The application can guarantee | Depends on model, browser, provider or OS |
| --- | --- |
| No telemetry, analytics or cloud sync in the app (audit §13.1) | What a remote provider retains or trains on |
| Nothing is sent anywhere except the configured provider | That a model preserves meaning or voice |
| Exactly what was sent is visible (manifest, exact prompt) | That a model does not hallucinate |
| Remote providers are labelled and need explicit per-provider consent | Whether other software on the machine is observing |
| No AI output reaches a file without Accept | Browser extensions, OS indexing, disk encryption |
| Logs contain metadata (operation, model, duration, sizes, prompt version), never manuscript text or keys (09\_CODING\_STANDARDS) | How the browser handles File System Access permissions |

Specific points:

- **Local versus remote classification.** Treat a provider as local only if its address is loopback. A LAN address is *not* local from a privacy standpoint and gets the remote treatment.
- **API keys.** The audit (§13.2) confirms keys are plaintext in SQLite and never returned to the browser. The second half is right. For the first, use the operating system's credential store where available, or at minimum keep the database out of any synced or backed-up folder, and say so.
- **Local service exposure.** Bind to the loopback interface only. CORS restricts which web pages can *read* responses, not which can *send* requests, so a per-session token shared between the SPA and the service is cheap protection for an unauthenticated local API.
- **Prompt injection.** Attached and manuscript text is delimited as data. Because the system has no tools and cannot write files, the worst outcome of a hostile attached file is a poor suggestion the writer reviews; this is a concrete security argument for the no-agents decision in Part IV.

---

# Part IV — AI architecture decision

## 23. Evaluation of the alternative AI approaches

One cost applies to every multi-call approach below: on local hardware the currency is *wall-clock time and GPU memory*, not money. Each extra model call is felt directly by a writer waiting at the keyboard.

| Approach | What it solves | Costs and failure modes | Verdict |
| --- | --- | --- | --- |
| **1. Single LLM call per operation** | Every Replace operation: grammar, rewrite, description, dialogue, expand/condense. Simple, fast, easy to test. | Low latency and compute. Fails by over-editing, drifting from the author's voice, or ignoring format rules. All mitigable with prompts and output checks. | **MVP, the default.** |
| **2. Shared LLM service, task-specific prompts** | Reuse: one gateway, many operations differing only by prompt and profile. | Prompt sprawl if unmanaged; solved by versioning (07\_PROMPT\_GUIDE). | **MVP.** This is approach 1 built properly. |
| **3. Controlled multi-step pipeline** | Work that cannot fit one call or needs extract-then-compare: continuity checks, summaries of long text (map, then reduce). | Latency multiplies by step count; errors compound; each stage needs its own tests. | **Milestone 4**, introduced per workflow when a single call demonstrably fails. |
| **4. Deterministic processing + LLM generation** | Everything that has a right answer: anchoring, diff, budgeting, counts, readability, validation, citation checking. | Heuristics can misread prose (passive-voice detection has false positives), so label them as heuristics. | **MVP and ongoing.** Not optional. |
| **5. Tool-using LLM workflows** (the model chooses tools) | Open-ended exploration where the needed information is unknown in advance. | Modest local models are unreliable at choosing and formatting tool calls; the path varies run to run; each tool widens the prompt-injection surface; hard to test. | **Not for the MVP.** At most one bounded, read-only loop later (§25). |
| **6. Retrieval-augmented generation** | Questions about a manuscript larger than any context window. | Silent misses (the relevant passage is never retrieved), irrelevant passages, stale indexes, false confidence. Needs an index and sync logic. | **Milestone 4**, lexical first (§27). |
| **7. Specialised agents with an orchestrator** | Autonomous multi-step planning across tools and sub-tasks. | Multiplies local latency and compute, non-deterministic, errors compound, nearly untestable, and it erodes P2 and P3 because the writer cannot see or review what happened. | **No.** |
| **8. Hybrid** | Combines the above where each earns its place. | Complexity only where justified. | **Recommended** (next section). |

What would justify moving an approach forward is always the same: *a named user workflow that fails with the simpler mechanism, shown on real passages from a real manuscript.* A technique being popular, or educational, is not evidence.

## 24. Clear recommendation

**Build a deterministic application around a single, replaceable model call.** In three tiers:

1. **MVP.** Every operation is a registry entry: one prompt, one call, deterministic checks before and after. Conversation uses the same gateway. No retrieval, no pipelines.
2. **Milestones 2–3.** A deterministic analysis engine that never calls a model (readability, repetition, passive-voice heuristics, dialogue ratio, sentence statistics). More Replace operations as registry entries. Optional multiple candidates.
3. **Milestone 4 and beyond.** Evidence-first manuscript questions implemented as **fixed pipelines**: retrieve, extract, compare, cite. Here “pipeline” has a strict meaning: a code-defined sequence whose number of model calls is known or bounded by the data, with typed input and output at every stage and each stage testable alone.

Three clarifying decisions:

- **Retrieval is a pipeline step chosen by code, not a tool the model invokes.** The application decides when to search and what to do with the result.
- **RAG is yes, later, lexical first.** It answers a real problem (manuscripts exceed context windows), but only once the workflow demands it.
- **Agents: no.**

**The agent question, answered directly.** Local AI Writing Studio should *not* contain multiple specialised AI agents. A component deserves to be called an agent only if it needs all three of: the model choosing among actions based on intermediate results, a number of steps that cannot be known in advance, and a measured benefit over a fixed pipeline. None of the application's responsibilities passes that test today. I recommend replacing the “AI agents” roadmap item (01\_PROJECT\_CONTEXT Stage 7; 02\_ARCHITECTURE Version 7) with the conditional in §35. Note that the audit (§8.1) correctly classifies the current code as a single-LLM request/response foundation, and that is the *right* classification for the product's first several milestones, not a shortfall.

## 25. Agent-by-agent justification

No agents are recommended, so this section records why each candidate role is something simpler:

| Candidate role | What it actually is | LLM needed? | Why it is not an agent |
| --- | --- | --- | --- |
| Writing and rewriting | Task-specific prompt (Replace operation) | Yes | One input, one output, no choices |
| Grammar and copyediting | Task-specific prompt; optionally a rule engine to flag issues before the model proposes fixes | Yes (or rules) | Same shape as rewriting |
| Context retrieval | Ordinary software module: index plus search function | No (an embedding model only if semantic search is added) | A deterministic function of the query |
| Character and continuity analysis | Fixed pipeline over retrieved passages | Yes, for extraction and judgment | The steps are known in advance |
| Timeline analysis | Deterministic arithmetic where dates are explicit; model extraction only for implicit ones | Partly | No autonomous choice |
| Plot-thread analysis | Speculative; unverifiable output (§12) | Yes | Do not build yet |
| Research and critique | Chat modes with different system prompts | Yes | Driven by the writer turn by turn |
| Evaluation and validation | Deterministic checks at runtime; model-as-judge only in offline prompt testing | No at runtime | A validator is a function |

**The one conditional exception.** If, on a saved set of real contradiction cases from a writer's own manuscript, the fixed pipeline's recall is demonstrably worse than a loop where the model chooses its own searches, a single **investigator** would be justified: read-only tools (`search_text`, `read_passage`, `list_entities`), a hard step cap, no ability to write or edit anything, a mandatory cited report, a visible trace of every step, and activation only by an explicit writer request for a deep investigation. That is one bounded component, not an agent society, and it is only admissible if the chosen model has been tested to call tools reliably.

**Boundary that keeps this open.** Retrieval exposes a plain function, `search(query, filters)` returning passages with file, range and hash. The gateway already abstracts the model. Wrapping those as tools later is an addition, not a rewrite.

## 26. Which capabilities need an LLM and which do not

| Capability | LLM? | Mechanism |
| --- | --- | --- |
| Grammar, rewrite, description, dialogue, expand/condense, continue | Yes | Registry operation |
| Word and character counts; sentence-length statistics | No | Counting |
| Readability scores | No | Standard formulas (Flesch-style) |
| Repeated words; dialogue percentage | No | Tokenisation and rules |
| Passive voice | No (heuristic) | Parser or rules; labelled as heuristic |
| Diff generation; stale-selection check; save conflict detection | No | Diff algorithm, text equality, timestamps |
| Context budgeting; token estimation | No | Arithmetic against the model's known window |
| Source tracking; citation validation | No | File, range and hash; check that cited text exists |
| Mention search for a name or place | No | Lexical search |
| Timeline with explicit dates | No | Date arithmetic |
| Extracting candidate facts from a passage | Yes | Structured model output, schema-validated |
| Judging whether two facts contradict | Yes, writer-confirmed | Model judgment shown with both sources |
| Summaries, critique, brainstorming | Yes | Chat or pipeline |
| Schema validation; file operations; formatting checks | No | Ordinary code |

**Keeping facts, heuristics and suggestions apart.** Deterministic output is either a *fact* (the count is 4,812) or a *heuristic* (this sentence looks passive). Model output is a *judgment* or a *suggestion*. The interface labels each, and a single sentence never blends them. When a model-written explanation needs a number, the code inserts the computed number; the model is not allowed to restate it. Deterministic checks may also constrain a model: a citation that does not exist in the cited range is dropped before the writer sees it.

## 27. Context, retrieval, and memory architecture

Six concepts that are easy to conflate, with the stance on each:

| Concept | What it is | Needed initially? | Rule |
| --- | --- | --- | --- |
| 1. Original documents | The files | Yes | Authoritative. Nothing else outranks them. |
| 2. Derived indexes and embeddings | Chunks, lexical index, vectors | No (Milestone 4) | Rebuildable and deletable. Every entry carries file, range and content hash. Never an authority. |
| 3. Structured story metadata | Characters, places, events | Not as a system. Writer-authored notes work from day one as ordinary files. | Model-extracted facts are *candidates* with citations that the writer confirms. |
| 4. Temporary request context | The manifest for one request | Yes | Built per request, discarded afterwards, recorded inside the proposal. |
| 5. Persistent conversational memory | Past chats | No | Only as notes the writer saves. No hidden memory. |
| 6. Model-generated conclusions | Answers, findings | Yes | Labelled, cited, and never promoted to “fact” unless the writer saves them as a note. |

Answers to the specific questions:

- **When is attaching a file enough?** For editing operations and most chat, almost always: the writer knows which notes matter. Automatic selection becomes useful when the relevant material is spread across more text than anyone would attach, and the writer's question spans chapters.
- **Retrieving text versus keeping story knowledge.** Retrieval finds passages relevant to a question *at question time*. Persistent story knowledge is a *maintained* model of entities and facts; it goes stale and needs an owner. Start with retrieval, and let the writer's own notes serve as the knowledge layer. An automatically maintained knowledge graph is not recommended.
- **Embeddings, lexical search, metadata, or hybrid?** Start lexical: SQLite's full-text search (typically available in SQLite builds) lives inside infrastructure the project already has, handles names and places well because they are distinctive tokens, and is explainable. Add metadata filters (file, chapter order, entity aliases from the writer's notes). Add embeddings only when real queries show lexical misses on meaning-based questions (“scenes where Marcus is afraid”). The eventual form is hybrid, merging both result lists.
- **Does a vector database earn its keep?** Not as a server. A 150,000-word novel is on the order of 200,000 tokens, roughly a thousand chunks of a few hundred tokens each. Even a long series is tens of thousands of vectors, which brute-force similarity handles in memory in milliseconds. Qdrant, as named in 04\_DATA\_ARCHITECTURE and 08\_ROADMAP, solves a scale this product does not have; vectors can sit in a table or file next to the lexical index. (These are my estimates, not repository facts.) A vector index is also not a knowledge graph: it finds similar text, it does not know that Marcus is Elena's brother.
- **Keeping the index in sync.** Entries are keyed by file path and content hash. On workspace open and on window focus, compare modification time and size, rehash changed files, re-chunk and re-index only those, and drop deleted ones. The index records its schema and embedding-model version and shows a staleness indicator. Because it is derived, “rebuild” is always safe. Chunk on paragraph and scene boundaries, not fixed token counts. This is where the filesystem-authority question (§31) bites: the service can only index what it can read.
- **Tracing sources.** Every retrieved passage carries file, start, end and hash. The interface renders citations as links to the passage. A claim whose quoted text cannot be found at its cited range is discarded.
- **Conflicting information.** Show both claims with their sources: “Chapter 2 says grey; chapter 9 says green.” Do not resolve it. Optionally let the writer mark a note as canon; absent that, all sources are equal, and file modification time is not authority.
- **Avoiding invention.** The model is instructed to answer only from supplied passages, quoting and citing; validators check the citations; any statement beyond the evidence must be labelled inference.
- **Insufficient evidence.** The correct output is “No passage settles this,” plus what was searched (queries, files, passage count) so the writer knows the coverage.

## 28. Model and provider strategy

- **Local by default.** Ollama first; the OpenAI-compatible adapter stays because it also covers LM Studio and vLLM (audit §8.2). One correction: that adapter defaults to `https://api.openai.com/v1`. A default should never point at a remote service; the unconfigured state should be “no provider.”
- **One active model.** Per-operation model routing (02\_ARCHITECTURE Part 5) is deferred until measured differences justify it. When added, it is configuration data on the operation, not new code paths.
- **Design for modest local models.** Short prompts, narrow tasks, plain-text output, deterministic validation. Do not assume reliable long-context reasoning, reliable tool calling, or perfect JSON.
- **Generation profiles per operation** (temperature, maximum output, context size set explicitly). Record the profile and prompt version with every proposal.
- **Capacity honesty.** PRD\_REPORT notes hardware minimums are undefined. The app should measure and show first-token latency and throughput for the active model rather than promise targets in advance. The PRD's time-to-first-token goal (§16) is conditional on “capable local hardware” and should stay that way.
- **No silent fallback to remote.** If a local provider fails, the manuscript text must never be rerouted to a remote provider without the writer's explicit action.
- **Embeddings (later).** A separate provider capability, as 02\_ARCHITECTURE's `embeddings()` anticipates, not implemented until retrieval is.

## 29. Limitations, risks, and trade-offs

| Risk | Why it matters | Stance |
| --- | --- | --- |
| Weak or bland rewrites; voice drift | Modest local models flatten style | Preserve-intent prompts, similarity checks, effortless Reject, optional explicit style samples as context |
| Pipeline latency on local hardware | Each stage costs real waiting | Keep pipelines short, show progress, allow cancel, run analysis in the background |
| Lossy Markdown round trip | Can silently alter a manuscript | Byte-stable fidelity tests; write only on edit (§8) |
| Browser permission fragility | Handles and permissions can lapse | Filesystem seam; recovery banner; draft mirror |
| Retrieval silently missing passages | Writer assumes coverage | Report what was searched; hybrid search; test on the writer's own manuscript |
| Over-trust in a cited but wrong claim | Citations look authoritative | Validate citations; show passages, not just conclusions; label claim kinds |
| Silent context truncation | Output ignores part of the prompt | Budgeter reports drops; context window set explicitly per model |
| Learning goal inflating scope | The repository already contains agent and RAG ambitions | The P6 gate: a named workflow must fail without the technique |
| Documentation drift | Audit §17.2 documents several contradictions | One authority table; update 02\_ARCHITECTURE |
| No evaluation data | Prompts get tuned by feel | A small saved set of real passages before tuning anything |

The central trade-off in choosing no agents is forgoing autonomy and open-ended exploration. I accept that: for a product whose promise is that the writer stays in control and can see what happened, predictability is a feature, and bounded pipelines already deliver the manuscript questions writers actually ask.

---

# Part V — Final architectural decision

## 30. The recommended architecture in one coherent description

Local AI Writing Studio is a **writing workspace over a folder of Markdown and text files**. A browser application opens the folder, edits documents in a rich-text editor, and saves changes straight back to disk, guarded by dirty tracking, modification-time checks and a tested round-trip contract so the writer's files are never altered except by the writer's own edits. A **small local Python service** executes AI work: it receives a request carrying the selected text and the writer's chosen context, fits it to the model's window, builds a versioned prompt, streams the result from the configured model, and returns it. The model's output is never written anywhere automatically: it arrives in the browser as a **proposal**, tied to an exact snapshot of the text it was generated from, shown as a word-level diff, and applied only when the writer clicks Accept, as one undoable edit that is rejected if the underlying text has changed.

Around that single model call sits ordinary code: anchoring, diffing, budgeting, output checks, counts and, later, deterministic analysis. Conversation uses the same gateway and the same context mechanism, and its output enters documents only through the proposal path. Manuscript questions, when the product needs them, are answered by **fixed, cited pipelines** over a rebuildable, lexical-first index of the files, never from the model's memory. There are no agents. Everything the model saw is inspectable, nothing leaves the machine unless the writer has consented to a named remote provider, and any AI failure leaves the editor fully usable.

## 31. Decisions that should be treated as foundational

These define what the product *is*. Changing one changes the product.

1. **The files are the manuscript.** Never in SQLite, never in a backend copy (ADR-001; 04\_DATA\_ARCHITECTURE).
2. **AI output never reaches a file without an explicit Accept.** There is no code path that bypasses it.
3. **Proposals live outside the document**, bound to an exact snapshot, with a stale-selection check at accept time.
4. **Nothing is invisible:** a visible context manifest, an inspectable prompt, and labelled remote egress.
5. **All model access goes through one gateway** that hides provider differences and normalises errors.
6. **Deterministic code surrounds every model call** (validation, budgeting, output checks, diffing).
7. **Derived data is rebuildable and non-authoritative.** Any index or embedding can be deleted without losing anything.
8. **AI failure never degrades editing.**
9. **No silent fallback to a remote provider.**
10. **The workspace filesystem is accessed through one interface**, so the question below can be answered later without a rewrite.

**The one decision whose direction is fixed but whose implementation is deliberately open: who holds filesystem authority.** For the MVP the browser does, as ADR-001 decided, and I endorse that: it is already built (audit §15 rates the explorer, editor and autosave as implemented), it keeps editing independent of the backend, and it keeps the backend free of arbitrary disk access. Its cost is that a background process cannot read the files. That cost is irrelevant until retrieval, and decisive then.

## 32. Decisions that should remain flexible

- **The editor framework.** Lexical now; CodeMirror 6 on raw Markdown if fidelity tests fail (§15).
- **Diff presentation:** side-by-side now, inline later for small changes.
- **Chat placement:** panel versus tab is a layout choice over one component.
- **The streaming transport.** Server-Sent Events suit this one-directional stream, and cancellation is just aborting the request. The PRD permits SSE or WebSockets (§11); nothing here requires the latter.
- **Which models and providers are supported**, and the generation profiles per operation.
- **Prompt wording and structure**, within the 07\_PROMPT\_GUIDE conventions.
- **Where the accepted-edit journal lives** (workspace sidecar as proposed, or elsewhere).
- **Whether to keep a short-lived response cache** at the gateway.

## 33. Decisions that should explicitly be deferred

Embeddings and any vector store; RAG pipelines; model-extracted entities and candidate facts; the investigator loop; multiple simultaneous rewrite candidates; per-operation model routing; a desktop shell; automated prompt-evaluation harness; plot-thread or arc analysis; remote embeddings; anything labelled “agents.” Each has a trigger in §35.

## 34. The strongest alternative architecture, and why it was not selected

**Backend-owned workspace.** The user selects a folder path once; a local service (or a desktop shell wrapping it) reads, writes and watches the files; the browser is purely a UI over that service. This is genuinely stronger for background indexing, file watching, non-Chromium browsers, and survival of permission prompts, and it would let the Python side do everything the IMPLEMENTATION\_PLAN guardrails currently forbid the AI to do for good reason.

It was not selected *now* for four reasons: (1) ADR-001 has already been implemented in the explorer, editor and autosave, so adopting it means redoing working code to solve a problem the MVP does not have; (2) it makes the service a holder of arbitrary disk access, which demands a workspace sandbox and careful path handling before it is needed; (3) it makes editing depend on the backend, which weakens P4; (4) every MVP operation works without it. I expect it to be the destination at Milestone 4, and the filesystem interface in §17 is what makes arrival cheap.

Two other alternatives were considered and rejected: **no backend at all** (the browser calling Ollama directly), which is simpler but forfeits key custody, provider normalisation and any Python analysis; and **an agent-centred architecture**, rejected in §24 on testability, latency and control.

## 35. Conditions that would justify revisiting the decisions

| Decision | Revisit when |
| --- | --- |
| Browser owns the files | Indexing or file watching is started; permission re-prompts demonstrably lose writers' work; non-Chromium support becomes a requirement; or the app is to be installed by non-technical users |
| Lexical | Round-trip fidelity cannot be made byte-stable for the supported subset, or inline diff is the top request and proves costly |
| No agents | A saved set of real continuity cases shows a model-driven search loop clearly beating the fixed pipeline, with a model whose tool calling is tested reliable (§25) |
| Lexical-first retrieval | Real semantic queries on a writer's manuscript are missed by full-text search |
| No vector server | Chunk counts reach the hundreds of thousands, or several manuscripts are indexed together |
| Plain-text Replace output | Models used reliably emit structured edits and a measured benefit exists |
| One active model | Measured quality or speed differences between operations justify routing |
| Stateless service | Proposal history or journals move into the service |
| Sidecar journal | Writers object to files appearing in their folders |

## 36. Unresolved product questions that genuinely require your input

1. **One manuscript at a time, or a library of related ones (a series, a world)?** It sets index scope, how conflicts across books are shown, and whether “workspace” equals “project.”
2. **Who installs this?** If only you and other developers, the browser-plus-service model is fine for a long time. If non-technical writers, a packaged desktop app moves from “later” to a real milestone.
3. **How are your manuscripts laid out?** One file per chapter, or one very large file per novel? It determines chunking, chapter ordering, and whether editor performance on 100,000-word files must be a first-class concern.
4. **Will writers ever deliberately send their text to a remote model?** If never, the consent and labelling machinery can stay minimal. If sometimes, it is a serious feature.
5. **In which languages do you write?** Readability, passive-voice and repetition tooling is largely English-specific; if other languages matter, the deterministic layer changes shape.
6. **Do you need Word or other formats beyond Markdown and text?** The repository already has an HTML adapter; a Word path would stress the fidelity contract far more than anything else.

---

# Part VI — Conceptual examples

These three walkthroughs test the architecture. They introduce no components beyond those already justified.

## Example 1 — Rewriting a selected paragraph

|  |  |
| --- | --- |
| **Writer does** | Selects a paragraph in Chapter 3 and chooses Rewrite from the floating menu. |
| **Browser** | Records document, buffer version, selection anchors and the exact text snapshot; takes the surrounding paragraph window as local context; adds any attached style note; shows the manifest (selection, window, style note, sizes). |
| **Service** | Validates the request, fits context to the model's window (selection never trimmed, anything dropped is reported), builds the prompt from the versioned rewrite template, streams from the configured provider. |
| **LLM needed?** | Yes: one call. Everything else is ordinary code. |
| **Context used** | The selection, a bounded window of neighbours, and only the files the writer attached. |
| **Writer sees** | Text streaming into the proposal panel, then a word-level diff against the original. Buttons: Accept, Edit, Try again, Reject. A “View exact prompt” link. |
| **On Accept** | The browser confirms the snapshot still matches the text at the anchor, applies one editor transaction (one Undo reverses it), and autosave writes the file. |
| **Failure paths** | Cancel aborts the provider call. If the writer edited the paragraph meanwhile, Accept is disabled with “selection changed” and offers to re-run. If the output fails checks (empty, wildly longer, leaked preamble), the raw text and reason are shown and nothing is applied. If the model is offline, the action is disabled with the reason and typing continues unaffected. |

## Example 2 — Asking a question about a character or an earlier chapter

**In the MVP.** The writer opens the chat panel, attaches `characters/marcus.md` and `chapter-02.md` as chips, and asks, “What does Marcus know about the fire?” The manifest shows both files and their sizes. One model call answers from the attached text. The answer is advisory: with no retrieval layer, nothing validates citations, and the interface says the answer rests only on the attached files. The writer controls what the model saw and can add the file it missed.

**After retrieval exists (Milestone 4).** The same question, with no files attached, is recognised as a manuscript question and routed to cited-answer mode:

1. **Search (code):** look up “Marcus” and his aliases from the writer's notes, plus “fire” and related terms, in the lexical index; rank; take the top passages that fit the budget.
2. **Answer (one model call):** the model answers only from those passages, quoting and citing.
3. **Validate (code):** every citation must resolve to a file and range, and every quote must appear there; failures are dropped.

|  |  |
| --- | --- |
| **LLM needed?** | One call for the answer; search and validation are code. |
| **Context used** | Retrieved passages with their sources; the manifest lists them and the search terms used. |
| **Writer sees** | A short answer with numbered citations that open the passage in a peek view; “searched 214 passages across 18 files, used 9”; and, if appropriate, “No passage shows Marcus learning about the fire before chapter 11.” |
| **Insufficient evidence** | “No passage settles this,” with the coverage statement. Never a guess. |

## Example 3 — Investigating a continuity contradiction across a large manuscript

The writer asks: “Is there anywhere that conflicts with Elena being left-handed?” This is a *fixed pipeline*, not an agent, because every step is known before the question is asked.

1. **Scope (code, with the writer's notes):** resolve “Elena” to her aliases from her character note; derive an attribute vocabulary (left, right, hand, wrote, gripped) from a small deterministic list. A single cheap model call may propose extra terms, but code does the matching.
2. **Gather (code):** lexical search for passages containing Elena's name or pronoun context near hand-related terms; deduplicate; rank; cap at a fixed number so cost is bounded and shown in advance.
3. **Extract (one model call per passage):** for each candidate, return structured output, schema-validated: whether handedness is mentioned, the claim (left, right, ambiguous, none) and the exact supporting quote. Code verifies that the quote exists in the passage; if not, the item is discarded. A malformed result gets one repair attempt, then the passage is skipped and counted.
4. **Compare (code):** group claims by entity and attribute; a conflict exists where both left and right appear. No model decides this.
5. **Report (code or one summarising call):** render each finding with its quote, file, range and an Open link. Any prose summary is generated only from the validated findings.

|  |  |
| --- | --- |
| **LLM needed?** | Yes, for reading each passage (step 3) and optionally summarising (step 5); search, comparison and validation are code. Number of calls is bounded by the cap plus one. |
| **Context used** | One passage at a time during extraction, so small context windows and modest models suffice. |
| **Writer sees** | Progress (“checked 23 of 31 passages”), a cancel button, then findings such as “Chapter 3: signs the letter with her left hand” beside “Chapter 14: her right hand steadied the pen,” each opening its source. Per finding: Dismiss, or Mark intentional. |
| **What the app says it cannot know** | It reports its coverage and notes that passages never explicitly mentioning hands cannot be found this way. Silence is not proof of consistency. |
| **Failure paths** | Skipped passages are listed. A stale index is flagged and offers a rebuild. Cancelling keeps the findings so far. |

**Why this is not an agent.** The sequence of steps never depends on what earlier steps discovered, so there is nothing for a planner to decide. A question like “Does anything in the book make the timeline impossible?” is different: the needed searches depend on what is found. That is the kind of question the conditional investigator in §25 would address, if evidence ever justifies it.

**What the examples validate.** All three reuse the same gateway, context manifest and citation machinery; none requires an agent, a vector server or autonomous file access; and each shows where a deterministic step replaces something a more fashionable design would hand to a model. The architecture asks the model to do the things only a model can do (rewrite prose, read a passage, summarise evidence) and asks ordinary code to do everything else.
