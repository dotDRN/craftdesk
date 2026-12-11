from dataclasses import dataclass
from typing import AsyncGenerator, Callable, Dict, Any, List, Optional, Tuple
from sqlalchemy.ext.asyncio import AsyncSession

from config.credential_vault import decrypt_api_key
from repositories.provider_repository import ProviderRepository
from ai.providers.base import BaseAIProvider
from ai.providers.ollama_provider import OllamaProvider
from ai.providers.openai_provider import OpenAICompatibleProvider
from ai.providers.anthropic_provider import AnthropicProvider
from ai.providers.gemini_provider import GeminiProvider
from ai.providers.catalog import (
    get_default_base_url,
    infer_model_metadata,
    is_local_provider_type,
)
from ai.providers.exceptions import AllModelsExhaustedError
from ai.prompt_builder import PromptBuilder
from ai.operations import get_operation
from ai.providers.options import AIRequestOptions
from services.quota_service import parse_enabled_models, quota_service
from services.runtime_settings_service import get_cached_runtime_settings


@dataclass
class ResolvedCandidate:
    provider: BaseAIProvider
    config: Any
    model: str
    context_window: int
    quota_status: Dict[str, Any]
    is_fallback: bool = False


class AIService:
    def __init__(self, provider_repo: ProviderRepository):
        self.provider_repo = provider_repo
        self.prompt_builder = PromptBuilder()

    def _build_provider_instance(
        self, provider_config, model_override: Optional[str] = None
    ) -> BaseAIProvider:
        model_name = (model_override or "").strip() or provider_config.default_model
        ptype = provider_config.provider_type
        base_url = (provider_config.base_url or "").strip() or get_default_base_url(ptype)
        api_key = decrypt_api_key(provider_config.api_key) or ""
        if ptype == "ollama":
            return OllamaProvider(
                base_url=base_url,
                model=model_name,
            )
        elif ptype in ("openai", "openrouter", "openai_compatible"):
            return OpenAICompatibleProvider(
                base_url=base_url,
                api_key=api_key,
                model=model_name,
            )
        elif ptype == "anthropic":
            return AnthropicProvider(
                base_url=base_url,
                api_key=api_key,
                model=model_name,
            )
        elif ptype == "gemini":
            return GeminiProvider(
                base_url=base_url,
                api_key=api_key,
                model=model_name,
            )
        else:
            raise ValueError(f"Unknown provider type: {ptype}")

    async def _get_active_provider_instance(self) -> BaseAIProvider:
        provider_config = await self.provider_repo.get_active()
        if not provider_config:
            raise ValueError("No active AI provider configured.")
        return self._build_provider_instance(provider_config)

    async def get_active_provider_config(self):
        return await self.provider_repo.get_active()

    async def get_active_provider(self) -> BaseAIProvider:
        return await self._get_active_provider_instance()

    def resolve_context_window(
        self,
        provider_config: Any = None,
        provider: Any = None,
        model_override: Optional[str] = None,
    ) -> int:
        target_model = (
            (model_override or "").strip()
            or getattr(provider_config, "default_model", "")
            or getattr(provider, "model", "")
        )
        if provider_config is not None and target_model:
            for entry in parse_enabled_models(provider_config):
                if entry["id"] == target_model and entry.get("context_window"):
                    ctx = int(entry["context_window"])
                    if ctx >= 2048:
                        return ctx

        if provider_config is not None:
            cfg_ctx = getattr(provider_config, "context_window", None)
            if (
                isinstance(cfg_ctx, int)
                and cfg_ctx >= 2048
                and (not target_model or target_model == getattr(provider_config, "default_model", ""))
            ):
                return cfg_ctx

        if provider is not None and hasattr(provider, "infer_context_window"):
            try:
                inferred = int(provider.infer_context_window())
                if inferred >= 2048:
                    return inferred
            except Exception:
                pass

        if provider_config is not None and target_model:
            inferred = int(
                infer_model_metadata(
                    getattr(provider_config, "provider_type", "openai_compatible"),
                    target_model,
                )["context_window"]
            )
            if inferred >= 2048:
                return inferred

        return 12288

    async def resolve_provider(
        self,
        provider_id: Optional[str] = None,
        model: Optional[str] = None,
    ) -> Tuple[BaseAIProvider, Any, str, int]:
        """Resolves an explicit (provider_id, model) pair or falls back to the active provider."""
        provider_config = None
        if provider_id and provider_id.strip():
            provider_config = await self.provider_repo.get_by_id(provider_id.strip())
        if provider_config is None:
            provider_config = await self.provider_repo.get_active()
        if provider_config is None:
            all_providers = await self.provider_repo.get_all()
            provider_config = all_providers[0] if all_providers else None
        if provider_config is None:
            raise ValueError("No active AI provider configured.")

        resolved_model = (model or "").strip() or provider_config.default_model
        instance = self._build_provider_instance(
            provider_config, model_override=resolved_model
        )
        ctx_win = self.resolve_context_window(
            provider_config, instance, model_override=resolved_model
        )
        return instance, provider_config, resolved_model, ctx_win

    async def resolve_candidate_chain(
        self,
        session: Optional[AsyncSession],
        *,
        requested_provider_id: Optional[str] = None,
        requested_model: Optional[str] = None,
        surface: str = "chat",
    ) -> List[ResolvedCandidate]:
        """Builds an ordered failover candidate chain respecting quota status & fallback preferences."""
        all_providers = await self.provider_repo.get_all()
        if not all_providers:
            raise ValueError("No active AI provider configured.")

        by_id = {p.id: p for p in all_providers}
        active_cfg = await self.provider_repo.get_active() or all_providers[0]

        routing_prefs = (
            await quota_service.get_routing_prefs(session)
            if session is not None
            else {"fallback_mode": "auto", "fallback_chain": []}
        )
        fallback_mode = str(routing_prefs.get("fallback_mode") or "auto")

        # Determine primary requested (provider, model)
        primary_cfg = (
            by_id.get(requested_provider_id.strip())
            if requested_provider_id and requested_provider_id.strip()
            else None
        )
        if primary_cfg is None:
            pref_key = "chat_model" if surface == "chat" else "interaction_bar_model"
            pref_sel = routing_prefs.get(pref_key)
            if isinstance(pref_sel, dict) and pref_sel.get("provider_id") in by_id:
                primary_cfg = by_id[pref_sel["provider_id"]]
                if not requested_model and pref_sel.get("model"):
                    requested_model = str(pref_sel["model"])
        if primary_cfg is None:
            primary_cfg = active_cfg

        primary_model = (requested_model or "").strip() or primary_cfg.default_model
        primary_meta = infer_model_metadata(primary_cfg.provider_type, primary_model)
        primary_price = float(primary_meta["input_price_per_1m"]) + float(
            primary_meta["output_price_per_1m"]
        )

        # Assemble ordered raw candidate list [(cfg, model_entry, is_fallback)]
        ordered_pairs: List[Tuple[Any, Dict[str, Any], bool]] = []
        seen: set[Tuple[str, str]] = set()

        def _push_pair(cfg: Any, mid: str, is_fb: bool) -> None:
            clean_mid = (mid or "").strip()
            if not clean_mid:
                return
            key = (cfg.id, clean_mid)
            if key in seen:
                return
            seen.add(key)
            entries = parse_enabled_models(cfg)
            matched = next((e for e in entries if e["id"] == clean_mid), None)
            if matched is None:
                meta = infer_model_metadata(cfg.provider_type, clean_mid)
                matched = {"id": clean_mid, "label": clean_mid, **meta}
            ordered_pairs.append((cfg, matched, is_fb))

        _push_pair(primary_cfg, primary_model, False)

        if fallback_mode != "ask":
            # 1. Explicit configured fallback chain
            for ref in routing_prefs.get("fallback_chain") or []:
                if not isinstance(ref, dict):
                    continue
                pid = str(ref.get("provider_id") or "")
                mid = str(ref.get("model") or "")
                if pid in by_id and mid:
                    _push_pair(by_id[pid], mid, True)

            # 2. Remaining enabled models sorted by provider fallback_priority (local safety net included)
            sorted_providers = sorted(
                all_providers,
                key=lambda p: (
                    int(getattr(p, "fallback_priority", 100) or 100),
                    0 if is_local_provider_type(p.provider_type) else 1,
                    p.name.lower(),
                ),
            )
            for p in sorted_providers:
                for entry in parse_enabled_models(p):
                    _push_pair(p, entry["id"], True)

        available_candidates: List[ResolvedCandidate] = []
        exhausted_details: List[Dict[str, Any]] = []
        reset_candidates: List[float] = []

        for cfg, entry, is_fb in ordered_pairs:
            mid = entry["id"]
            if is_fb and fallback_mode == "cheaper_or_local":
                if not is_local_provider_type(cfg.provider_type):
                    fb_price = float(entry.get("input_price_per_1m") or 0.0) + float(
                        entry.get("output_price_per_1m") or 0.0
                    )
                    if fb_price > primary_price + 1e-6:
                        continue

            q_status = (
                await quota_service.compute_model_quota_status(session, cfg, entry)
                if session is not None
                else {
                    "provider_id": cfg.id,
                    "model": mid,
                    "status": "available",
                    "remaining_percent": 100.0 if is_local_provider_type(cfg.provider_type) else None,
                    "reset_at": None,
                    "reason": None,
                }
            )
            if q_status["status"] in ("available", "warning"):
                inst = self._build_provider_instance(cfg, model_override=mid)
                ctx_win = self.resolve_context_window(cfg, inst, model_override=mid)
                available_candidates.append(
                    ResolvedCandidate(
                        provider=inst,
                        config=cfg,
                        model=mid,
                        context_window=ctx_win,
                        quota_status=q_status,
                        is_fallback=is_fb,
                    )
                )
            else:
                exhausted_details.append(
                    {
                        "provider_id": cfg.id,
                        "provider_name": cfg.name,
                        "model": mid,
                        "status": q_status["status"],
                        "reason": q_status.get("reason"),
                        "reset_at": q_status.get("reset_at"),
                    }
                )
                if q_status.get("reset_at"):
                    reset_candidates.append(float(q_status["reset_at"]))

        if not available_candidates:
            next_reset = min(reset_candidates) if reset_candidates else None
            raise AllModelsExhaustedError(
                "All configured AI models have reached their usage or rate limits.",
                next_reset_at=next_reset,
                details=exhausted_details,
            )

        return available_candidates

    async def get_embedding_fn(self) -> Optional[Callable[..., Any]]:
        """Resolves a local Ollama embed function independently of the active generation provider."""
        try:
            providers = await self.provider_repo.get_all()
        except Exception:
            return None
        ollama_cfg = next(
            (p for p in providers if p.provider_type == "ollama" and p.is_active),
            None,
        ) or next((p for p in providers if p.provider_type == "ollama"), None)
        if ollama_cfg is None:
            return None
        instance = self._build_provider_instance(ollama_cfg)
        return getattr(instance, "embed", None)

    async def get_utility_provider(self) -> BaseAIProvider:
        """Resolves the utility model provider:
        1. Explicit utility provider (`is_utility=True`) using its `utility_model or default_model`.
        2. Active provider with `utility_model` override if configured.
        3. Active provider default model.
        """
        utility_cfg = await self.provider_repo.get_utility()
        if utility_cfg is not None:
            return self._build_provider_instance(
                utility_cfg, model_override=utility_cfg.utility_model
            )
        active_cfg = await self.provider_repo.get_active()
        if not active_cfg:
            raise ValueError("No active AI provider configured.")
        return self._build_provider_instance(
            active_cfg, model_override=active_cfg.utility_model
        )

    async def get_utility_provider_if_quota_allows(
        self, session: Optional[AsyncSession] = None, min_cloud_reserve_pct: float = 15.0
    ) -> Optional[BaseAIProvider]:
        """Returns utility provider unless it is a cloud model below the reserve threshold or exhausted."""
        utility_cfg = await self.provider_repo.get_utility()
        target_cfg = utility_cfg or await self.provider_repo.get_active()
        if target_cfg is None:
            return None
        target_model = (target_cfg.utility_model or "").strip() or target_cfg.default_model
        if session is not None and not is_local_provider_type(target_cfg.provider_type):
            status = await quota_service.compute_model_quota_status(
                session,
                target_cfg,
                {"id": target_model},
            )
            if status["status"] not in ("available", "warning"):
                return None
            rem = status.get("remaining_percent")
            if rem is not None and float(rem) < min_cloud_reserve_pct:
                return None
        return self._build_provider_instance(target_cfg, model_override=target_model)

    async def validate_active_provider(self) -> bool:
        try:
            provider = await self._get_active_provider_instance()
            return await provider.validate_connection()
        except Exception:
            return False

    def build_prompt(self, operation: str, variables: Dict[str, Any]) -> str:
        op_def = get_operation(operation)
        template_name = op_def.template_name if op_def else operation
        resolved_vars = dict(variables)
        if (op_def and op_def.id == "rewrite") or template_name == "rewrite":
            if not resolved_vars.get("instruction"):
                resolved_vars["instruction"] = (
                    "Improve phrasing, prose rhythm, and sensory details."
                )
        if "context" not in resolved_vars or resolved_vars["context"] is None:
            resolved_vars["context"] = ""
        return self.prompt_builder.build(template_name, resolved_vars)

    async def generate(
        self,
        operation: str,
        variables: Dict[str, Any],
        options: Optional[AIRequestOptions] = None,
    ) -> str:
        prompt = self.build_prompt(operation, variables)
        provider = await self._get_active_provider_instance()
        if options is None:
            op_def = get_operation(operation)
            temp = (
                op_def.default_temperature
                if op_def
                else get_cached_runtime_settings().default_temperature
            )
            options = AIRequestOptions(temperature=temp, think=False)
        return await provider.generate(prompt, options=options)

    async def stream(
        self,
        operation: str,
        variables: Dict[str, Any],
        options: Optional[AIRequestOptions] = None,
    ) -> AsyncGenerator[str, None]:
        prompt = self.build_prompt(operation, variables)
        provider = await self._get_active_provider_instance()
        if options is None:
            op_def = get_operation(operation)
            temp = (
                op_def.default_temperature
                if op_def
                else get_cached_runtime_settings().default_temperature
            )
            options = AIRequestOptions(temperature=temp, think=False)
        async for chunk in provider.stream(prompt, options=options):
            yield chunk
