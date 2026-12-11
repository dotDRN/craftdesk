from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from api.dependencies import get_db
from services import storage_service

router = APIRouter(tags=["storage"])


class ClearProjectStorageRequest(BaseModel):
    targets: List[str] = Field(..., min_length=1)
    older_than_days: int = Field(default=30, ge=1, le=365)
    compact_after: bool = Field(default=False)


@router.get("/storage/overview", status_code=status.HTTP_200_OK)
async def get_storage_overview(
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    return await storage_service.get_storage_overview(db)


@router.post("/storage/compact", status_code=status.HTTP_200_OK)
async def post_compact_database(
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    return await storage_service.compact_database(db)


@router.delete("/storage/usage-logs", status_code=status.HTTP_200_OK)
async def delete_usage_logs(
    older_than_days: Optional[int] = Query(default=None, ge=0, le=3650),
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    deleted_count = await storage_service.prune_usage_logs(
        db, older_than_days=older_than_days
    )
    return {"success": True, "deleted_count": deleted_count}


@router.get("/projects/{project_id}/storage", status_code=status.HTTP_200_OK)
async def get_project_storage(
    project_id: str,
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    result = await storage_service.get_project_storage(db, project_id)
    if result is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Project '{project_id}' not found",
        )
    return result


@router.post("/projects/{project_id}/storage/clear", status_code=status.HTTP_200_OK)
async def post_clear_project_storage(
    project_id: str,
    payload: ClearProjectStorageRequest,
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    try:
        result = await storage_service.clear_project_storage(
            db,
            project_id,
            payload.targets,
            older_than_days=payload.older_than_days,
            compact_after=payload.compact_after,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc

    if result is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Project '{project_id}' not found",
        )
    return result
