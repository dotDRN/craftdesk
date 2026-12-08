from typing import AsyncGenerator, Dict, Any, Optional
from config.credential_vault import decrypt_api_key
from repositories.provider_repository import ProviderRepository
from ai.provider import BaseAIProvider
from ai.ollama import OllamaProvider
from ai.openai import OpenAICompatibleProvider
from ai.prompt_builder import PromptBuilder
from ai.operations import get_operation
from ai.options import AIRequestOptions


class AIService:
    def __init__(self, provider_repo: ProviderRepository):
        self.provider_repo = provider_repo
        self.prompt_builder = PromptBuilder()

    def _build_provider_instance(
        self, provider_config, model_override: Optional[str] = None
    ) -> BaseAIProvider:
        model_name = (model_override or "").strip() or provider_config.default_model
        if provider_config.provider_type == "ollama":
            return OllamaProvider(
                base_url=provider_config.base_url or "",
                model=model_name,
            )
        elif provider_config.provider_type == "openai_compatible":
            return OpenAICompatibleProvider(
                base_url=provider_config.base_url or "",
                api_key=decrypt_api_key(provider_config.api_key) or "",
                model=model_name,
            )
        else:
            raise ValueError(f"Unknown provider type: {provider_config.provider_type}")

    async def _get_active_provider_instance(self) -> BaseAIProvider:
        provider_config = await self.provider_repo.get_active()
        if not provider_config:
            raise ValueError("No active AI provider configured.")
        return self._build_provider_instance(provider_config)

    async def get_active_provider_config(self):
        return await self.provider_repo.get_active()

    async def get_active_provider(self) -> BaseAIProvider:
        return await self._get_active_provider_instance()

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

    def resolve_context_window(
        self, provider_config: Any = None, provider: Any = None
    ) -> int:
        if provider_config is not None:
            cfg_ctx = getattr(provider_config, "context_window", None)
            if isinstance(cfg_ctx, int) and cfg_ctx >= 2048:
                return cfg_ctx
        if provider is not None and hasattr(provider, "infer_context_window"):
            try:
                inferred = int(provider.infer_context_window())
                if inferred >= 2048:
                    return inferred
            except Exception:
                pass
        return 12288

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
            temp = op_def.default_temperature if op_def else 0.7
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
            temp = op_def.default_temperature if op_def else 0.7
            options = AIRequestOptions(temperature=temp, think=False)
        async for chunk in provider.stream(prompt, options=options):
            yield chunk
