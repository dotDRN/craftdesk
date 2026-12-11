import time
from typing import List, Optional, Dict, Any
from config.credential_vault import decrypt_api_key
from repositories.provider_repository import ProviderRepository
from schemas.provider import ProviderCreate, ProviderUpdate
from database.database import AIProvider
from ai.providers.ollama_provider import OllamaProvider
from ai.providers.openai_provider import OpenAICompatibleProvider
from ai.providers.anthropic_provider import AnthropicProvider
from ai.providers.gemini_provider import GeminiProvider
from ai.providers.catalog import (
    PROVIDER_PRESETS,
    get_default_base_url,
    infer_model_metadata,
)
from services.quota_service import parse_enabled_models, quota_service


class ProviderService:
    def __init__(self, repository: ProviderRepository):
        self.repository = repository
        self._openrouter_cache: Dict[str, tuple[float, Dict[str, Any]]] = {}

    def _build_instance(self, provider_config: AIProvider, model_override: Optional[str] = None):
        model_name = (model_override or "").strip() or provider_config.default_model
        ptype = provider_config.provider_type
        base_url = (provider_config.base_url or "").strip() or get_default_base_url(ptype)
        api_key = decrypt_api_key(provider_config.api_key) or ""
        if ptype == "ollama":
            return OllamaProvider(base_url=base_url, model=model_name)
        if ptype in ("openai", "openrouter", "openai_compatible"):
            return OpenAICompatibleProvider(
                base_url=base_url, api_key=api_key, model=model_name
            )
        if ptype == "anthropic":
            return AnthropicProvider(base_url=base_url, api_key=api_key, model=model_name)
        if ptype == "gemini":
            return GeminiProvider(base_url=base_url, api_key=api_key, model=model_name)
        return None

    async def get_all_providers(self) -> List[AIProvider]:
        return await self.repository.get_all()

    async def get_provider(self, provider_id: str) -> Optional[AIProvider]:
        return await self.repository.get_by_id(provider_id)

    async def create_provider(self, data: ProviderCreate) -> AIProvider:
        resolved_ctx = data.context_window
        ptype = data.provider_type
        base_url = (data.base_url or "").strip() or get_default_base_url(ptype)
        if not resolved_ctx and ptype != "ollama":
            resolved_ctx = int(
                infer_model_metadata(ptype, data.default_model)["context_window"]
            )
        enabled_models = data.enabled_models
        if not enabled_models and data.default_model:
            meta = infer_model_metadata(ptype, data.default_model)
            enabled_models = [
                {
                    "id": data.default_model.strip(),
                    "label": data.default_model.strip(),
                    "context_window": resolved_ctx or meta["context_window"],
                    "input_price_per_1m": meta["input_price_per_1m"],
                    "output_price_per_1m": meta["output_price_per_1m"],
                }
            ]
        return await self.repository.create(
            name=data.name,
            provider_type=ptype,
            default_model=data.default_model,
            base_url=base_url,
            api_key=data.api_key,
            context_window=resolved_ctx or 12288,
            utility_model=data.utility_model,
            is_utility=data.is_utility,
            enabled_models=enabled_models,
            fallback_priority=data.fallback_priority,
            budget_type=data.budget_type,
            budget_limit=data.budget_limit,
            budget_period=data.budget_period,
        )

    async def update_provider(
        self, provider_id: str, data: ProviderUpdate
    ) -> Optional[AIProvider]:
        return await self.repository.update_provider(
            provider_id, **data.model_dump(exclude_unset=True)
        )

    async def set_active_provider(self, provider_id: str) -> bool:
        return await self.repository.set_active(provider_id)

    async def toggle_utility_provider(self, provider_id: str) -> Optional[bool]:
        return await self.repository.set_utility(provider_id)

    async def delete_provider(self, provider_id: str) -> bool:
        return await self.repository.delete(provider_id)

    async def test_provider_connection(
        self, provider_id: str
    ) -> Optional[Dict[str, Any]]:
        provider_config = await self.repository.get_by_id(provider_id)
        if not provider_config:
            return None

        instance = self._build_instance(provider_config)
        if instance is None:
            health = {
                "connected": False,
                "model_available": False,
                "status": "error",
                "error_type": "invalid_configuration",
                "message": f"Unknown provider type: {provider_config.provider_type}",
            }
        else:
            health = await instance.check_health()
            if health.get("status") == "ok":
                await quota_service.clear_quota_lock(
                    self.repository.session, provider_config.id
                )

        return {"id": provider_config.id, **health}

    async def discover_models(self, provider_id: str) -> Optional[List[Dict[str, Any]]]:
        provider_config = await self.repository.get_by_id(provider_id)
        if not provider_config:
            return None
        instance = self._build_instance(provider_config)
        discovered: List[Dict[str, Any]] = []
        if instance is not None and hasattr(instance, "list_models"):
            try:
                discovered = await instance.list_models()
            except Exception:
                discovered = []

        if not discovered:
            preset = next(
                (p for p in PROVIDER_PRESETS if p["provider_type"] == provider_config.provider_type),
                None,
            )
            if preset:
                discovered = list(preset.get("curated_models") or [])

        # Merge any currently enabled models so user selections are always visible
        seen = {m["id"] for m in discovered}
        for em in parse_enabled_models(provider_config):
            if em["id"] not in seen:
                discovered.append(em)
        return discovered

    async def get_loaded_local_models(
        self, provider_id: str
    ) -> Optional[List[Dict[str, Any]]]:
        provider_config = await self.repository.get_by_id(provider_id)
        if not provider_config:
            return None
        if provider_config.provider_type != "ollama":
            return []
        instance = self._build_instance(provider_config)
        if instance is not None and hasattr(instance, "get_loaded_models"):
            return await instance.get_loaded_models()
        return []

    async def get_quota_status(self) -> Dict[str, Any]:
        providers = await self.repository.get_all()
        now = time.time()
        for p in providers:
            if p.provider_type == "openrouter" or (
                p.base_url and "openrouter.ai" in p.base_url
            ):
                cached = self._openrouter_cache.get(p.id)
                key_info: Optional[Dict[str, Any]] = None
                if cached and (now - cached[0]) < 30.0:
                    key_info = cached[1]
                else:
                    inst = self._build_instance(p)
                    if inst is not None and hasattr(inst, "fetch_openrouter_key_info"):
                        key_info = await inst.fetch_openrouter_key_info()
                        if key_info:
                            self._openrouter_cache[p.id] = (now, key_info)
                if key_info:
                    await quota_service.update_openrouter_credits(
                        self.repository.session, p, key_info
                    )
        return await quota_service.get_all_quota_statuses(
            self.repository.session, providers
        )
