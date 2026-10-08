from typing import Protocol, AsyncGenerator

class BaseAIProvider(Protocol):
    async def generate(self, prompt: str) -> str:
        """Generates a complete response for the given prompt."""
        ...

    async def stream(self, prompt: str) -> AsyncGenerator[str, None]:
        """Streams the response for the given prompt."""
        ...
        
    async def validate_connection(self) -> bool:
        """Validates the connection to the provider."""
        ...
