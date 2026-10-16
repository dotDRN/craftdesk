import json
from typing import AsyncGenerator, Optional, Any, Dict
import httpx

from .base import BaseAIProvider
from .options import AIRequestOptions
from .exceptions import (
    AIProviderError,
    AIProviderConnectionError,
    AIProviderTimeoutError,
)

DEFAULT_OLLAMA_TIMEOUT = httpx.Timeout(connect=10.0, read=30.0, write=10.0, pool=10.0)


class OllamaProvider(BaseAIProvider):
    """Hardened Ollama provider with typed request options and resource cleanup."""

    def __init__(
        self,
        base_url: str,
        model: str,
        timeout: Optional[httpx.Timeout] = None,
    ):
        self.base_url = base_url.rstrip("/") if base_url else "http://localhost:11434"
        self.model = model
        self.timeout = timeout or DEFAULT_OLLAMA_TIMEOUT

    def _build_payload(
        self,
        prompt: str,
        system_prompt: Optional[str] = None,
        options: Optional[AIRequestOptions] = None,
        stream: bool = False,
    ) -> Dict[str, Any]:
        payload: Dict[str, Any] = {
            "model": self.model,
            "prompt": prompt,
            "stream": stream,
        }
        if system_prompt:
            payload["system"] = system_prompt

        if options:
            ollama_opts: Dict[str, Any] = {}
            if options.temperature is not None:
                ollama_opts["temperature"] = options.temperature
            if options.top_p is not None:
                ollama_opts["top_p"] = options.top_p
            if options.max_tokens is not None:
                ollama_opts["num_predict"] = options.max_tokens
            if options.stop_sequences:
                ollama_opts["stop"] = options.stop_sequences
            if ollama_opts:
                payload["options"] = ollama_opts

        return payload

    async def generate(
        self,
        prompt: str,
        system_prompt: Optional[str] = None,
        options: Optional[AIRequestOptions] = None,
    ) -> str:
        payload = self._build_payload(
            prompt, system_prompt=system_prompt, options=options, stream=False
        )
        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                response = await client.post(
                    f"{self.base_url}/api/generate",
                    json=payload,
                )
                response.raise_for_status()
                return response.json().get("response", "")
        except httpx.ConnectError as exc:
            raise AIProviderConnectionError(
                f"Failed to connect to Ollama at {self.base_url}: {exc}"
            ) from exc
        except httpx.TimeoutException as exc:
            raise AIProviderTimeoutError(
                f"Ollama request timed out: {exc}"
            ) from exc
        except httpx.HTTPError as exc:
            raise AIProviderError(f"Ollama HTTP error: {exc}") from exc

    async def generate_stream(
        self,
        prompt: str,
        system_prompt: Optional[str] = None,
        options: Optional[AIRequestOptions] = None,
    ) -> AsyncGenerator[str, None]:
        payload = self._build_payload(
            prompt, system_prompt=system_prompt, options=options, stream=True
        )
        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                try:
                    async with client.stream(
                        "POST",
                        f"{self.base_url}/api/generate",
                        json=payload,
                        timeout=self.timeout,
                    ) as response:
                        response.raise_for_status()
                        try:
                            async for line in response.aiter_lines():
                                if not line:
                                    continue
                                try:
                                    data = json.loads(line)
                                    chunk = data.get("response", "")
                                    if chunk:
                                        yield chunk
                                    if data.get("done", False):
                                        break
                                except json.JSONDecodeError:
                                    continue
                        finally:
                            await response.aclose()
                except httpx.ConnectError as exc:
                    raise AIProviderConnectionError(
                        f"Failed to connect to Ollama at {self.base_url}: {exc}"
                    ) from exc
                except httpx.TimeoutException as exc:
                    raise AIProviderTimeoutError(
                        f"Ollama stream timed out: {exc}"
                    ) from exc
                except httpx.HTTPError as exc:
                    raise AIProviderError(
                        f"Ollama HTTP error during streaming: {exc}"
                    ) from exc
        except (AIProviderConnectionError, AIProviderTimeoutError, AIProviderError):
            raise
        except Exception as exc:
            raise AIProviderError(f"Unexpected error in Ollama stream: {exc}") from exc

    async def stream(
        self,
        prompt: str,
        system_prompt: Optional[str] = None,
        options: Optional[AIRequestOptions] = None,
    ) -> AsyncGenerator[str, None]:
        async for chunk in self.generate_stream(
            prompt, system_prompt=system_prompt, options=options
        ):
            yield chunk

    async def validate_connection(self) -> bool:
        try:
            async with httpx.AsyncClient(timeout=5.0) as client:
                response = await client.get(f"{self.base_url}/api/tags")
                return response.status_code == 200
        except Exception:
            return False
