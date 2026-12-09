from dataclasses import dataclass
from typing import Protocol, AsyncGenerator, Optional, List, Dict, Any, Literal
from .options import AIRequestOptions


@dataclass
class ProviderStreamEvent:
    """Typed stream chunk emitted by tool-capable chat providers."""

    type: Literal["text", "tool_call", "usage"]
    text: str = ""
    tool_call_id: str = ""
    tool_name: str = ""
    arguments: Optional[Dict[str, Any]] = None
    prompt_tokens: Optional[int] = None
    completion_tokens: Optional[int] = None


class BaseAIProvider(Protocol):
    """Protocol defining the interface for AI model providers."""

    async def generate(
        self,
        prompt: str,
        system_prompt: Optional[str] = None,
        options: Optional[AIRequestOptions] = None,
    ) -> str:
        """Generates a complete response for the given prompt."""
        ...

    async def generate_stream(
        self,
        prompt: str,
        system_prompt: Optional[str] = None,
        options: Optional[AIRequestOptions] = None,
    ) -> AsyncGenerator[str, None]:
        """Streams response tokens as an asynchronous generator with cancellation support."""
        ...

    async def chat(
        self,
        messages: List[Dict[str, Any]],
        options: Optional[AIRequestOptions] = None,
    ) -> str:
        """Generates a complete response for a structured multi-turn conversation."""
        ...

    async def chat_stream(
        self,
        messages: List[Dict[str, Any]],
        options: Optional[AIRequestOptions] = None,
    ) -> AsyncGenerator[str, None]:
        """Streams response tokens for a structured multi-turn conversation."""
        ...

    async def chat_with_tools_stream(
        self,
        messages: List[Dict[str, Any]],
        tools: List[Dict[str, Any]],
        options: Optional[AIRequestOptions] = None,
    ) -> AsyncGenerator[ProviderStreamEvent, None]:
        """Streams text chunks and structured tool_call events for tool-capable models."""
        ...

    async def stream(
        self,
        prompt: str,
        system_prompt: Optional[str] = None,
        options: Optional[AIRequestOptions] = None,
    ) -> AsyncGenerator[str, None]:
        """Alias for generate_stream to preserve backward compatibility."""
        ...

    async def validate_connection(self) -> bool:
        """Validates that the provider endpoint and credentials are reachable and valid."""
        ...
