from typing import List
from fastapi import APIRouter, Depends, HTTPException
from schemas.project import ProjectCreate, ProjectResponse, ProjectWithDocumentsResponse
from schemas.document import DocumentCreate, DocumentResponse
from services.project_service import ProjectService
from services.document_service import DocumentService
from api.dependencies import get_project_service, get_document_service

router = APIRouter(prefix="/projects", tags=["projects"])

@router.get("", response_model=List[ProjectResponse])
async def get_projects(service: ProjectService = Depends(get_project_service)):
    return await service.get_all_projects()

@router.post("", response_model=ProjectResponse)
async def create_project(data: ProjectCreate, service: ProjectService = Depends(get_project_service)):
    return await service.create_project(data)

@router.get("/{project_id}", response_model=ProjectWithDocumentsResponse)
async def get_project(project_id: str, service: ProjectService = Depends(get_project_service)):
    project = await service.get_project(project_id, include_documents=True)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    return project

@router.delete("/{project_id}")
async def delete_project(project_id: str, service: ProjectService = Depends(get_project_service)):
    success = await service.delete_project(project_id)
    if not success:
        raise HTTPException(status_code=404, detail="Project not found")
    return {"status": "success"}

# Document routes scoped under a project
@router.get("/{project_id}/documents", response_model=List[DocumentResponse])
async def get_project_documents(project_id: str, service: DocumentService = Depends(get_document_service)):
    return await service.get_project_documents(project_id)

@router.post("/{project_id}/documents", response_model=DocumentResponse)
async def create_document(project_id: str, data: DocumentCreate, service: DocumentService = Depends(get_document_service)):
    return await service.create_document(project_id, data)
