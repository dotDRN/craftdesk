from typing import AsyncGenerator
from sqlalchemy.ext.asyncio import AsyncSession
from database.database import async_session
from repositories.project_repository import ProjectRepository
from repositories.document_repository import DocumentRepository
from repositories.provider_repository import ProviderRepository
from services.project_service import ProjectService
from services.document_service import DocumentService
from services.provider_service import ProviderService
from services.ai_service import AIService
from fastapi import Depends

async def get_db() -> AsyncGenerator[AsyncSession, None]:
    async with async_session() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise

def get_project_service(db: AsyncSession = Depends(get_db)) -> ProjectService:
    repo = ProjectRepository(db)
    return ProjectService(repo)

def get_document_service(db: AsyncSession = Depends(get_db)) -> DocumentService:
    repo = DocumentRepository(db)
    return DocumentService(repo)

def get_provider_service(db: AsyncSession = Depends(get_db)) -> ProviderService:
    repo = ProviderRepository(db)
    return ProviderService(repo)

def get_ai_service(db: AsyncSession = Depends(get_db)) -> AIService:
    repo = ProviderRepository(db)
    return AIService(repo)
