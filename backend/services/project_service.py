from typing import List, Optional
from repositories.project_repository import ProjectRepository
from schemas.project import ProjectCreate, ProjectResponse, ProjectWithDocumentsResponse
from database.database import Project

class ProjectService:
    def __init__(self, repository: ProjectRepository):
        self.repository = repository

    async def get_all_projects(self) -> List[Project]:
        return await self.repository.get_all()

    async def get_project(self, project_id: str, include_documents: bool = False) -> Optional[Project]:
        return await self.repository.get_by_id(project_id, include_documents=include_documents)

    async def create_project(self, data: ProjectCreate) -> Project:
        return await self.repository.create(name=data.name)

    async def delete_project(self, project_id: str) -> bool:
        return await self.repository.delete(project_id)
