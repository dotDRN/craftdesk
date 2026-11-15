# Task Dependency Graph & Execution Order

**Project:** Local AI Writing Studio  
**Date:** 2026-10-14  

---

## 1. Dependency Graph (Mermaid DAG)

```mermaid
flowchart TD
    subgraph M0 ["M0: Repository Stabilization"]
        M0_T01["M0-T01: Repo Baseline"]
        M0_T02["M0-T02: Backend Stabilization"]
        M0_T03["M0-T03: Frontend Contract Alignment"]
        M0_T04["M0-T04: Test Baseline & Config"]
        
        M0_T01 --> M0_T02
        M0_T01 --> M0_T03
        M0_T02 --> M0_T04
    end

    subgraph M1 ["M1: Filesystem & Editor Integrity"]
        M1_T01["M1-T01: Format Integrity Tests"]
        M1_T02["M1-T02: Autosave & Recovery"]
        M1_T03["M1-T03: Filesystem Conflict Handling"]
        
        M0_T03 --> M1_T01
        M1_T01 --> M1_T02
        M1_T02 --> M1_T03
    end

    subgraph M2 ["M2: AI Gateway & Streaming"]
        M2_T01["M2-T01: AI Gateway Hardening"]
        M2_T02["M2-T02: Prompt Template Engine"]
        M2_T03["M2-T03: Backend Streaming Route"]
        M2_T04["M2-T04: Frontend Streaming Client"]
        
        M0_T04 --> M2_T01
        M0_T04 --> M2_T02
        M2_T01 --> M2_T03
        M2_T02 --> M2_T03
        M2_T03 --> M2_T04
    end

    subgraph M3 ["M3: First Complete AI Editing Workflow"]
        M3_T01["M3-T01: Selection Capture"]
        M3_T02["M3-T02: Proposal & Diff Panel"]
        M3_T03["M3-T03: Accept, Reject & Undo"]
        
        M1_T03 --> M3_T01
        M2_T04 --> M3_T01
        M3_T01 --> M3_T02
        M3_T02 --> M3_T03
    end

    subgraph M4 ["M4: Additional Operations"]
        M4_T01["M4-T01: Editing Operations Registry"]
        M3_T03 --> M4_T01
    end

    subgraph M5 ["M5: Context & AI Workspace"]
        M5_T01["M5-T01: Context Manifest"]
        M5_T02["M5-T02: AI Workspace Chat"]
        
        M3_T03 --> M5_T01
        M5_T01 --> M5_T02
        M4_T01 --> M5_T02
    end

    subgraph M6 ["M6: Reliability & Release"]
        M6_T01["M6-T01: MVP Release Acceptance"]
        M5_T02 --> M6_T01
    end
```

---

## 2. Comprehensive Task Matrix

| Task ID | Task Title | Prerequisites | Blocks | Phase / Milestone |
|---|---|---|---|---|
| **`M0-T01`** | Repository Baseline & Environment Validation | None | `M0-T02`, `M0-T03` | M0: Repo Stabilization |
| **`M0-T02`** | Backend Stabilization & Dead Route Cleanup | `M0-T01` | `M0-T04` | M0: Repo Stabilization |
| **`M0-T03`** | Frontend Contract Alignment & Dead Store Removal | `M0-T01` | `M1-T01` | M0: Repo Stabilization |
| **`M0-T04`** | Backend Test Baseline & Configuration Management | `M0-T02` | `M2-T01`, `M2-T02` | M0: Repo Stabilization |
| **`M1-T01`** | Format Adapter Verification & Round-Trip Tests | `M0-T03` | `M1-T02` | M1: Filesystem & Editor |
| **`M1-T02`** | Safe Autosave, Dirty Tracking & Draft Recovery | `M1-T01` | `M1-T03` | M1: Filesystem & Editor |
| **`M1-T03`** | External Edit Detection & Conflict Resolution | `M1-T02` | `M3-T01` | M1: Filesystem & Editor |
| **`M2-T01`** | AI Provider Protocol Hardening & Resilience | `M0-T04` | `M2-T03` | M2: AI Gateway |
| **`M2-T02`** | Prompt Template Engine Hardening | `M0-T04` | `M2-T03` | M2: AI Gateway |
| **`M2-T03`** | Backend Streaming Endpoints & Request Validation | `M2-T01`, `M2-T02` | `M2-T04` | M2: AI Gateway |
| **`M2-T04`** | Frontend Streaming Client & Abort Handling | `M2-T03` | `M3-T01` | M2: AI Gateway |
| **`M3-T01`** | Selection Capture & Floating Action Trigger | `M1-T03`, `M2-T04` | `M3-T02` | M3: AI Editing Workflow |
| **`M3-T02`** | Proposal Review Panel & Word-Level Diff | `M3-T01` | `M3-T03` | M3: AI Editing Workflow |
| **`M3-T03`** | Atomic Acceptance, Rejection & Stale Check | `M3-T02` | `M4-T01`, `M5-T01` | M3: AI Editing Workflow |
| **`M4-T01`** | Editing Operations Registry & Prompt Expansion | `M3-T03` | `M5-T02` | M4: Operations Expansion |
| **`M5-T01`** | Context Manifest & Explicit File Attachment | `M3-T03` | `M5-T02` | M5: Context & Workspace |
| **`M5-T02`** | AI Workspace (Chat Panel) | `M5-T01`, `M4-T01` | `M6-T01` | M5: Context & Workspace |
| **`M6-T01`** | MVP Release Acceptance & Verification | `M5-T02` | Release | M6: Release Acceptance |

---

## 3. Cycle & Dependency Verification

- **Acyclicity (DAG):** Every edge strictly points forward from earlier milestones to subsequent milestones or within the same milestone. No circular dependencies exist.
- **Topological Sorting Order:**  
  `M0-T01` ➔ `M0-T02` ➔ `M0-T03` ➔ `M0-T04` ➔ `M1-T01` ➔ `M1-T02` ➔ `M1-T03` ➔ `M2-T01` ➔ `M2-T02` ➔ `M2-T03` ➔ `M2-T04` ➔ `M3-T01` ➔ `M3-T02` ➔ `M3-T03` ➔ `M4-T01` ➔ `M5-T01` ➔ `M5-T02` ➔ `M6-T01`.
- **Parallelization Opportunities:**
  - `M1-T01` (Frontend Editor) and `M2-T01` (Backend AI) can be executed concurrently once `M0` is verified.
- **Immediate Next Action:** Execute task `M0-T01`.
