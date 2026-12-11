import json
import logging
from typing import Any, Dict, Optional

from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from models.usage import AppPreference

logger = logging.getLogger(__name__)

RUNTIME_SETTINGS_KEY = "runtime_settings"


class RuntimeSettingsModel(BaseModel):
    """Strictly allowlisted, bounded, non-sensitive backend runtime tuning parameters."""

    model_config = ConfigDict(extra="forbid")

    chunk_target_tokens: int = Field(default=350, ge=150, le=1000)
    chunk_max_tokens: int = Field(default=500, ge=200, le=1500)
    default_model_context_window: int = Field(default=12288, ge=2048, le=200000)
    retrieval_default_top_k: int = Field(default=8, ge=1, le=30)
    web_search_max_results: int = Field(default=4, ge=1, le=10)
    token_safety_margin: float = Field(default=1.15, ge=1.0, le=1.5)
    stream_idle_timeout_sec: float = Field(default=30.0, ge=5.0, le=120.0)
    default_temperature: float = Field(default=0.7, ge=0.0, le=2.0)
    cross_thread_memory_enabled: bool = Field(default=True)
    cross_thread_max_age_days: int = Field(default=30, ge=0, le=365)

    @model_validator(mode="after")
    def _validate_chunk_bounds(self) -> "RuntimeSettingsModel":
        if self.chunk_max_tokens < self.chunk_target_tokens:
            raise ValueError(
                "chunk_max_tokens must be greater than or equal to chunk_target_tokens"
            )
        return self


class RuntimeSettingsUpdate(BaseModel):
    """Partial update schema rejecting any unknown or sensitive keys."""

    model_config = ConfigDict(extra="forbid")

    chunk_target_tokens: Optional[int] = Field(default=None, ge=150, le=1000)
    chunk_max_tokens: Optional[int] = Field(default=None, ge=200, le=1500)
    default_model_context_window: Optional[int] = Field(default=None, ge=2048, le=200000)
    retrieval_default_top_k: Optional[int] = Field(default=None, ge=1, le=30)
    web_search_max_results: Optional[int] = Field(default=None, ge=1, le=10)
    token_safety_margin: Optional[float] = Field(default=None, ge=1.0, le=1.5)
    stream_idle_timeout_sec: Optional[float] = Field(default=None, ge=5.0, le=120.0)
    default_temperature: Optional[float] = Field(default=None, ge=0.0, le=2.0)
    cross_thread_memory_enabled: Optional[bool] = Field(default=None)
    cross_thread_max_age_days: Optional[int] = Field(default=None, ge=0, le=365)


RUNTIME_SETTINGS_BOUNDS: Dict[str, Dict[str, Any]] = {
    "chunk_target_tokens": {"min": 150, "max": 1000, "step": 10, "type": "int"},
    "chunk_max_tokens": {"min": 200, "max": 1500, "step": 10, "type": "int"},
    "default_model_context_window": {
        "min": 2048,
        "max": 200000,
        "step": 1024,
        "type": "int",
    },
    "retrieval_default_top_k": {"min": 1, "max": 30, "step": 1, "type": "int"},
    "web_search_max_results": {"min": 1, "max": 10, "step": 1, "type": "int"},
    "token_safety_margin": {"min": 1.0, "max": 1.5, "step": 0.05, "type": "float"},
    "stream_idle_timeout_sec": {"min": 5.0, "max": 120.0, "step": 1.0, "type": "float"},
    "default_temperature": {"min": 0.0, "max": 2.0, "step": 0.05, "type": "float"},
    "cross_thread_memory_enabled": {"type": "bool"},
    "cross_thread_max_age_days": {"min": 0, "max": 365, "step": 1, "type": "int"},
}

_cached_settings: RuntimeSettingsModel = RuntimeSettingsModel()


def get_cached_runtime_settings() -> RuntimeSettingsModel:
    """Fast synchronous accessor used by hot runtime code paths."""
    return _cached_settings


def set_cached_runtime_settings_for_test(model: Optional[RuntimeSettingsModel] = None) -> None:
    """Reset or override cached runtime settings (intended for tests)."""
    global _cached_settings
    _cached_settings = model if model is not None else RuntimeSettingsModel()


async def load_runtime_settings(db: AsyncSession) -> RuntimeSettingsModel:
    """Load persisted runtime settings from AppPreference and refresh the in-memory cache."""
    global _cached_settings
    res = await db.execute(
        select(AppPreference).where(AppPreference.key == RUNTIME_SETTINGS_KEY)
    )
    pref = res.scalars().first()
    if pref is None or not pref.value_json:
        _cached_settings = RuntimeSettingsModel()
        return _cached_settings

    try:
        raw_data = json.loads(pref.value_json)
        if not isinstance(raw_data, dict):
            raise ValueError("runtime_settings JSON must be an object")
        model = RuntimeSettingsModel.model_validate(raw_data)
        _cached_settings = model
        return model
    except Exception as exc:
        logger.warning(
            "Invalid persisted runtime_settings in DB; falling back to defaults: %s",
            exc,
        )
        _cached_settings = RuntimeSettingsModel()
        return _cached_settings


async def update_runtime_settings(
    db: AsyncSession, patch: RuntimeSettingsUpdate
) -> RuntimeSettingsModel:
    """Merge partial validated fields into current settings, persist to SQLite, and refresh cache."""
    global _cached_settings
    current = await load_runtime_settings(db)
    merged_dict = current.model_dump()
    merged_dict.update(patch.model_dump(exclude_none=True))
    validated = RuntimeSettingsModel.model_validate(merged_dict)

    res = await db.execute(
        select(AppPreference).where(AppPreference.key == RUNTIME_SETTINGS_KEY)
    )
    pref = res.scalars().first()
    serialized = json.dumps(validated.model_dump())
    if pref is None:
        pref = AppPreference(key=RUNTIME_SETTINGS_KEY, value_json=serialized)
        db.add(pref)
    else:
        pref.value_json = serialized

    await db.commit()
    _cached_settings = validated
    return validated


async def reset_runtime_settings(db: AsyncSession) -> RuntimeSettingsModel:
    """Reset runtime settings in SQLite back to safe defaults and refresh cache."""
    global _cached_settings
    defaults = RuntimeSettingsModel()
    serialized = json.dumps(defaults.model_dump())

    res = await db.execute(
        select(AppPreference).where(AppPreference.key == RUNTIME_SETTINGS_KEY)
    )
    pref = res.scalars().first()
    if pref is None:
        pref = AppPreference(key=RUNTIME_SETTINGS_KEY, value_json=serialized)
        db.add(pref)
    else:
        pref.value_json = serialized

    await db.commit()
    _cached_settings = defaults
    return defaults
