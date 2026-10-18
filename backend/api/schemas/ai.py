from typing import List, Optional
from pydantic import BaseModel, Field


class RewriteRequest(BaseModel):
    selection: str = Field(..., min_length=1, description="Selected text to rewrite")
    operation: Optional[str] = Field("rewrite", description="Editing operation ID")
    instruction: Optional[str] = Field(
        "Improve phrasing, prose rhythm, and sensory details.",
        description="Instruction for rewrite",
    )
    context: Optional[str] = Field(
        None, description="Optional surrounding text or attached files"
    )
    temperature: Optional[float] = Field(
        None, ge=0.0, le=1.0, description="Override sampling temperature"
    )


class ChatMessage(BaseModel):
    role: str = Field(..., pattern="^(system|user|assistant)$")
    content: str


class ChatRequest(BaseModel):
    messages: List[ChatMessage] = Field(..., min_length=1)
    context: Optional[str] = None
    temperature: Optional[float] = Field(0.7, ge=0.0, le=1.0)
