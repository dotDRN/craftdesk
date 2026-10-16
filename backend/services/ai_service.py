from typing import AsyncGenerator, Dict, Any
from repositories.provider_repository import ProviderRepository
from ai.provider import BaseAIProvider
from ai.ollama import OllamaProvider
from ai.openai import OpenAICompatibleProvider
from ai.prompt_builder import PromptBuilder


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
                api_key=provider_config.api_key or "",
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
        # operation e.g., 'rewrite', 'grammar'
        return self.prompt_builder.build(operation, variables)

    async def generate(self, operation: str, variables: Dict[str, Any]) -> str:
        prompt = self.build_prompt(operation, variables)
        provider = await self._get_active_provider_instance()
        return await provider.generate(prompt)

    async def stream(
        self, operation: str, variables: Dict[str, Any]
    ) -> AsyncGenerator[str, None]:
        prompt = self.build_prompt(operation, variables)
        provider = await self._get_active_provider_instance()
        async for chunk in provider.stream(prompt):
            yield chunk
