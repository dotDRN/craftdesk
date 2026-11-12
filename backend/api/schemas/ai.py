from typing import Dict, List, Literal, Optional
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
    project_id: Optional[str] = Field(
        None, description="Optional project ID for automatic RAG retrieval"
    )
    conversation_id: Optional[str] = Field(
        None, description="Optional conversation ID for episodic memory"
    )
    active_doc_path: Optional[str] = Field(
        None, description="Optional active document path for overlap suppression"
    )
    active_selection_start: Optional[int] = Field(None)
    active_selection_end: Optional[int] = Field(None)
    allow_web_search: bool = Field(
        False, description="Whether to allow online web search during rewrite"
    )


class ChatMessage(BaseModel):
    role: str = Field(..., pattern="^(system|user|assistant)$")
    content: str


class ChatRequest(BaseModel):
    messages: List[ChatMessage] = Field(..., min_length=1)
    context: Optional[str] = None
    temperature: Optional[float] = Field(0.7, ge=0.0, le=1.0)
    project_id: Optional[str] = Field(
        None, description="Optional project ID for automatic RAG retrieval"
    )
    conversation_id: Optional[str] = Field(
        None, description="Optional conversation ID for persistence & memory"
    )
    active_doc_path: Optional[str] = Field(
        None, description="Optional active document path for overlap suppression"
    )
    active_document_excerpt: Optional[str] = Field(
        None, description="Optional active editor document excerpt"
    )
    active_selection_start: Optional[int] = Field(None)
    active_selection_end: Optional[int] = Field(None)
    allow_web_search: bool = Field(
        False, description="Whether to allow online web search"
    )


class EditorScopePayload(BaseModel):
    document_path: Optional[str] = None
    scope_type: Literal[
        "selection", "block_range", "insert_at_cursor", "full_document", "none"
    ] = "none"
    selected_text: Optional[str] = None
    surrounding_before: Optional[str] = None
    surrounding_after: Optional[str] = None
    selection_start: Optional[int] = None
    selection_end: Optional[int] = None
    section_heading: Optional[str] = None
    active_document_excerpt: Optional[str] = None
    buffer_version: Optional[int] = None


class InteractRequest(BaseModel):
    prompt: str = Field(..., min_length=1, description="User instruction or question")
    project_id: Optional[str] = None
    conversation_id: Optional[str] = None
    mode: Literal[
        "auto", "edit", "create", "ask", "brainstorm", "analyze", "retrieve", "research", "remember"
    ] = "auto"
    operation_id: Optional[str] = None
    editor_scope: Optional[EditorScopePayload] = None
    explicit_context: Optional[str] = None
    messages: Optional[List[ChatMessage]] = None
    allow_web_search: bool = False
    temperature: Optional[float] = Field(None, ge=0.0, le=1.0)
