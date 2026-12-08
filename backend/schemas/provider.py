from pydantic import BaseModel, ConfigDict
from typing import Optional


class ProviderBase(BaseModel):
    name: str
    provider_type: str  # 'ollama' or 'openai_compatible'
    base_url: Optional[str] = None
    default_model: str
    context_window: Optional[int] = 12288
    utility_model: Optional[str] = None


class ProviderCreate(ProviderBase):
    api_key: Optional[str] = None
    is_utility: bool = False


class ProviderUpdate(BaseModel):
    name: Optional[str] = None
    base_url: Optional[str] = None
    default_model: Optional[str] = None
    api_key: Optional[str] = None
    context_window: Optional[int] = None
    utility_model: Optional[str] = None


class ProviderResponse(ProviderBase):
    id: str
    is_active: bool
    is_utility: bool = False

    model_config = ConfigDict(from_attributes=True)


class ProviderTestResponse(BaseModel):
    id: str
    connected: bool
    model_available: bool
    status: str  # 'ok' or 'error'
    error_type: Optional[str] = None
    message: str
