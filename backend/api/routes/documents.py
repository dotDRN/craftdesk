from fastapi import APIRouter, Depends, HTTPException
from schemas.document import DocumentUpdate, DocumentResponse
from services.document_service import DocumentService
from api.dependencies import get_document_service

router = APIRouter(prefix="/documents", tags=["documents"])

@router.get("/{document_id}", response_model=DocumentResponse)
async def get_document(document_id: str, service: DocumentService = Depends(get_document_service)):
    doc = await service.get_document(document_id)
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    return doc

@router.put("/{document_id}", response_model=DocumentResponse)
async def update_document(document_id: str, data: DocumentUpdate, service: DocumentService = Depends(get_document_service)):
    doc = await service.update_document(document_id, data)
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    return doc

@router.delete("/{document_id}")
async def delete_document(document_id: str, service: DocumentService = Depends(get_document_service)):
    success = await service.delete_document(document_id)
    if not success:
        raise HTTPException(status_code=404, detail="Document not found")
    return {"status": "success"}
