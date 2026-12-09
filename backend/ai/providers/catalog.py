from datetime import datetime, timezone
import re
import time
from typing import Any, Dict, List, Optional


LOCAL_PROVIDER_TYPES = frozenset({"ollama"})

PROVIDER_PRESETS: List[Dict[str, Any]] = [
    {
        "provider_type": "ollama",
        "label": "Ollama (Local)",
        "default_base_url": "http://localhost:11434",
        "requires_api_key": False,
        "is_local": True,
        "description": "Private local models running on your machine via Ollama.",
        "curated_models": [
            {
                "id": "qwen3:8b",
                "label": "Qwen 3 8B",
                "context_window": 32768,
                "input_price_per_1m": 0.0,
                "output_price_per_1m": 0.0,
            },
            {
                "id": "llama3.1:8b",
                "label": "Llama 3.1 8B",
                "context_window": 131072,
                "input_price_per_1m": 0.0,
                "output_price_per_1m": 0.0,
            },
            {
                "id": "gemma3:12b",
                "label": "Gemma 3 12B",
                "context_window": 131072,
                "input_price_per_1m": 0.0,
                "output_price_per_1m": 0.0,
            },
        ],
    },
    {
        "provider_type": "openai",
        "label": "OpenAI (GPT)",
        "default_base_url": "https://api.openai.com/v1",
        "requires_api_key": True,
        "is_local": False,
        "description": "GPT-4.1, GPT-4o, and o-series reasoning models.",
        "curated_models": [
            {
                "id": "gpt-4.1",
                "label": "GPT-4.1",
                "context_window": 1047576,
                "input_price_per_1m": 2.0,
                "output_price_per_1m": 8.0,
            },
            {
                "id": "gpt-4.1-mini",
                "label": "GPT-4.1 Mini",
                "context_window": 1047576,
                "input_price_per_1m": 0.4,
                "output_price_per_1m": 1.6,
            },
            {
                "id": "gpt-4o",
                "label": "GPT-4o",
                "context_window": 128000,
                "input_price_per_1m": 2.5,
                "output_price_per_1m": 10.0,
            },
            {
                "id": "gpt-4o-mini",
                "label": "GPT-4o Mini",
                "context_window": 128000,
                "input_price_per_1m": 0.15,
                "output_price_per_1m": 0.6,
            },
            {
                "id": "o4-mini",
                "label": "o4-mini (Reasoning)",
                "context_window": 200000,
                "input_price_per_1m": 1.1,
                "output_price_per_1m": 4.4,
            },
            {
                "id": "o3",
                "label": "o3 (Reasoning)",
                "context_window": 200000,
                "input_price_per_1m": 2.0,
                "output_price_per_1m": 8.0,
            },
        ],
    },
    {
        "provider_type": "anthropic",
        "label": "Anthropic (Claude)",
        "default_base_url": "https://api.anthropic.com",
        "requires_api_key": True,
        "is_local": False,
        "description": "Claude Sonnet, Opus, and Haiku via Messages API.",
        "curated_models": [
            {
                "id": "claude-sonnet-4-20250514",
                "label": "Claude Sonnet 4",
                "context_window": 200000,
                "input_price_per_1m": 3.0,
                "output_price_per_1m": 15.0,
            },
            {
                "id": "claude-opus-4-20250514",
                "label": "Claude Opus 4",
                "context_window": 200000,
                "input_price_per_1m": 15.0,
                "output_price_per_1m": 75.0,
            },
            {
                "id": "claude-3-7-sonnet-latest",
                "label": "Claude 3.7 Sonnet",
                "context_window": 200000,
                "input_price_per_1m": 3.0,
                "output_price_per_1m": 15.0,
            },
            {
                "id": "claude-3-5-haiku-latest",
                "label": "Claude 3.5 Haiku",
                "context_window": 200000,
                "input_price_per_1m": 0.8,
                "output_price_per_1m": 4.0,
            },
        ],
    },
    {
        "provider_type": "gemini",
        "label": "Google Gemini",
        "default_base_url": "https://generativelanguage.googleapis.com",
        "requires_api_key": True,
        "is_local": False,
        "description": "Gemini 2.5 Pro & Flash via Google AI Studio API.",
        "curated_models": [
            {
                "id": "gemini-2.5-pro",
                "label": "Gemini 2.5 Pro",
                "context_window": 1048576,
                "input_price_per_1m": 1.25,
                "output_price_per_1m": 10.0,
            },
            {
                "id": "gemini-2.5-flash",
                "label": "Gemini 2.5 Flash",
                "context_window": 1048576,
                "input_price_per_1m": 0.15,
                "output_price_per_1m": 0.6,
            },
            {
                "id": "gemini-2.5-flash-lite",
                "label": "Gemini 2.5 Flash Lite",
                "context_window": 1048576,
                "input_price_per_1m": 0.075,
                "output_price_per_1m": 0.3,
            },
            {
                "id": "gemini-2.0-flash",
                "label": "Gemini 2.0 Flash",
                "context_window": 1048576,
                "input_price_per_1m": 0.1,
                "output_price_per_1m": 0.4,
            },
        ],
    },
    {
        "provider_type": "openrouter",
        "label": "OpenRouter",
        "default_base_url": "https://openrouter.ai/api/v1",
        "requires_api_key": True,
        "is_local": False,
        "description": "Unified gateway with real-time credit balance tracking.",
        "curated_models": [
            {
                "id": "anthropic/claude-sonnet-4",
                "label": "Claude Sonnet 4 (OR)",
                "context_window": 200000,
                "input_price_per_1m": 3.0,
                "output_price_per_1m": 15.0,
            },
            {
                "id": "google/gemini-2.5-flash",
                "label": "Gemini 2.5 Flash (OR)",
                "context_window": 1048576,
                "input_price_per_1m": 0.15,
                "output_price_per_1m": 0.6,
            },
            {
                "id": "openai/gpt-4.1",
                "label": "GPT-4.1 (OR)",
                "context_window": 1047576,
                "input_price_per_1m": 2.0,
                "output_price_per_1m": 8.0,
            },
            {
                "id": "deepseek/deepseek-chat-v3-0324",
                "label": "DeepSeek V3",
                "context_window": 65536,
                "input_price_per_1m": 0.3,
                "output_price_per_1m": 0.9,
            },
        ],
    },
    {
        "provider_type": "openai_compatible",
        "label": "Custom OpenAI-Compatible",
        "default_base_url": "https://api.openai.com/v1",
        "requires_api_key": True,
        "is_local": False,
        "description": "Any OpenAI-compatible gateway (Groq, DeepSeek, LM Studio, vLLM).",
        "curated_models": [],
    },
]

