# Backend REST & SSE API Reference

The FastAPI server exposes **54 mounted routes** across 7 domain modules (plus `/health`).

- **Default Base URL:** `http://127.0.0.1:8000` (auto-selects a free port in `8000..8025` when launched via `scripts/launch.mjs` or the Tauri production wrapper).
- **Interactive OpenAPI Docs (Dev):** `http://127.0.0.1:8000/docs`

---

## 1. Health & Connectivity

| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/health` | Basic liveness check (`status`, `version`, `environment`) |
| `GET` | `/api/health` | Same health payload under `/api` prefix for frontend proxy |
| `GET` | `/api/hello` | Minimal greeting endpoint (`{"message": "Backend is running"}`) |

---

## 2. AI Orchestration, Chat & Streaming (`/api/ai`)

| Method | Path | Mode | Description |
| :--- | :--- | :---: | :--- |
| `GET` | `/api/ai/capabilities` | JSON | Lists registered capabilities in the universal orchestrator |
| `GET` | `/api/ai/tools` | JSON | Lists all **41** registered editor, file & memory tools with permission domains and `is_read_only` / `is_destructive` flags |
| `POST` | `/api/ai/chat` | SSE | Multi-turn workspace chat supporting `ask`, `brainstorm`, `plan`, `research` modes, RAG context, canon & attachments |
| `POST` | `/api/ai/rewrite` | SSE | Targeted inline prose operations (`rewrite`, `grammar`, `improve_description`, `expand`, `condense`) |
| `POST` | `/api/ai/interact` | SSE | Universal interaction bar & multi-step agent endpoint (2-stage intent router, RAG, web search, memory capture & tool proposals) |
| `POST` | `/api/ai/interact/continue` | SSE | Resumes a multi-step agent session after client-executed tool results return |

### SSE Event Types

Streams yield `text/event-stream` frames containing JSON payloads with a `type` discriminator (including token `delta`, reasoning `thinking`, `tool_calls`, `proposal`, `context_receipt`, `model_switched` during automatic failover, `done`, and `error`).

---

## 3. Projects, Incremental Indexing, Hybrid Retrieval, Canon & Pins (`/api/projects`)

| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/api/projects` | List registered workspace projects |
| `POST` | `/api/projects/resolve` | Register or look up a project by workspace folder name/path |
| `GET` | `/api/projects/{project_id}` | Fetch project details, `system_instructions`, and active doc defaults |
| `DELETE` | `/api/projects/{project_id}` | Delete project and cascade-delete its chunks, FTS5 entries, memories, pins & chats |
| `POST` | `/api/projects/{project_id}/index/check` | Compare file SHA-256 hashes; return stale and deleted relative paths |
| `POST` | `/api/projects/{project_id}/index/sync-document` | Re-chunk, index into SQLite + FTS5, and trigger abstract/embedding updates |
| `DELETE` | `/api/projects/{project_id}/index/document` | Remove a single deleted document and its chunks/FTS rows |
| `POST` | `/api/projects/{project_id}/index/embed` | Run/trigger dense vector embedding generation for missing chunk embeddings |
| `POST` | `/api/projects/{project_id}/retrieve` | Execute FTS5 BM25 or Hybrid RRF search (`use_semantic` toggle, top-k chunks, canon & chats) |
| `GET` | `/api/projects/{project_id}/memories` | List Story Canon rules & project memories |
| `POST` | `/api/projects/{project_id}/memories` | Create a Story Canon memory item |
| `PATCH` | `/api/projects/{project_id}/memories/{memory_id}` | Update memory content, authority, priority, or status |
| `DELETE` | `/api/projects/{project_id}/memories/{memory_id}` | Remove a Story Canon memory |
| `GET` | `/api/projects/{project_id}/pins` | List pinned workspace files / external snippets |
| `POST` | `/api/projects/{project_id}/pins` | Pin a workspace file or external snippet |
| `DELETE` | `/api/projects/{project_id}/pins` | Unpin a context item |

---

## 4. Conversations & Messages (`/api/conversations`)

| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/api/conversations` | List conversations (filtered by `project_id`) |
| `POST` | `/api/conversations` | Create a new conversation thread |
| `POST` | `/api/conversations/import` | Import a conversation history payload |
| `PATCH` | `/api/conversations/{conversation_id}` | Rename conversation or update rolling summary metadata |
| `DELETE` | `/api/conversations/{conversation_id}` | Delete conversation and cascade messages / `messages_fts` |
| `GET` | `/api/conversations/{conversation_id}/messages` | Fetch ordered messages for a thread |
| `POST` | `/api/conversations/{conversation_id}/messages` | Persist a user or assistant message (`context_receipt_json`, `proposal_json`) |
| `DELETE` | `/api/conversations/{conversation_id}/messages` | Clear all messages in a conversation |
| `DELETE` | `/api/conversations/{conversation_id}/summary` | Clear the rolling summary (`rolling_summary`) for a thread |

---

## 5. AI Providers, Models, Routing & Quotas (`/api/providers`)

| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/api/providers` | List configured providers (keys are masked via `api_key_masked`, never returned raw) |
| `POST` | `/api/providers` | Create provider configuration (encrypts `api_key` via `enc:v1:`) |
| `GET` | `/api/providers/catalog` | Return curated presets (`ollama`, `openai`, `anthropic`, `gemini`, `openrouter`, `openai_compatible`) |
| `GET` | `/api/providers/quota-status` | Return current RPM/TPM cooldowns, budget spend & synced OpenRouter credits |
| `PUT` | `/api/providers/routing-preferences` | Save `fallback_mode`, `fallback_chain`, `interaction_bar_model` & `chat_model` |
| `PATCH` | `/api/providers/{provider_id}` | Update provider URL, model list, priority, key, or spend limit |
| `DELETE` | `/api/providers/{provider_id}` | Delete a provider configuration |
| `PUT` | `/api/providers/{provider_id}/active` | Set provider as primary active provider |
| `PUT` | `/api/providers/{provider_id}/utility` | Designate/toggle provider as utility model provider |
| `POST` | `/api/providers/{provider_id}/test` | Check live health/connectivity and clear active quota lock if healthy |
| `GET` | `/api/providers/{provider_id}/models` | Discover live available models (with curated fallback) |
| `GET` | `/api/providers/{provider_id}/loaded` | Query currently VRAM-loaded models for local Ollama providers |
| `POST` | `/api/providers/{provider_id}/reset-quota-status` | Clear manual/rate-limit quota locks for a provider |

---

## 6. Context File Extraction (`/api/context/extract`)

| Method | Path | Description |
| :--- | :--- | :--- |
| `POST` | `/api/context/extract` | Accepts `{ filename, content_base64 }` (up to `10 MB`) and extracts clean UTF-8 text from `.md`, `.txt`, `.html`, `.rtf`, or `.docx` (OOXML paragraphs, tables & textboxes) for AI attachment |

---

## 7. Runtime Settings (`/api/settings`)

Validated strictly (`extra="forbid"`) by `RuntimeSettingsModel` in `backend/services/runtime_settings_service.py`:

| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/api/settings` | Return current runtime settings and min/max slider bounds (`RUNTIME_SETTINGS_BOUNDS`) |
| `PUT` | `/api/settings` | Validate & merge partial runtime settings into `app_preferences` |
| `POST` | `/api/settings/reset` | Reset runtime settings back to safe defaults |

### Allowlisted Runtime Settings & Bounds

| Key | Default | Allowed Range / Type |
| :--- | :---: | :--- |
| `chunk_target_tokens` | `350` | `150 .. 1000` (`chunk_max_tokens >= chunk_target_tokens`) |
| `chunk_max_tokens` | `500` | `200 .. 1500` |
| `default_model_context_window` | `12288` | `2048 .. 200000` |
| `retrieval_default_top_k` | `8` | `1 .. 30` |
| `web_search_max_results` | `4` | `1 .. 10` |
| `token_safety_margin` | `1.15` | `1.0 .. 1.5` |
| `stream_idle_timeout_sec` | `30.0` | `5.0 .. 120.0` |
| `default_temperature` | `0.7` | `0.0 .. 2.0` |
| `cross_thread_memory_enabled` | `true` | `bool` |
| `cross_thread_max_age_days` | `30` | `0 .. 365` |

---

## 8. Storage & Maintenance (`/api/storage`)

| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/api/storage/overview` | Inspect global SQLite file size, WAL size & aggregate row counts |
| `POST` | `/api/storage/compact` | Run WAL checkpoint + SQLite `VACUUM` to reclaim disk space |
| `DELETE` | `/api/storage/usage-logs` | Prune `ai_usage_logs` (optional `?older_than_days=`) |
| `GET` | `/api/projects/{project_id}/storage` | Inspect per-project index, embeddings, memories & conversation counts |
| `POST` | `/api/projects/{project_id}/storage/clear` | Clear selected per-project targets (`targets[]`, `older_than_days`, `compact_after`) |
