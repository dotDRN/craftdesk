# Local AI Writing Studio — Implementation Playbook

This folder is a repository-specific system for building Local AI Writing Studio with Antigravity **one verified task at a time**. It was produced on 2026-10-14 from an inspection of commit `dbc8f85` (branch `dev`).

It contains planning documents and ready-to-paste task prompts. It does **not** contain application code.

## Contents

| File | Purpose |
|---|---|
| [00_REPOSITORY_ASSESSMENT.md](00_REPOSITORY_ASSESSMENT.md) | What actually exists, what is broken, what is only documented. Evidence-based. |
| [01_TARGET_ARCHITECTURE.md](01_TARGET_ARCHITECTURE.md) | The architecture every task must respect, including the document-authority table. |
| [02_IMPLEMENTATION_ROADMAP.md](02_IMPLEMENTATION_ROADMAP.md) | Milestones M0–M7: objectives, tasks, acceptance criteria, exclusions. |
| [03_TASK_DEPENDENCY_GRAPH.md](03_TASK_DEPENDENCY_GRAPH.md) | Task prerequisites, execution order, cycle check. |
| [04_OPEN_QUESTIONS.md](04_OPEN_QUESTIONS.md) | Decisions that need your input, with the default each task assumes. |
| [templates/ANTIGRAVITY_TASK_TEMPLATE.md](templates/ANTIGRAVITY_TASK_TEMPLATE.md) | Template for writing new task prompts. |
| [templates/IMPLEMENTATION_REPORT_TEMPLATE.md](templates/IMPLEMENTATION_REPORT_TEMPLATE.md) | Template every coding session must use for its completion report. |
| [tasks/](tasks/) | One standalone prompt per task. |
| [reports/](reports/) | Completion reports written by coding sessions (`<TASK-ID>-REPORT.md`). |
| [progress/IMPLEMENTATION_STATUS.md](progress/IMPLEMENTATION_STATUS.md) | The single status tracker. |

## How to run the playbook

### 1. Pick the next task
Open [progress/IMPLEMENTATION_STATUS.md](progress/IMPLEMENTATION_STATUS.md). Choose the **first task in the recommended order whose status is `READY`**. A task is `READY` only when every prerequisite is `VERIFIED`.

At the start, the only `READY` task is **M0-T01 — Repository Baseline**.

### 2. Start a fresh Antigravity session
Use a new conversation for each task. This keeps context small and forces the session to rely on the repository and the reports instead of memory.

### 3. Paste the task prompt
Open the task file in [tasks/](tasks/) and paste its **entire contents** as your message. Do not paraphrase it; the safety rules and stop conditions are part of the prompt.

### 4. Let the session work, then review the report
The session must:
1. read prerequisite reports,
2. confirm prerequisites are `VERIFIED`,
3. implement only that task,
4. run the verification commands,
5. write `reports/<TASK-ID>-REPORT.md`,
6. update its row in the status tracker,
7. stop.

Review the report. Check in particular:
- the **commands executed and their actual output** (not "should pass"),
- the list of files modified (anything unexpected?),
- the **manual verification steps** it could not perform itself.

### 5. Perform manual checks and set the final status
Many tasks involve browser behaviour (File System Access API, Lexical) that a coding session may not be able to observe. When a report lists manual steps, perform them using a **scratch folder, never your real manuscripts**, then:
- all checks pass → set the task to `VERIFIED` in the tracker,
- something fails → set it to `FAILED` and follow step 6.

### 6. Handling failures
- Do **not** continue to dependent tasks.
- Ask a new session to create a repair task from the template, named `<TASK-ID>-FIX-<n>` (for example `M1-T01-FIX-1.md`), scoped to the failure only. Add it to the tracker as a prerequisite of whatever depended on the failed task.
- If a session reports `BLOCKED` because of an architectural conflict, resolve it in [04_OPEN_QUESTIONS.md](04_OPEN_QUESTIONS.md) first (or with an ADR in `docs/`), then re-run.

### 7. Commit
After a task is `VERIFIED`, commit its changes (including its report and tracker update) as one commit, e.g. `M0-T02: remove stale project/document imports`. One task per commit makes regressions easy to bisect.

### 8. Resuming after a context reset
Everything needed lives in the repository:
1. Open the tracker; find the last `VERIFIED` task and the next `READY` one.
2. Read the latest reports for known limitations and follow-up tasks.
3. Start a fresh session with the next task prompt.

## Status vocabulary

| Status | Meaning |
|---|---|
| `BLOCKED` | A prerequisite is not `VERIFIED`, or an open question/defect prevents work. |
| `READY` | All prerequisites `VERIFIED`; can be started. |
| `IN_PROGRESS` | A session is working on it. |
| `IMPLEMENTED` | Code done and automated checks pass, but required manual verification is pending. |
| `VERIFIED` | Every required check (automated and manual) actually passed. |
| `FAILED` | A required check failed; a repair task is needed. |
| `DEFERRED` | Intentionally postponed (post-MVP or awaiting a decision). |

## Adding new tasks
Copy [templates/ANTIGRAVITY_TASK_TEMPLATE.md](templates/ANTIGRAVITY_TASK_TEMPLATE.md), give it a unique ID, list prerequisite IDs that exist, add a row to the tracker and an edge to [03_TASK_DEPENDENCY_GRAPH.md](03_TASK_DEPENDENCY_GRAPH.md). Keep the shared rules section intact.
