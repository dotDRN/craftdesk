# AI Providers, Local & Cloud Setup, Security & Failover

CraftDesk supports **100% offline local inference via Ollama**, **cloud LLM APIs**, or a **hybrid setup** where cloud models handle complex drafting and local Ollama serves as an automatic zero-cost fallback.

---

## 1. Supported Provider Presets (`backend/ai/providers/catalog.py`)

| `provider_type` | Label | Default Base URL | API Key Required? | Notes |
| :--- | :--- | :--- | :---: | :--- |
| `ollama` | **Ollama (Local)** | `http://localhost:11434` | No | Local chat & embeddings; supports loaded-VRAM model inspection |
| `openai` | **OpenAI (GPT)** | `https://api.openai.com/v1` | Yes | GPT-4.1, GPT-4.1 Mini, GPT-4o, GPT-4o Mini, o4-mini, o3 |
| `anthropic` | **Anthropic (Claude)** | `https://api.anthropic.com` | Yes | Claude Sonnet 4, Claude Opus 4, Claude 3.7 Sonnet, Claude 3.5 Haiku |
| `gemini` | **Google Gemini** | `https://generativelanguage.googleapis.com` | Yes | Gemini 2.5 Pro, Gemini 2.5 Flash, Gemini 2.5 Flash Lite, Gemini 2.0 Flash |
| `openrouter` | **OpenRouter** | `https://openrouter.ai/api/v1` | Yes | Unified multi-model router + live credit balance synchronization |
| `openai_compatible` | **Custom OpenAI-Compatible** | `https://api.openai.com/v1` | Yes | Works with Groq, DeepSeek, LM Studio, vLLM, or custom proxies |

---

## 2. Running Local AI with Ollama

For private, zero-cost, offline AI writing and semantic search:

1. Install [Ollama](https://ollama.com) and verify it is listening on `http://localhost:11434` (configurable via `OLLAMA_URL` in `.env`).
2. Pull a generation model and an embedding model:
   ```bash
   # Primary local writing model (curated defaults)
   ollama pull qwen3:8b
   # Alternatives:
   # ollama pull llama3.1:8b
   # ollama pull gemma3:12b

   # Semantic embedding model for Hybrid RAG + Stage 1b intent routing
   ollama pull nomic-embed-text
   ```
3. Open **Settings → AI Providers** in the app:
   - Click **Test Connection** to verify the Ollama daemon and selected model are reachable (`POST /api/providers/{id}/test`).
   - Click **Discover Models** (`GET /api/providers/{id}/models`) to populate every model already downloaded in your local Ollama instance.
   - View currently warm/loaded models in VRAM (`GET /api/providers/{id}/loaded`).
   - *(Optional)* Designate a smaller **Utility Model** (`utility_model` / `is_utility`) for background conversation title generation, rolling summaries, and document abstracts.

---

## 3. Running Cloud AI Providers

1. Open **Settings → AI Providers → Add Provider**.
2. Select a preset (`OpenAI`, `Anthropic`, `Google Gemini`, `OpenRouter`, or `Custom OpenAI-Compatible`).
3. Paste your API key, customize the Base URL if using a custom endpoint (e.g., Groq, DeepSeek, vLLM), and select enabled models with context windows.
4. Click **Test Connection** to verify authentication and clear any prior quota lock.

### Encrypted Credential Vault (`backend/config/credential_vault.py`)

Cloud API keys are never persisted in plaintext or returned to the UI (`api_key_masked` returns masked previews only):
- Stored values use the `enc:v1:` envelope: `16-byte random salt` + `16-byte random nonce` + `32-byte HMAC-SHA256 tag` + ciphertext.
- Key derivation uses **PBKDF2-HMAC-SHA256** (`100,000` iterations) with a SHA-256 counter-mode keystream.
- The master seed defaults to `<hostname>:<username>:writing-ai-vault-v1`, or can be pinned explicitly via the `WRITING_STUDIO_SECRET_KEY` environment variable.

---

## 4. Model Routing, Failover & Quota Management

Implemented across `backend/services/ai_routing.py` and `backend/services/quota_service.py`:

### Failover Modes & Candidate Chain
- Each provider stores a `fallback_priority` (lower runs first) and `enabled_models`.
- Routing preferences (`PUT /api/providers/routing-preferences`) let you configure:
  - **`fallback_mode`**: `"auto"`, `"cheaper_or_local"`, or `"ask"`
  - **`fallback_chain`**: Ordered explicit `[ { provider_id, model } ]` list
  - **Surface overrides**: Distinct preferred models for **`interaction_bar_model`** and **`chat_model`**
- During streaming, if a provider throws `AIProviderRateLimitError` or `AIProviderCreditsExhaustedError`, `handle_failover_exception` marks the model's quota state in `model_quota_state` (parsing `Retry-After` or ISO/duration reset headers via `parse_duration_seconds`) and transparently switches to the next healthy candidate, emitting a `model_switched` SSE event to the UI.

### Cost Estimation, Budgets & OpenRouter Credits
- `infer_model_metadata()` and `estimate_cost_usd()` track per-request estimated spend into `ai_usage_logs` (`0.0` for local Ollama).
- Providers support configurable spending caps (`budget_type`, `budget_limit`, `budget_period`), checked before dispatching requests.
- For **OpenRouter** providers, `ProviderService.get_quota_status()` fetches live account key limits and remaining credits (30-second cache) and syncs them into `model_quota_state`.
- Exhausted locks can be cleared manually anytime via `POST /api/providers/{provider_id}/reset-quota-status` or by re-testing the provider.
