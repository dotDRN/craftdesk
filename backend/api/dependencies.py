from typing import AsyncGenerator
from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession
from database.database import async_session
from repositories.provider_repository import ProviderRepository
from services.provider_service import ProviderService
from services.ai_service import AIService


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    async with async_session() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise


def get_provider_repository(db: AsyncSession = Depends(get_db)) -> ProviderRepository:
    return ProviderRepository(db)


def get_provider_service(
    repo: ProviderRepository = Depends(get_provider_repository),
) -> ProviderService:
    return ProviderService(repo)


def get_ai_service(
    repo: ProviderRepository = Depends(get_provider_repository),
) -> AIService:
    return AIService(repo)
