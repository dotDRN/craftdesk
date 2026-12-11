from typing import Any, Dict, List, Optional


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


class AIProviderRateLimitError(AIProviderError):
    """Raised when a provider returns HTTP 429 or temporary rate/capacity throttling."""

    def __init__(
        self,
        message: str,
        *,
        retry_after_seconds: Optional[float] = None,
        scope: str = "rpm",
        reset_at: Optional[float] = None,
        rate_limit_info: Optional[Dict[str, Any]] = None,
    ) -> None:
        super().__init__(message)
        self.retry_after_seconds = retry_after_seconds
        self.scope = scope
        self.reset_at = reset_at
        self.rate_limit_info = rate_limit_info


class AIProviderCreditsExhaustedError(AIProviderError):
    """Raised when an API key's billing balance or hard quota is exhausted."""

    pass


class AllModelsExhaustedError(AIProviderError):
    """Raised when every configured AI model is in cooldown, budget-reached, or credits-exhausted."""

    def __init__(
        self,
        message: str,
        *,
        next_reset_at: Optional[float] = None,
        details: Optional[List[Dict[str, Any]]] = None,
    ) -> None:
        super().__init__(message)
        self.next_reset_at = next_reset_at
        self.details = details or []
