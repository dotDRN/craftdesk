from pydantic import BaseModel, ConfigDict
from typing import Optional


class ProviderBase(BaseModel):
    name: str
    provider_type: str  # 'ollama' or 'openai_compatible'
    base_url: Optional[str] = None
    default_model: str


class ProviderCreate(ProviderBase):
    api_key: Optional[str] = None


class ProviderResponse(ProviderBase):
    id: str
    is_active: bool

    model_config = ConfigDict(from_attributes=True)


class ProviderTestResponse(BaseModel):
    id: str
    connected: bool
    model_available: bool
    status: str  # 'ok' or 'error'
    error_type: Optional[str] = None
    message: str
