from typing import Any, Dict, List, Literal, Optional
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
    provider_id: Optional[str] = None
    model: Optional[str] = None


class ChatMessage(BaseModel):
    role: str = Field(..., pattern="^(system|user|assistant)$")
    content: str


class ChatRequest(BaseModel):
    messages: List[ChatMessage] = Field(..., min_length=1)
    context: Optional[str] = None
    temperature: Optional[float] = Field(None, ge=0.0, le=1.0)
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
    include_context_usage: bool = Field(
        False, description="Emit context_usage SSE event with exact token & coverage telemetry"
    )
    chat_mode: Literal["auto", "brainstorm", "research", "plan", "ask"] = "auto"
    is_temporary: bool = False
    temporary_context: Optional[str] = None
    provider_id: Optional[str] = None
    model: Optional[str] = None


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
    document_blocks: Optional[List[Dict[str, Any]]] = None
    document_outline: Optional[List[Dict[str, Any]]] = None
    total_blocks: Optional[int] = None
    cursor_block_id: Optional[str] = None
    selected_block_ids: Optional[List[str]] = None
    is_empty_document: Optional[bool] = None
    document_style: Optional[Dict[str, Any]] = None


class InteractRequest(BaseModel):
    prompt: str = Field(..., min_length=1, description="User instruction or question")
    project_id: Optional[str] = None
    conversation_id: Optional[str] = None
    mode: Literal[
        "auto",
        "agent",
        "edit",
        "create",
        "ask",
        "brainstorm",
        "analyze",
        "retrieve",
        "research",
        "remember",
    ] = "auto"
    operation_id: Optional[str] = None
    editor_scope: Optional[EditorScopePayload] = None
    explicit_context: Optional[str] = None
    temporary_context: Optional[str] = None
    messages: Optional[List[ChatMessage]] = None
    allow_web_search: bool = False
    temperature: Optional[float] = Field(None, ge=0.0, le=1.0)
    workspace_tree: Optional[List[Dict[str, Any]]] = None
    permissions: Optional[Dict[str, Any]] = None
    execution_mode: Literal["autonomous", "review"] = "autonomous"
    persist_to_chat: bool = True
    include_recent_chat: bool = False
    chat_reference_messages: Optional[List[ChatMessage]] = None
    provider_id: Optional[str] = None
    model: Optional[str] = None


class ToolResultPayload(BaseModel):
    call_id: str = Field(..., min_length=1)
    tool_name: str = Field(..., min_length=1)
    ok: bool = True
    result: Any = None
    error: Optional[str] = None


class InteractContinueRequest(BaseModel):
    run_id: str = Field(..., min_length=1)
    project_id: Optional[str] = None
    tool_results: List[ToolResultPayload] = Field(default_factory=list)
