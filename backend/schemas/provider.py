import json
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, ConfigDict


class EnabledModelItem(BaseModel):
    id: str
    label: Optional[str] = None
    context_window: Optional[int] = None
    input_price_per_1m: Optional[float] = None
    output_price_per_1m: Optional[float] = None


class ProviderBase(BaseModel):
    name: str
    provider_type: str  # 'ollama', 'openai', 'anthropic', 'gemini', 'openrouter', 'openai_compatible'
    base_url: Optional[str] = None
    default_model: str
    context_window: Optional[int] = 12288
    utility_model: Optional[str] = None
    enabled_models: Optional[List[EnabledModelItem]] = None
    fallback_priority: int = 100
    budget_type: str = "none"
    budget_limit: Optional[float] = None
    budget_period: str = "monthly"


class ProviderCreate(ProviderBase):
    api_key: Optional[str] = None
    is_utility: bool = False


class ProviderUpdate(BaseModel):
    name: Optional[str] = None
    base_url: Optional[str] = None
    default_model: Optional[str] = None
    api_key: Optional[str] = None
    context_window: Optional[int] = None
    utility_model: Optional[str] = None
    enabled_models: Optional[List[EnabledModelItem]] = None
    fallback_priority: Optional[int] = None
    budget_type: Optional[str] = None
    budget_limit: Optional[float] = None
    budget_period: Optional[str] = None


class ProviderResponse(ProviderBase):
    id: str
    is_active: bool
    is_utility: bool = False
    has_api_key: bool = False
    api_key_hint: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)

    @classmethod
    def from_orm_provider(cls, obj: Any, raw_decrypted_key: Optional[str] = None) -> "ProviderResponse":
        raw_enabled = getattr(obj, "enabled_models", None)
        parsed_models: Optional[List[EnabledModelItem]] = None
        if isinstance(raw_enabled, str) and raw_enabled.strip():
            try:
                loaded = json.loads(raw_enabled)
                if isinstance(loaded, list):
                    parsed_models = [
                        EnabledModelItem(**m) if isinstance(m, dict) else EnabledModelItem(id=str(m))
                        for m in loaded
                    ]
            except Exception:
                parsed_models = None
        elif isinstance(raw_enabled, list):
            parsed_models = [
                m if isinstance(m, EnabledModelItem) else EnabledModelItem(**m)
                for m in raw_enabled
            ]

        has_key = bool(raw_decrypted_key and raw_decrypted_key.strip())
        hint: Optional[str] = None
        if has_key and raw_decrypted_key:
            trimmed = raw_decrypted_key.strip()
            if len(trimmed) >= 8:
                hint = f"{trimmed[:3]}...{trimmed[-4:]}"
            else:
                hint = "***"

        return cls(
            id=obj.id,
            name=obj.name,
            provider_type=obj.provider_type,
            base_url=obj.base_url,
            default_model=obj.default_model,
            context_window=obj.context_window,
            utility_model=obj.utility_model,
            enabled_models=parsed_models,
            fallback_priority=getattr(obj, "fallback_priority", 100) or 100,
            budget_type=getattr(obj, "budget_type", "none") or "none",
            budget_limit=getattr(obj, "budget_limit", None),
            budget_period=getattr(obj, "budget_period", "monthly") or "monthly",
            is_active=bool(obj.is_active),
            is_utility=bool(obj.is_utility),
            has_api_key=has_key,
            api_key_hint=hint,
        )


class RoutingModelRef(BaseModel):
    provider_id: str
    model: str


class RoutingPreferencesUpdate(BaseModel):
    fallback_mode: Optional[str] = None
    fallback_chain: Optional[List[RoutingModelRef]] = None
    interaction_bar_model: Optional[RoutingModelRef] = None
    chat_model: Optional[RoutingModelRef] = None


class ProviderTestResponse(BaseModel):
    id: str
    connected: bool
    model_available: bool
    status: str  # 'ok' or 'error'
    error_type: Optional[str] = None
    message: str