_PRESET_BY_TYPE: Dict[str, Dict[str, Any]] = {
    p["provider_type"]: p for p in PROVIDER_PRESETS
}


def get_default_base_url(provider_type: str) -> str:
    preset = _PRESET_BY_TYPE.get(provider_type)
    if preset:
        return str(preset["default_base_url"])
    return "https://api.openai.com/v1"


def is_local_provider_type(provider_type: str) -> bool:
    return provider_type in LOCAL_PROVIDER_TYPES


def infer_model_metadata(provider_type: str, model_id: str) -> Dict[str, Any]:
    """Infers context window and approximate per-1M USD token pricing for known models."""
    clean = (model_id or "").strip()
    lower = clean.lower()

    if provider_type in LOCAL_PROVIDER_TYPES:
        return {
            "context_window": 32768 if "qwen3" in lower else 12288,
            "input_price_per_1m": 0.0,
            "output_price_per_1m": 0.0,
        }

    # Check exact match in curated catalog first
    for preset in PROVIDER_PRESETS:
        for item in preset.get("curated_models", []):
            if item["id"].lower() == lower:
                return {
                    "context_window": item["context_window"],
                    "input_price_per_1m": item["input_price_per_1m"],
                    "output_price_per_1m": item["output_price_per_1m"],
                }

    # Prefix / family heuristics
    if "claude-" in lower or lower.startswith("anthropic/claude"):
        if "opus" in lower:
            return {"context_window": 200000, "input_price_per_1m": 15.0, "output_price_per_1m": 75.0}
        if "haiku" in lower:
            return {"context_window": 200000, "input_price_per_1m": 0.8, "output_price_per_1m": 4.0}
        return {"context_window": 200000, "input_price_per_1m": 3.0, "output_price_per_1m": 15.0}

    if "gemini-" in lower:
        if "flash-lite" in lower:
            return {"context_window": 1048576, "input_price_per_1m": 0.075, "output_price_per_1m": 0.3}
        if "flash" in lower:
            return {"context_window": 1048576, "input_price_per_1m": 0.15, "output_price_per_1m": 0.6}
        return {"context_window": 1048576, "input_price_per_1m": 1.25, "output_price_per_1m": 10.0}

    if "gpt-4.1-mini" in lower or "gpt-4.1-nano" in lower:
        return {"context_window": 1047576, "input_price_per_1m": 0.4, "output_price_per_1m": 1.6}
    if "gpt-4.1" in lower:
        return {"context_window": 1047576, "input_price_per_1m": 2.0, "output_price_per_1m": 8.0}
    if "gpt-4o-mini" in lower:
        return {"context_window": 128000, "input_price_per_1m": 0.15, "output_price_per_1m": 0.6}
    if "gpt-4o" in lower or "gpt-4-turbo" in lower or "gpt-5" in lower:
        return {"context_window": 128000, "input_price_per_1m": 2.5, "output_price_per_1m": 10.0}
    if re.search(r"(?:^|/)(?:o1|o3|o4)(?:[-]|$)", lower):
        if "mini" in lower:
            return {"context_window": 200000, "input_price_per_1m": 1.1, "output_price_per_1m": 4.4}
        return {"context_window": 200000, "input_price_per_1m": 2.0, "output_price_per_1m": 8.0}
    if "deepseek" in lower:
        return {"context_window": 65536, "input_price_per_1m": 0.3, "output_price_per_1m": 0.9}
    if "gpt-3.5" in lower:
        return {"context_window": 16384, "input_price_per_1m": 0.5, "output_price_per_1m": 1.5}

    return {"context_window": 32768, "input_price_per_1m": 1.0, "output_price_per_1m": 3.0}


