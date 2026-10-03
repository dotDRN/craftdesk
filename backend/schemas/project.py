from pydantic import BaseModel, ConfigDict
from typing import List, Optional
from datetime import datetime
from .document import DocumentResponse

class ProjectBase(BaseModel):
    name: str

class ProjectCreate(ProjectBase):
    pass

class ProjectResponse(ProjectBase):
    id: str
    created_at: datetime
    updated_at: datetime
    
    model_config = ConfigDict(from_attributes=True)

class ProjectWithDocumentsResponse(ProjectResponse):
    documents: List[DocumentResponse] = []
