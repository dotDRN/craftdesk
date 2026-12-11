from fastapi import APIRouter, Depends, HTTPException
from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from api.dependencies import get_db
from services.runtime_settings_service import (
    RUNTIME_SETTINGS_BOUNDS,
    RuntimeSettingsModel,
    RuntimeSettingsUpdate,
    load_runtime_settings,
    reset_runtime_settings,
    update_runtime_settings,
)

router = APIRouter(prefix="/settings", tags=["settings"])


def _build_response(model: RuntimeSettingsModel) -> dict:
    return {
        "settings": model.model_dump(),
        "defaults": RuntimeSettingsModel().model_dump(),
        "bounds": RUNTIME_SETTINGS_BOUNDS,
    }


@router.get("")
async def get_settings(db: AsyncSession = Depends(get_db)):
    current = await load_runtime_settings(db)
    return _build_response(current)


@router.put("")
async def put_settings(
    payload: RuntimeSettingsUpdate,
    db: AsyncSession = Depends(get_db),
):
    try:
        updated = await update_runtime_settings(db, payload)
    except ValidationError as exc:
        raise HTTPException(
            status_code=422,
            detail="; ".join(err.get("msg", "Validation error") for err in exc.errors()),
        ) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return _build_response(updated)


@router.post("/reset")
async def post_reset_settings(db: AsyncSession = Depends(get_db)):
    defaults = await reset_runtime_settings(db)
    return _build_response(defaults)
