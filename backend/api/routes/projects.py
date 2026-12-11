from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession
from api.dependencies import get_ai_service, get_db
from retrieval.abstract_worker import abstract_worker
from retrieval.embedding_worker import embedding_worker
from services.ai_service import AIService
from services.project_service import project_service

router = APIRouter(prefix="/projects", tags=["projects"])


class ProjectResolveRequest(BaseModel):
    name: str = Field(..., description="Project display name")
    root_folder_name: str = Field(..., description="Folder basename")
    workspace_path: Optional[str] = Field(None, description="Absolute OS path on desktop")
    system_instructions: Optional[str] = Field("", description="Project-wide style rules")


class FileManifestItem(BaseModel):
    relative_path: str
    last_modified_ms: int = 0
    content_hash: Optional[str] = None


class ManifestCheckRequest(BaseModel):
    files: List[FileManifestItem] = Field(default_factory=list)
    delete_missing: bool = Field(False, description="Whether to purge documents not listed in files")


class SyncDocumentRequest(BaseModel):
    relative_path: str
    filename: str
    format_ext: str = ".md"
    content: str
    last_modified_ms: Optional[int] = None
    auto_embed: bool = True
    trigger_abstract: bool = False


class PinUpsertRequest(BaseModel):
    relative_path: str
    is_external: bool = False
    external_content: Optional[str] = None


class RetrieveRequest(BaseModel):
    query: str
    top_k: int = 8
    active_doc_path: Optional[str] = None
    active_selection_start: Optional[int] = None
    active_selection_end: Optional[int] = None
    use_semantic: bool = True


class MemoryUpsertRequest(BaseModel):
    category: str = Field("lore", description="Memory category: character, world, style, decision, lore")
    subject: str = Field(..., min_length=1, description="Entity or topic name")
    content: str = Field(..., min_length=1, description="Fact or canon description")
    authority: str = Field("user_confirmed", description="user_confirmed or ephemeral_brainstorm")
    priority: Optional[str] = Field(None, description="always_on or retrievable")


class MemoryUpdateRequest(BaseModel):
    content: Optional[str] = Field(None, min_length=1)
    priority: Optional[str] = Field(None, description="always_on or retrievable")
    status: Optional[str] = Field(None, description="active, superseded, or rejected")
    authority: Optional[str] = Field(None, description="user_confirmed, ai_proposed, or ephemeral_brainstorm")


class EmbedProjectRequest(BaseModel):
    model: str = Field("nomic-embed-text", description="Local embedding model name")
    base_url: Optional[str] = Field("http://localhost:11434", description="Ollama base URL")


@router.get("", status_code=status.HTTP_200_OK)
async def list_projects(db: AsyncSession = Depends(get_db)) -> Dict[str, Any]:
    projects = await project_service.list_projects(db)
    return {"projects": projects}


@router.post("/resolve", status_code=status.HTTP_200_OK)
async def resolve_project(
    payload: ProjectResolveRequest, db: AsyncSession = Depends(get_db)
) -> Dict[str, Any]:
    project = await project_service.resolve_or_create_project(
        session=db,
        name=payload.name,
        root_folder_name=payload.root_folder_name,
        workspace_path=payload.workspace_path,
        system_instructions=payload.system_instructions or "",
    )
    return {
        "id": project.id,
        "name": project.name,
        "root_folder_name": project.root_folder_name,
        "workspace_path": project.workspace_path,
        "system_instructions": project.system_instructions,
        "created_at": project.created_at,
        "updated_at": project.updated_at,
    }


@router.get("/{project_id}", status_code=status.HTTP_200_OK)
async def get_project(
    project_id: str, db: AsyncSession = Depends(get_db)
) -> Dict[str, Any]:
    project = await project_service.get_project(db, project_id)
    if not project:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Project '{project_id}' not found",
        )
    return {
        "id": project.id,
        "name": project.name,
        "root_folder_name": project.root_folder_name,
        "workspace_path": project.workspace_path,
        "system_instructions": project.system_instructions,
        "created_at": project.created_at,
        "updated_at": project.updated_at,
    }


@router.delete("/{project_id}", status_code=status.HTTP_200_OK)
async def delete_project(
    project_id: str, db: AsyncSession = Depends(get_db)
) -> Dict[str, Any]:
    deleted = await project_service.delete_project(db, project_id)
    if not deleted:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Project '{project_id}' not found",
        )
    return {"success": True, "id": project_id}


