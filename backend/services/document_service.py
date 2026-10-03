from typing import List, Optional
from repositories.document_repository import DocumentRepository
from schemas.document import DocumentCreate, DocumentUpdate
from database.database import Document

class DocumentService:
    def __init__(self, repository: DocumentRepository):
        self.repository = repository

    async def get_project_documents(self, project_id: str) -> List[Document]:
        return await self.repository.get_all_by_project(project_id)

    async def get_document(self, document_id: str) -> Optional[Document]:
        return await self.repository.get_by_id(document_id)

    async def create_document(self, project_id: str, data: DocumentCreate) -> Document:
        return await self.repository.create(
            project_id=project_id,
            title=data.title,
            content=data.content or ""
        )

    async def update_document(self, document_id: str, data: DocumentUpdate) -> Optional[Document]:
        return await self.repository.update(
            document_id=document_id,
            title=data.title,
            content=data.content
        )

    async def delete_document(self, document_id: str) -> bool:
        return await self.repository.delete(document_id)
