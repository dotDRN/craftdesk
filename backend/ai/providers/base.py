from typing import Protocol, AsyncGenerator, Optional, List, Dict
from .options import AIRequestOptions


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
        messages: List[Dict[str, str]],
        options: Optional[AIRequestOptions] = None,
    ) -> str:
        """Generates a complete response for a structured multi-turn conversation."""
        ...

    async def chat_stream(
        self,
        messages: List[Dict[str, str]],
        options: Optional[AIRequestOptions] = None,
    ) -> AsyncGenerator[str, None]:
        """Streams response tokens for a structured multi-turn conversation."""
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