@router.post("/{project_id}/index/check", status_code=status.HTTP_200_OK)
async def check_manifest(
    project_id: str,
    payload: ManifestCheckRequest,
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    project = await project_service.get_project(db, project_id)
    if not project:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Project '{project_id}' not found",
        )

    files_data = [item.model_dump() for item in payload.files]
    result = await project_service.check_manifest(
        session=db,
        project_id=project_id,
        file_manifest=files_data,
        delete_missing=payload.delete_missing,
    )
    return result


@router.post("/{project_id}/index/sync-document", status_code=status.HTTP_200_OK)
async def sync_document(
    project_id: str,
    payload: SyncDocumentRequest,
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    project = await project_service.get_project(db, project_id)
    if not project:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Project '{project_id}' not found",
        )

    res = await project_service.sync_document(
        session=db,
        project_id=project_id,
        relative_path=payload.relative_path,
        filename=payload.filename,
        format_ext=payload.format_ext,
        content=payload.content,
        last_modified_ms=payload.last_modified_ms,
    )
    if payload.auto_embed and res.get("changed", True):
        embedding_worker.enqueue_project(project_id)
    if payload.trigger_abstract and res.get("changed", True) and res.get("document_id"):
        abstract_worker.enqueue_document(project_id, res["document_id"])
    return res


@router.delete("/{project_id}/index/document", status_code=status.HTTP_200_OK)
async def delete_document(
    project_id: str,
    relative_path: str = Query(..., description="Relative path in workspace"),
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    deleted = await project_service.delete_document(
        session=db, project_id=project_id, relative_path=relative_path
    )
    if not deleted:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Document '{relative_path}' not found in project '{project_id}'",
        )
    return {"success": True, "relative_path": relative_path}


@router.post("/{project_id}/memories", status_code=status.HTTP_200_OK)
async def upsert_memory(
    project_id: str,
    payload: MemoryUpsertRequest,
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    project = await project_service.get_project(db, project_id)
    if not project:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Project '{project_id}' not found",
        )
    mem = await project_service.upsert_memory(
        session=db,
        project_id=project_id,
        category=payload.category,
        subject=payload.subject,
        content=payload.content,
        authority=payload.authority,
        priority=payload.priority,
    )
    embedding_worker.enqueue_project(project_id)
    return {
        "id": mem.id,
        "project_id": mem.project_id,
        "category": mem.category,
        "subject": mem.subject,
        "content": mem.content,
        "authority": mem.authority,
        "priority": mem.priority,
        "status": mem.status,
        "source_type": mem.source_type,
        "supersedes_id": mem.supersedes_id,
        "updated_at": mem.updated_at,
    }


@router.get("/{project_id}/memories", status_code=status.HTTP_200_OK)
async def list_memories(
    project_id: str,
    include_inactive: bool = Query(False, description="Include superseded or rejected memories"),
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    project = await project_service.get_project(db, project_id)
    if not project:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Project '{project_id}' not found",
        )
    memories = await project_service.list_memories(
        session=db, project_id=project_id, include_inactive=include_inactive
    )
    return {
        "memories": [
            {
                "id": m.id,
                "category": m.category,
                "subject": m.subject,
                "content": m.content,
                "authority": m.authority,
                "priority": getattr(m, "priority", "retrievable"),
                "status": m.status,
                "source_type": m.source_type,
                "supersedes_id": m.supersedes_id,
                "updated_at": m.updated_at,
            }
            for m in memories
        ]
    }


@router.patch("/{project_id}/memories/{memory_id}", status_code=status.HTTP_200_OK)
async def update_memory(
    project_id: str,
    memory_id: str,
    payload: MemoryUpdateRequest,
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    mem = await project_service.update_memory(
        session=db,
        project_id=project_id,
        memory_id=memory_id,
        content=payload.content,
        priority=payload.priority,
        status=payload.status,
        authority=payload.authority,
    )
    if not mem:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Memory '{memory_id}' not found in project '{project_id}'",
        )
    if mem.status == "active" and mem.embedding_blob is None:
        embedding_worker.enqueue_project(project_id)
    return {
        "id": mem.id,
        "project_id": mem.project_id,
        "category": mem.category,
        "subject": mem.subject,
        "content": mem.content,
        "authority": mem.authority,
        "priority": getattr(mem, "priority", "retrievable"),
        "status": mem.status,
        "source_type": mem.source_type,
        "supersedes_id": mem.supersedes_id,
        "updated_at": mem.updated_at,
    }


