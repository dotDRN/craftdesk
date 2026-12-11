from dataclasses import dataclass, field
from typing import Any, Dict, Optional, List


@dataclass
class AIRequestOptions:
    """Typed configuration options for AI generation requests."""

    temperature: float = 0.7
    top_p: float = 0.9
    max_tokens: Optional[int] = None
    num_ctx: Optional[int] = None
    stop_sequences: List[str] = field(default_factory=list)
    think: Optional[bool] = None
    tools: Optional[List[Dict[str, Any]]] = None
    tool_choice: Optional[Any] = None
    json_schema: Optional[Dict[str, Any]] = None