def estimate_cost_usd(
    provider_type: str,
    model_id: str,
    prompt_tokens: int,
    completion_tokens: int,
    *,
    input_price_per_1m: Optional[float] = None,
    output_price_per_1m: Optional[float] = None,
) -> float:
    if is_local_provider_type(provider_type):
        return 0.0
    meta = infer_model_metadata(provider_type, model_id)
    in_price = (
        float(input_price_per_1m)
        if input_price_per_1m is not None
        else float(meta["input_price_per_1m"])
    )
    out_price = (
        float(output_price_per_1m)
        if output_price_per_1m is not None
        else float(meta["output_price_per_1m"])
    )
    cost = (max(0, prompt_tokens) / 1_000_000.0) * in_price + (
        max(0, completion_tokens) / 1_000_000.0
    ) * out_price
    return round(cost, 6)


_DURATION_TOKEN_RE = re.compile(r"(\d+(?:\.\d+)?)(ms|s|m|h|d)", re.IGNORECASE)


def parse_duration_seconds(raw: Optional[str]) -> Optional[float]:
    """Parses OpenAI/Anthropic duration strings ('1s', '500ms', '6m0s', '16') or ISO timestamps into seconds from now."""
    if not raw:
        return None
    text = str(raw).strip()
    if not text:
        return None

    # Plain numeric seconds
    try:
        val = float(text)
        if val >= 0:
            return val
    except ValueError:
        pass

    # ISO-8601 timestamp (e.g. Anthropic's anthropic-ratelimit-*-reset)
    if "T" in text and ("-" in text or ":" in text):
        try:
            iso = text.replace("Z", "+00:00")
            dt = datetime.fromisoformat(iso)
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            delta = dt.timestamp() - time.time()
            return max(0.0, delta)
        except ValueError:
            pass

    # Go-style duration tokens: '1h2m3s', '6m0s', '500ms'
    matches = _DURATION_TOKEN_RE.findall(text)
    if matches:
        total = 0.0
        for num_str, unit in matches:
            num = float(num_str)
            u = unit.lower()
            if u == "ms":
                total += num / 1000.0
            elif u == "s":
                total += num
            elif u == "m":
                total += num * 60.0
            elif u == "h":
                total += num * 3600.0
            elif u == "d":
                total += num * 86400.0
        return total

    return None
