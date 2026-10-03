from pydantic import BaseModel, Field, ConfigDict
from typing import List, Optional
from datetime import datetime

class DocumentBase(BaseModel):
    title: str
    content: Optional[str] = ""

class DocumentCreate(DocumentBase):
    pass

class DocumentUpdate(BaseModel):
    title: Optional[str] = None
    content: Optional[str] = None

class DocumentResponse(DocumentBase):
    id: str
    project_id: str
    created_at: datetime
    updated_at: datetime
    
    model_config = ConfigDict(from_attributes=True)