@router.delete("/{project_id}/memories/{memory_id}", status_code=status.HTTP_200_OK)
async def delete_memory(
    project_id: str,
    memory_id: str,
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    deleted = await project_service.delete_memory(
        session=db, project_id=project_id, memory_id=memory_id
    )
    if not deleted:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Memory '{memory_id}' not found in project '{project_id}'",
        )
    return {"success": True, "id": memory_id}


@router.get("/{project_id}/pins", status_code=status.HTTP_200_OK)
async def list_pins(
    project_id: str,
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    project = await project_service.get_project(db, project_id)
    if not project:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Project '{project_id}' not found",
        )
    pins = await project_service.list_pins(session=db, project_id=project_id)
    return {
        "pins": [
            {
                "id": p.id,
                "relative_path": p.relative_path,
                "is_external": p.is_external,
                "external_content": p.external_content,
                "created_at": p.created_at,
            }
            for p in pins
        ]
    }


@router.post("/{project_id}/pins", status_code=status.HTTP_200_OK)
async def upsert_pin(
    project_id: str,
    payload: PinUpsertRequest,
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    project = await project_service.get_project(db, project_id)
    if not project:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Project '{project_id}' not found",
        )
    pin = await project_service.upsert_pin(
        session=db,
        project_id=project_id,
        relative_path=payload.relative_path,
        is_external=payload.is_external,
        external_content=payload.external_content,
    )
    return {
        "id": pin.id,
        "relative_path": pin.relative_path,
        "is_external": pin.is_external,
        "external_content": pin.external_content,
        "created_at": pin.created_at,
    }


@router.delete("/{project_id}/pins", status_code=status.HTTP_200_OK)
async def delete_pin(
    project_id: str,
    relative_path: str = Query(..., description="Relative path of pinned file"),
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    deleted = await project_service.delete_pin(
        session=db, project_id=project_id, relative_path=relative_path
    )
    if not deleted:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Pin '{relative_path}' not found in project '{project_id}'",
        )
    return {"success": True, "relative_path": relative_path}


@router.post("/{project_id}/index/embed", status_code=status.HTTP_200_OK)
async def embed_project_index(
    project_id: str,
    payload: EmbedProjectRequest = EmbedProjectRequest(),
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    project = await project_service.get_project(db, project_id)
    if not project:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Project '{project_id}' not found",
        )

    from ai.providers.ollama_provider import OllamaProvider

    provider = OllamaProvider(
        base_url=payload.base_url or "http://localhost:11434",
        model=payload.model,
    )

    async def _embed_fn(texts: List[str]) -> List[List[float]]:
        return await provider.embed(texts, model=payload.model, cpu_only=True)

    try:
        embedded_count = await project_service.embed_project_chunks(
            session=db,
            project_id=project_id,
            embed_fn=_embed_fn,
            model_name=payload.model,
        )
        return {
            "success": True,
            "embedded_chunks": embedded_count,
            "model": payload.model,
        }
    except Exception as exc:
        return {
            "success": False,
            "embedded_chunks": 0,
            "model": payload.model,
            "error": str(exc),
        }


@router.post("/{project_id}/retrieve", status_code=status.HTTP_200_OK)
async def retrieve_context(
    project_id: str,
    payload: RetrieveRequest,
    db: AsyncSession = Depends(get_db),
    ai_service: AIService = Depends(get_ai_service),
) -> Dict[str, Any]:
    project = await project_service.get_project(db, project_id)
    if not project:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Project '{project_id}' not found",
        )

    active_range = None
    if (
        payload.active_selection_start is not None
        and payload.active_selection_end is not None
    ):
        active_range = (payload.active_selection_start, payload.active_selection_end)

    embed_fn = None
    if payload.use_semantic:
        embed_fn = await ai_service.get_embedding_fn()

    search_res = await project_service.retrieve_context(
        session=db,
        project_id=project_id,
        query=payload.query,
        top_k=payload.top_k,
        active_doc_path=payload.active_doc_path,
        active_range=active_range,
        embed_fn=embed_fn,
    )

    return {
        "query": search_res.query,
        "total_matches": search_res.total_matches,
        "retrieval_mode": getattr(search_res, "retrieval_mode", "fts5"),
        "chunks": [vars(c) for c in search_res.chunks],
        "memories": [vars(m) for m in search_res.memories],
    }
