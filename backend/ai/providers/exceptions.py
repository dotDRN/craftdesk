class AIProviderError(Exception):
    """Base exception for all AI provider errors."""

    pass


class AIProviderConnectionError(AIProviderError):
    """Raised when unable to establish a network connection to the AI provider endpoint."""

    pass


class AIProviderTimeoutError(AIProviderError):
    """Raised when request, first-token, or idle chunk timeout is exceeded."""

    pass


class ToolCallingUnsupportedError(AIProviderError):
    """Raised when a model or endpoint reports that native tool calling is not supported."""

    pass
