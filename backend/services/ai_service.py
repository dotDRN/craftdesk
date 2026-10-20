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

    async def _get_active_provider_instance(self) -> BaseAIProvider:
        provider_config = await self.provider_repo.get_active()
        if not provider_config:
            raise ValueError("No active AI provider configured.")

        if provider_config.provider_type == "ollama":
            return OllamaProvider(
                base_url=provider_config.base_url or "",
                model=provider_config.default_model,
            )
        elif provider_config.provider_type == "openai_compatible":
            return OpenAICompatibleProvider(
                base_url=provider_config.base_url or "",
                api_key=decrypt_api_key(provider_config.api_key) or "",
                model=provider_config.default_model,
            )
        else:
            raise ValueError(f"Unknown provider type: {provider_config.provider_type}")

    async def get_active_provider(self) -> BaseAIProvider:
        return await self._get_active_provider_instance()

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
