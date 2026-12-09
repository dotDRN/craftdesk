from typing import List
from fastapi import APIRouter, Depends, HTTPException
from schemas.provider import (
    ProviderCreate,
    ProviderResponse,
    ProviderTestResponse,
    ProviderUpdate,
)
from services.provider_service import ProviderService
from api.dependencies import get_provider_service

router = APIRouter(prefix="/providers", tags=["providers"])


@router.get("", response_model=List[ProviderResponse])
async def get_providers(service: ProviderService = Depends(get_provider_service)):
    # The API key is excluded automatically because ProviderResponse does not include it
    return await service.get_all_providers()


@router.post("", response_model=ProviderResponse)
async def create_provider(
    data: ProviderCreate, service: ProviderService = Depends(get_provider_service)
):
    return await service.create_provider(data)


@router.patch("/{provider_id}", response_model=ProviderResponse)
async def update_provider(
    provider_id: str,
    data: ProviderUpdate,
    service: ProviderService = Depends(get_provider_service),
):
    updated = await service.update_provider(provider_id, data)
    if not updated:
        raise HTTPException(status_code=404, detail="Provider not found")
    return updated


@router.put("/{provider_id}/active")
async def set_active_provider(
    provider_id: str, service: ProviderService = Depends(get_provider_service)
):
    success = await service.set_active_provider(provider_id)
    if not success:
        raise HTTPException(status_code=404, detail="Provider not found")
    return {"status": "success"}


@router.put("/{provider_id}/utility")
async def toggle_utility_provider(
    provider_id: str, service: ProviderService = Depends(get_provider_service)
):
    new_state = await service.toggle_utility_provider(provider_id)
    if new_state is None:
        raise HTTPException(status_code=404, detail="Provider not found")
    return {"status": "success", "is_utility": new_state}


@router.post("/{provider_id}/test", response_model=ProviderTestResponse)
async def test_provider(
    provider_id: str, service: ProviderService = Depends(get_provider_service)
):
    result = await service.test_provider_connection(provider_id)
    if result is None:
        raise HTTPException(status_code=404, detail="Provider not found")
    return result


@router.delete("/{provider_id}")
async def delete_provider(
    provider_id: str, service: ProviderService = Depends(get_provider_service)
):
    success = await service.delete_provider(provider_id)
    if not success:
        raise HTTPException(status_code=404, detail="Provider not found")
    return {"status": "success"}
