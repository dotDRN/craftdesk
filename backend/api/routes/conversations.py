import json
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from api.dependencies import get_db
from services.conversation_service import conversation_service

router = APIRouter(prefix="/conversations", tags=["conversations"])


class ConversationCreateRequest(BaseModel):
    id: Optional[str] = None
    project_id: Optional[str] = None
    title: str = "New Conversation"


class ConversationUpdateRequest(BaseModel):
    title: str = Field(..., min_length=1, max_length=120)
    project_id: Optional[str] = None


class MessageAppendRequest(BaseModel):
    role: str = Field(..., pattern="^(system|user|assistant)$")
    content: str
    project_id: Optional[str] = None
    task_type: str = "answer"
    authority_tier: str = "ephemeral_brainstorm"
    active_document_path: Optional[str] = None


class ImportConversationsRequest(BaseModel):
    project_id: Optional[str] = None
    conversations: List[Dict[str, Any]] = Field(default_factory=list)


@router.get("", status_code=status.HTTP_200_OK)
async def list_conversations(
    project_id: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    convs = await conversation_service.list_conversations(session=db, project_id=project_id)
    return {
        "conversations": [
            {
                "id": c.id,
                "project_id": c.project_id,
                "title": c.title,
                "rolling_summary": c.rolling_summary,
                "created_at": c.created_at,
                "updated_at": c.updated_at,
            }
            for c in convs
        ]
    }


@router.post("", status_code=status.HTTP_200_OK)
async def create_or_resolve_conversation(
    payload: ConversationCreateRequest,
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    conv = await conversation_service.get_or_create_conversation(
        session=db,
        conversation_id=payload.id,
        project_id=payload.project_id,
        title=payload.title,
    )
    return {
        "id": conv.id,
        "project_id": conv.project_id,
        "title": conv.title,
        "rolling_summary": conv.rolling_summary,
        "created_at": conv.created_at,
        "updated_at": conv.updated_at,
    }


@router.get("/{conversation_id}/messages", status_code=status.HTTP_200_OK)
async def get_conversation_messages(
    conversation_id: str,
    project_id: Optional[str] = Query(None),
    limit: int = Query(100, ge=1, le=500),
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    conv = await conversation_service.get_conversation(
        session=db, conversation_id=conversation_id, project_id=project_id
    )
    if not conv:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Conversation '{conversation_id}' not found",
        )
    msgs = await conversation_service.get_messages(
        session=db, conversation_id=conversation_id, limit=limit
    )
    return {
        "conversation": {
            "id": conv.id,
            "project_id": conv.project_id,
            "title": conv.title,
            "rolling_summary": conv.rolling_summary,
            "created_at": conv.created_at,
            "updated_at": conv.updated_at,
        },
        "messages": [
            {
                "id": m.id,
                "conversation_id": m.conversation_id,
                "project_id": m.project_id,
                "seq_num": m.seq_num,
                "role": m.role,
                "task_type": m.task_type,
                "authority_tier": m.authority_tier,
                "content": m.content,
                "active_document_path": m.active_document_path,
                "context_receipt": json.loads(m.context_receipt_json or "{}"),
                "proposal": json.loads(m.proposal_json) if m.proposal_json else None,
                "created_at": m.created_at,
            }
            for m in msgs
        ],
    }


@router.post("/{conversation_id}/messages", status_code=status.HTTP_200_OK)
async def append_conversation_message(
    conversation_id: str,
    payload: MessageAppendRequest,
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    msg = await conversation_service.append_message(
        session=db,
        conversation_id=conversation_id,
        role=payload.role,
        content=payload.content,
        project_id=payload.project_id,
        task_type=payload.task_type,
        authority_tier=payload.authority_tier,
        active_document_path=payload.active_document_path,
    )
    return {
        "id": msg.id,
        "conversation_id": msg.conversation_id,
        "project_id": msg.project_id,
        "seq_num": msg.seq_num,
        "role": msg.role,
        "task_type": msg.task_type,
        "authority_tier": msg.authority_tier,
        "content": msg.content,
        "created_at": msg.created_at,
    }


@router.patch("/{conversation_id}", status_code=status.HTTP_200_OK)
async def rename_conversation(
    conversation_id: str,
    payload: ConversationUpdateRequest,
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    conv = await conversation_service.rename_conversation(
        session=db,
        conversation_id=conversation_id,
        title=payload.title,
        project_id=payload.project_id,
    )
    if not conv:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Conversation '{conversation_id}' not found",
        )
    return {
        "id": conv.id,
        "project_id": conv.project_id,
        "title": conv.title,
        "updated_at": conv.updated_at,
    }


@router.delete("/{conversation_id}/messages", status_code=status.HTTP_200_OK)
async def clear_conversation_messages(
    conversation_id: str,
    project_id: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    cleared = await conversation_service.clear_conversation_messages(
        session=db,
        conversation_id=conversation_id,
        project_id=project_id,
    )
    if not cleared:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Conversation '{conversation_id}' not found",
        )
    return {"success": True, "id": conversation_id}


@router.delete("/{conversation_id}/summary", status_code=status.HTTP_200_OK)
async def reset_conversation_summary(
    conversation_id: str,
    project_id: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    reset_ok = await conversation_service.reset_rolling_summary(
        session=db,
        conversation_id=conversation_id,
        project_id=project_id,
    )
    if not reset_ok:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Conversation '{conversation_id}' not found",
        )
    return {"success": True, "id": conversation_id}


@router.delete("/{conversation_id}", status_code=status.HTTP_200_OK)
async def delete_conversation(
    conversation_id: str,
    project_id: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    deleted = await conversation_service.delete_conversation(
        session=db, conversation_id=conversation_id, project_id=project_id
    )
    if not deleted:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Conversation '{conversation_id}' not found",
        )
    return {"success": True, "id": conversation_id}


@router.post("/import", status_code=status.HTTP_200_OK)
async def import_conversations(
    payload: ImportConversationsRequest,
    db: AsyncSession = Depends(get_db),
) -> Dict[str, Any]:
    imported_count = await conversation_service.import_conversations(
        session=db,
        project_id=payload.project_id,
        conversations_data=payload.conversations,
    )
    return {"success": True, "imported_count": imported_count}
