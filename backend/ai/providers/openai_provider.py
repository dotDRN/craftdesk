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

DEFAULT_OPENAI_TIMEOUT = httpx.Timeout(connect=10.0, read=30.0, write=10.0, pool=10.0)


class OpenAICompatibleProvider(BaseAIProvider):
    """Hardened OpenAI-compatible provider with typed request options and resource cleanup."""

    def __init__(
        self,
        base_url: str,
        api_key: str,
        model: str,
        timeout: Optional[httpx.Timeout] = None,
    ):
        self.base_url = (
            base_url.rstrip("/") if base_url else "https://api.openai.com/v1"
        )
        self.api_key = api_key or ""
        self.model = model
        self.timeout = timeout or DEFAULT_OPENAI_TIMEOUT
        self.headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
        }

    def _build_payload(
        self,
        prompt: str,
        system_prompt: Optional[str] = None,
        options: Optional[AIRequestOptions] = None,
        stream: bool = False,
    ) -> Dict[str, Any]:
        messages = []
        if system_prompt:
            messages.append({"role": "system", "content": system_prompt})
        messages.append({"role": "user", "content": prompt})

        payload: Dict[str, Any] = {
            "model": self.model,
            "messages": messages,
            "stream": stream,
        }

        if options:
            if options.temperature is not None:
                payload["temperature"] = options.temperature
            if options.top_p is not None:
                payload["top_p"] = options.top_p
            if options.max_tokens is not None:
                payload["max_tokens"] = options.max_tokens
            if options.stop_sequences:
                payload["stop"] = options.stop_sequences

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
                    f"{self.base_url}/chat/completions",
                    headers=self.headers,
                    json=payload,
                )
                response.raise_for_status()
                data = response.json()
                return data["choices"][0]["message"]["content"]
        except httpx.ConnectError as exc:
            raise AIProviderConnectionError(
                f"Failed to connect to OpenAI endpoint at {self.base_url}: {exc}"
            ) from exc
        except httpx.TimeoutException as exc:
            raise AIProviderTimeoutError(
                f"OpenAI request timed out: {exc}"
            ) from exc
        except httpx.HTTPError as exc:
            raise AIProviderError(f"OpenAI HTTP error: {exc}") from exc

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
                        f"{self.base_url}/chat/completions",
                        headers=self.headers,
                        json=payload,
                        timeout=self.timeout,
                    ) as response:
                        response.raise_for_status()
                        try:
                            async for line in response.aiter_lines():
                                if not line:
                                    continue
                                if line.startswith("data: "):
                                    json_str = line[6:]
                                    if json_str.strip() == "[DONE]":
                                        break
                                    try:
                                        data = json.loads(json_str)
                                        delta = data["choices"][0].get("delta", {})
                                        content = delta.get("content", "")
                                        if content:
                                            yield content
                                    except (json.JSONDecodeError, KeyError, IndexError):
                                        continue
                        finally:
                            await response.aclose()
                except httpx.ConnectError as exc:
                    raise AIProviderConnectionError(
                        f"Failed to connect to OpenAI endpoint at {self.base_url}: {exc}"
                    ) from exc
                except httpx.TimeoutException as exc:
                    raise AIProviderTimeoutError(
                        f"OpenAI stream timed out: {exc}"
                    ) from exc
                except httpx.HTTPError as exc:
                    raise AIProviderError(
                        f"OpenAI HTTP error during streaming: {exc}"
                    ) from exc
        except (AIProviderConnectionError, AIProviderTimeoutError, AIProviderError):
            raise
        except Exception as exc:
            raise AIProviderError(f"Unexpected error in OpenAI stream: {exc}") from exc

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
                response = await client.get(
                    f"{self.base_url}/models", headers=self.headers
                )
                return response.status_code == 200
        except Exception:
            return False
