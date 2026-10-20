from typing import List, Optional
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, update
from config.credential_vault import encrypt_api_key
from database.database import AIProvider


class ProviderRepository:
    def __init__(self, session: AsyncSession):
        self.session = session

    async def get_all(self) -> List[AIProvider]:
        result = await self.session.execute(
            select(AIProvider).order_by(AIProvider.name.asc())
        )
        return list(result.scalars().all())

    async def get_by_id(self, provider_id: str) -> Optional[AIProvider]:
        result = await self.session.execute(
            select(AIProvider).where(AIProvider.id == provider_id)
        )
        return result.scalars().first()

    async def get_active(self) -> Optional[AIProvider]:
        result = await self.session.execute(
            select(AIProvider).where(AIProvider.is_active.is_(True))
        )
        return result.scalars().first()

    async def create(
        self,
        name: str,
        provider_type: str,
        default_model: str,
        base_url: Optional[str] = None,
        api_key: Optional[str] = None,
    ) -> AIProvider:
        # If this is the first provider, make it active
        existing_active = await self.get_active()
        is_active = existing_active is None

        provider = AIProvider(
            name=name,
            provider_type=provider_type,
            default_model=default_model,
            base_url=base_url,
            api_key=encrypt_api_key(api_key),
            is_active=is_active,
        )
        self.session.add(provider)
        await self.session.flush()
        return provider

    async def set_active(self, provider_id: str) -> bool:
        provider = await self.get_by_id(provider_id)
        if not provider:
            return False

        # Deactivate all others
        await self.session.execute(
            update(AIProvider)
            .where(AIProvider.id != provider_id)
            .values(is_active=False)
        )

        # Activate this one
        provider.is_active = True
        await self.session.flush()
        return True

    async def delete(self, provider_id: str) -> bool:
        provider = await self.get_by_id(provider_id)
        if provider:
            was_active = provider.is_active
            await self.session.delete(provider)
            await self.session.flush()
            if was_active:
                remaining = await self.get_all()
                if remaining:
                    remaining[0].is_active = True
                    await self.session.flush()
            return True
        return False

