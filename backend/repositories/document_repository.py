from typing import List, Optional
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from database.database import Document

class DocumentRepository:
    def __init__(self, session: AsyncSession):
        self.session = session

    async def get_all_by_project(self, project_id: str) -> List[Document]:
        stmt = select(Document).where(Document.project_id == project_id).order_by(Document.created_at.asc())
        result = await self.session.execute(stmt)
        return list(result.scalars().all())

    async def get_by_id(self, document_id: str) -> Optional[Document]:
        result = await self.session.execute(select(Document).where(Document.id == document_id))
        return result.scalars().first()

    async def create(self, project_id: str, title: str, content: str = "") -> Document:
        doc = Document(project_id=project_id, title=title, content=content)
        self.session.add(doc)
        await self.session.flush()
        return doc

    async def update(self, document_id: str, title: Optional[str] = None, content: Optional[str] = None) -> Optional[Document]:
        doc = await self.get_by_id(document_id)
        if not doc:
            return None
        if title is not None:
            doc.title = title
        if content is not None:
            doc.content = content
        await self.session.flush()
        return doc

    async def delete(self, document_id: str) -> bool:
        doc = await self.get_by_id(document_id)
        if doc:
            await self.session.delete(doc)
            await self.session.flush()
            return True
        return False
