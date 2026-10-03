from typing import List, Optional
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy.orm import selectinload
from database.database import Project

class ProjectRepository:
    def __init__(self, session: AsyncSession):
        self.session = session

    async def get_all(self) -> List[Project]:
        result = await self.session.execute(select(Project).order_by(Project.created_at.desc()))
        return list(result.scalars().all())

    async def get_by_id(self, project_id: str, include_documents: bool = False) -> Optional[Project]:
        stmt = select(Project).where(Project.id == project_id)
        if include_documents:
            stmt = stmt.options(selectinload(Project.documents))
        result = await self.session.execute(stmt)
        return result.scalars().first()

    async def create(self, name: str) -> Project:
        project = Project(name=name)
        self.session.add(project)
        await self.session.flush()
        return project

    async def delete(self, project_id: str) -> bool:
        project = await self.get_by_id(project_id)
        if project:
            await self.session.delete(project)
            await self.session.flush()
            return True
        return False
