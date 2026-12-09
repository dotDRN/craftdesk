from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException
from config.credential_vault import decrypt_api_key
from ai.providers.catalog import PROVIDER_PRESETS
from schemas.provider import (
    ProviderCreate,
    ProviderResponse,
    ProviderTestResponse,
    ProviderUpdate,
    RoutingPreferencesUpdate,
)
from services.provider_service import ProviderService
from services.quota_service import quota_service
from api.dependencies import get_provider_service

router = APIRouter(prefix="/providers", tags=["providers"])


def _to_response(provider) -> ProviderResponse:
    raw_key = decrypt_api_key(getattr(provider, "api_key", None))
    return ProviderResponse.from_orm_provider(provider, raw_decrypted_key=raw_key)


@router.get("", response_model=List[ProviderResponse])
async def get_providers(service: ProviderService = Depends(get_provider_service)):
    # The API key is excluded automatically; only has_api_key & masked api_key_hint are exposed
    providers = await service.get_all_providers()
    return [_to_response(p) for p in providers]


@router.get("/catalog")
async def get_provider_catalog():
    return {"presets": PROVIDER_PRESETS}


@router.get("/quota-status")
async def get_providers_quota_status(
    service: ProviderService = Depends(get_provider_service),
):
    return await service.get_quota_status()


@router.put("/routing-preferences")
async def update_routing_preferences(
    data: RoutingPreferencesUpdate,
    service: ProviderService = Depends(get_provider_service),
):
    payload = data.model_dump(exclude_unset=True)
    updated = await quota_service.save_routing_prefs(
        service.repository.session, payload
    )
    return {"status": "success", "routing_prefs": updated}


@router.post("", response_model=ProviderResponse)
async def create_provider(
    data: ProviderCreate, service: ProviderService = Depends(get_provider_service)
):
    created = await service.create_provider(data)
    return _to_response(created)


@router.patch("/{provider_id}", response_model=ProviderResponse)
async def update_provider(
    provider_id: str,
    data: ProviderUpdate,
    service: ProviderService = Depends(get_provider_service),
):
    updated = await service.update_provider(provider_id, data)
    if not updated:
        raise HTTPException(status_code=404, detail="Provider not found")
    return _to_response(updated)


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


@router.get("/{provider_id}/models")
async def list_provider_models(
    provider_id: str, service: ProviderService = Depends(get_provider_service)
):
    models = await service.discover_models(provider_id)
    if models is None:
        raise HTTPException(status_code=404, detail="Provider not found")
    return {"id": provider_id, "models": models}


@router.get("/{provider_id}/loaded")
async def list_loaded_local_models(
    provider_id: str, service: ProviderService = Depends(get_provider_service)
):
    loaded = await service.get_loaded_local_models(provider_id)
    if loaded is None:
        raise HTTPException(status_code=404, detail="Provider not found")
    return {"id": provider_id, "loaded": loaded}


@router.post("/{provider_id}/reset-quota-status")
async def reset_provider_quota_status(
    provider_id: str,
    model: Optional[str] = None,
    service: ProviderService = Depends(get_provider_service),
):
    provider = await service.get_provider(provider_id)
    if not provider:
        raise HTTPException(status_code=404, detail="Provider not found")
    cleared = await quota_service.clear_quota_lock(
        service.repository.session, provider_id, model=model
    )
    return {"status": "success", "cleared": cleared}


@router.delete("/{provider_id}")
async def delete_provider(
    provider_id: str, service: ProviderService = Depends(get_provider_service)
):
    success = await service.delete_provider(provider_id)
    if not success:
        raise HTTPException(status_code=404, detail="Provider not found")
    return {"status": "success"}
