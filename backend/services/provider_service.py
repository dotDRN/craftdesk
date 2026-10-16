from typing import List, Optional
from repositories.provider_repository import ProviderRepository
from schemas.provider import ProviderCreate
from database.database import AIProvider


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
