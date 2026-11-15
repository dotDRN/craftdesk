from typing import List, Optional, Dict, Any
from config.credential_vault import decrypt_api_key
from repositories.provider_repository import ProviderRepository
from schemas.provider import ProviderCreate
from database.database import AIProvider
from ai.ollama import OllamaProvider
from ai.openai import OpenAICompatibleProvider


class ProviderService:
    def __init__(self, repository: ProviderRepository):
        self.repository = repository

    async def get_all_providers(self) -> List[AIProvider]:
        return await self.repository.get_all()

    async def get_provider(self, provider_id: str) -> Optional[AIProvider]:
        return await self.repository.get_by_id(provider_id)

    async def create_provider(self, data: ProviderCreate) -> AIProvider:
        return await self.repository.create(
            name=data.name,
            provider_type=data.provider_type,
            default_model=data.default_model,
            base_url=data.base_url,
            api_key=data.api_key,
        )

    async def set_active_provider(self, provider_id: str) -> bool:
        return await self.repository.set_active(provider_id)

    async def delete_provider(self, provider_id: str) -> bool:
        return await self.repository.delete(provider_id)

    async def test_provider_connection(
        self, provider_id: str
    ) -> Optional[Dict[str, Any]]:
        provider_config = await self.repository.get_by_id(provider_id)
        if not provider_config:
            return None

        if provider_config.provider_type == "ollama":
            instance = OllamaProvider(
                base_url=provider_config.base_url or "",
                model=provider_config.default_model or "",
            )
            health = await instance.check_health()
        elif provider_config.provider_type == "openai_compatible":
            instance = OpenAICompatibleProvider(
                base_url=provider_config.base_url or "",
                api_key=decrypt_api_key(provider_config.api_key) or "",
                model=provider_config.default_model or "",
            )
            health = await instance.check_health()
        else:
            health = {
                "connected": False,
                "model_available": False,
                "status": "error",
                "error_type": "invalid_configuration",
                "message": f"Unknown provider type: {provider_config.provider_type}",
            }

        return {"id": provider_config.id, **health}
