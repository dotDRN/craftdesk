import json
import uuid
from typing import AsyncGenerator, Optional, Any, Dict, List
import httpx

from .base import BaseAIProvider, ProviderStreamEvent
from .options import AIRequestOptions
from .exceptions import (
    AIProviderError,
    AIProviderConnectionError,
    AIProviderTimeoutError,
    ToolCallingUnsupportedError,
)

DEFAULT_OLLAMA_TIMEOUT = httpx.Timeout(connect=10.0, read=180.0, write=10.0, pool=10.0)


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
        self.last_usage: Optional[Dict[str, int]] = None

    def _capture_usage(self, data: Dict[str, Any]) -> Optional[Dict[str, int]]:
        prompt_eval = data.get("prompt_eval_count")
        eval_cnt = data.get("eval_count")
        if prompt_eval is not None or eval_cnt is not None:
            usage = {
                "prompt_tokens": int(prompt_eval or 0),
                "completion_tokens": int(eval_cnt or 0),
            }
            self.last_usage = usage
            return usage
        return None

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
            if options.think is not None:
                payload["think"] = options.think
            if options.json_schema is not None:
                payload["format"] = options.json_schema
            ollama_opts: Dict[str, Any] = {}
            if options.temperature is not None:
                ollama_opts["temperature"] = options.temperature
            if options.top_p is not None:
                ollama_opts["top_p"] = options.top_p
            if options.max_tokens is not None:
                ollama_opts["num_predict"] = options.max_tokens
            if options.num_ctx is not None:
                ollama_opts["num_ctx"] = options.num_ctx
            if options.stop_sequences:
                ollama_opts["stop"] = options.stop_sequences
            if ollama_opts:
                payload["options"] = ollama_opts

        return payload

    def _build_chat_payload(
        self,
        messages: List[Dict[str, Any]],
        options: Optional[AIRequestOptions] = None,
        stream: bool = False,
    ) -> Dict[str, Any]:
        payload: Dict[str, Any] = {
            "model": self.model,
            "messages": messages,
            "stream": stream,
        }
        if options:
            if options.tools:
                payload["tools"] = options.tools
            if options.think is not None:
                payload["think"] = options.think
            if options.json_schema is not None:
                payload["format"] = options.json_schema
            ollama_opts: Dict[str, Any] = {}
            if options.temperature is not None:
                ollama_opts["temperature"] = options.temperature
            if options.top_p is not None:
                ollama_opts["top_p"] = options.top_p
            if options.max_tokens is not None:
                ollama_opts["num_predict"] = options.max_tokens
            if options.num_ctx is not None:
                ollama_opts["num_ctx"] = options.num_ctx
            if options.stop_sequences:
                ollama_opts["stop"] = options.stop_sequences
            if ollama_opts:
                payload["options"] = ollama_opts
        return payload

    async def chat(
        self,
        messages: List[Dict[str, Any]],
        options: Optional[AIRequestOptions] = None,
    ) -> str:
        payload = self._build_chat_payload(messages, options=options, stream=False)
        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                response = await client.post(
                    f"{self.base_url}/api/chat",
                    json=payload,
                )
                response.raise_for_status()
                try:
                    data = response.json()
                    if not isinstance(data, dict):
                        raise AIProviderError("Malformed response from Ollama /api/chat: expected JSON object")
                    if data.get("error"):
                        raise AIProviderError(f"Ollama error: {data['error']}")
                    msg = data.get("message")
                    if isinstance(msg, dict):
                        return str(msg.get("content", ""))
                    return str(data.get("response", ""))
                except (json.JSONDecodeError, ValueError, TypeError) as exc:
                    raise AIProviderError(f"Malformed response from Ollama /api/chat: {exc}") from exc
        except httpx.ConnectError as exc:
            raise AIProviderConnectionError(
                f"Failed to connect to Ollama at {self.base_url}: {exc}"
            ) from exc
        except httpx.TimeoutException as exc:
            raise AIProviderTimeoutError(
                f"Ollama chat request timed out: {exc}"
            ) from exc
        except httpx.HTTPError as exc:
            raise AIProviderError(f"Ollama HTTP error: {exc}") from exc

    async def chat_stream(
        self,
        messages: List[Dict[str, Any]],
        options: Optional[AIRequestOptions] = None,
    ) -> AsyncGenerator[str, None]:
        self.last_usage = None
        payload = self._build_chat_payload(messages, options=options, stream=True)
        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                try:
                    async with client.stream(
                        "POST",
                        f"{self.base_url}/api/chat",
                        json=payload,
                        timeout=self.timeout,
                    ) as response:
                        if (
                            isinstance(getattr(response, "status_code", None), int)
                            and response.status_code >= 400
                        ):
                            body_bytes = await response.aread()
                            detail = ""
                            try:
                                err_data = json.loads(
                                    body_bytes.decode("utf-8", errors="replace")
                                )
                                if isinstance(err_data, dict) and err_data.get("error"):
                                    detail = str(err_data["error"])
                            except Exception:
                                detail = body_bytes.decode(
                                    "utf-8", errors="replace"
                                ).strip()
                            if detail:
                                raise AIProviderError(
                                    f"Ollama error (HTTP {response.status_code}): {detail}"
                                )
                        response.raise_for_status()
                        try:
                            async for line in response.aiter_lines():
                                if not line:
                                    continue
                                try:
                                    data = json.loads(line)
                                    if isinstance(data, dict) and data.get("error"):
                                        raise AIProviderError(
                                            f"Ollama stream error: {data['error']}"
                                        )
                                    msg = data.get("message")
                                    chunk = ""
                                    if isinstance(msg, dict):
                                        chunk = msg.get("content", "")
                                    elif "response" in data:
                                        chunk = data.get("response", "")
                                    if chunk:
                                        yield chunk
                                    if data.get("done", False):
                                        self._capture_usage(data)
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
                        f"Ollama chat stream timed out: {exc}"
                    ) from exc
                except httpx.HTTPError as exc:
                    raise AIProviderError(
                        f"Ollama HTTP error during chat streaming: {exc}"
                    ) from exc
        except (AIProviderConnectionError, AIProviderTimeoutError, AIProviderError):
            raise
        except Exception as exc:
            raise AIProviderError(f"Unexpected error in Ollama chat stream: {exc}") from exc

    async def chat_with_tools_stream(
        self,
        messages: List[Dict[str, Any]],
        tools: List[Dict[str, Any]],
        options: Optional[AIRequestOptions] = None,
    ) -> AsyncGenerator[ProviderStreamEvent, None]:
        merged_opts = AIRequestOptions(
            temperature=options.temperature if options else 0.25,
            top_p=options.top_p if options else 0.9,
            max_tokens=options.max_tokens if options else None,
            num_ctx=options.num_ctx if options else None,
            stop_sequences=list(options.stop_sequences) if options else [],
            think=options.think if options else False,
            tools=tools,
        )
        self.last_usage = None
        payload = self._build_chat_payload(messages, options=merged_opts, stream=True)
        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                try:
                    async with client.stream(
                        "POST",
                        f"{self.base_url}/api/chat",
                        json=payload,
                        timeout=self.timeout,
                    ) as response:
                        if (
                            isinstance(getattr(response, "status_code", None), int)
                            and response.status_code >= 400
                        ):
                            body_bytes = await response.aread()
                            detail = ""
                            try:
                                err_data = json.loads(
                                    body_bytes.decode("utf-8", errors="replace")
                                )
                                if isinstance(err_data, dict) and err_data.get("error"):
                                    detail = str(err_data["error"])
                            except Exception:
                                detail = body_bytes.decode(
                                    "utf-8", errors="replace"
                                ).strip()
                            lower_detail = detail.lower()
                            if (
                                response.status_code == 400
                                and "tool" in lower_detail
                                and (
                                    "support" in lower_detail
                                    or "unsupported" in lower_detail
                                    or "invalid" in lower_detail
                                )
                            ):
                                raise ToolCallingUnsupportedError(
                                    f"Ollama model '{self.model}' does not support native tool calling: {detail}"
                                )
                            if detail:
                                raise AIProviderError(
                                    f"Ollama error (HTTP {response.status_code}): {detail}"
                                )
                        response.raise_for_status()
                        try:
                            async for line in response.aiter_lines():
                                if not line:
                                    continue
                                try:
                                    data = json.loads(line)
                                    if isinstance(data, dict) and data.get("error"):
                                        err_str = str(data["error"])
                                        if "tool" in err_str.lower() and "support" in err_str.lower():
                                            raise ToolCallingUnsupportedError(err_str)
                                        raise AIProviderError(
                                            f"Ollama stream error: {err_str}"
                                        )
                                    msg = data.get("message")
                                    if isinstance(msg, dict):
                                        chunk = msg.get("content", "")
                                        if chunk:
                                            yield ProviderStreamEvent(type="text", text=str(chunk))
                                        tool_calls = msg.get("tool_calls")
                                        if isinstance(tool_calls, list):
                                            for tc in tool_calls:
                                                if not isinstance(tc, dict):
                                                    continue
                                                fn = tc.get("function") or {}
                                                fn_name = str(fn.get("name", "")).strip()
                                                if not fn_name:
                                                    continue
                                                raw_args = fn.get("arguments", {})
                                                if isinstance(raw_args, str):
                                                    try:
                                                        parsed_args = json.loads(raw_args) if raw_args.strip() else {}
                                                    except json.JSONDecodeError:
                                                        parsed_args = {}
                                                elif isinstance(raw_args, dict):
                                                    parsed_args = raw_args
                                                else:
                                                    parsed_args = {}
                                                call_id = str(tc.get("id") or f"call_{uuid.uuid4().hex[:12]}")
                                                yield ProviderStreamEvent(
                                                    type="tool_call",
                                                    tool_call_id=call_id,
                                                    tool_name=fn_name,
                                                    arguments=parsed_args,
                                                )
                                    elif "response" in data and data["response"]:
                                        yield ProviderStreamEvent(
                                            type="text", text=str(data["response"])
                                        )
                                    if data.get("done", False):
                                        usage = self._capture_usage(data)
                                        if usage:
                                            yield ProviderStreamEvent(
                                                type="usage",
                                                prompt_tokens=usage["prompt_tokens"],
                                                completion_tokens=usage["completion_tokens"],
                                            )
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
                        f"Ollama tool stream timed out: {exc}"
                    ) from exc
                except httpx.HTTPError as exc:
                    raise AIProviderError(
                        f"Ollama HTTP error during tool streaming: {exc}"
                    ) from exc
        except (
            ToolCallingUnsupportedError,
            AIProviderConnectionError,
            AIProviderTimeoutError,
            AIProviderError,
        ):
            raise
        except Exception as exc:
            raise AIProviderError(f"Unexpected error in Ollama tool stream: {exc}") from exc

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
                try:
                    data = response.json()
                    if not isinstance(data, dict):
                        raise AIProviderError("Malformed response from Ollama: expected JSON object")
                    if data.get("error"):
                        raise AIProviderError(f"Ollama error: {data['error']}")
                    return str(data.get("response", ""))
                except (json.JSONDecodeError, ValueError, TypeError) as exc:
                    raise AIProviderError(f"Malformed response from Ollama: {exc}") from exc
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
        self.last_usage = None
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
                        if (
                            isinstance(getattr(response, "status_code", None), int)
                            and response.status_code >= 400
                        ):
                            body_bytes = await response.aread()
                            detail = ""
                            try:
                                err_data = json.loads(
                                    body_bytes.decode("utf-8", errors="replace")
                                )
                                if isinstance(err_data, dict) and err_data.get("error"):
                                    detail = str(err_data["error"])
                            except Exception:
                                detail = body_bytes.decode(
                                    "utf-8", errors="replace"
                                ).strip()
                            if detail:
                                raise AIProviderError(
                                    f"Ollama error (HTTP {response.status_code}): {detail}"
                                )
                        response.raise_for_status()
                        try:
                            async for line in response.aiter_lines():
                                if not line:
                                    continue
                                try:
                                    data = json.loads(line)
                                    if isinstance(data, dict) and data.get("error"):
                                        raise AIProviderError(
                                            f"Ollama stream error: {data['error']}"
                                        )
                                    chunk = data.get("response", "")
                                    if chunk:
                                        yield chunk
                                    if data.get("done", False):
                                        self._capture_usage(data)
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

    async def check_health(self) -> Dict[str, Any]:
        if not self.base_url.startswith(("http://", "https://")) or not (
            self.model and self.model.strip()
        ):
            return {
                "connected": False,
                "model_available": False,
                "status": "error",
                "error_type": "invalid_configuration",
                "message": "Invalid base URL or missing default model.",
            }
        try:
            async with httpx.AsyncClient(timeout=5.0) as client:
                response = await client.get(f"{self.base_url}/api/tags")
                if response.status_code >= 400:
                    return {
                        "connected": False,
                        "model_available": False,
                        "status": "error",
                        "error_type": "network_failure",
                        "message": f"Ollama returned HTTP {response.status_code}.",
                    }
                try:
                    data = response.json()
                except Exception:
                    return {
                        "connected": True,
                        "model_available": False,
                        "status": "error",
                        "error_type": "malformed_response",
                        "message": "Malformed JSON response from Ollama /api/tags.",
                    }
                if not isinstance(data, dict) or not isinstance(
                    data.get("models"), list
                ):
                    return {
                        "connected": True,
                        "model_available": False,
                        "status": "error",
                        "error_type": "malformed_response",
                        "message": "Malformed response structure from Ollama /api/tags.",
                    }
                model_names = [
                    str(m.get("name", ""))
                    for m in data["models"]
                    if isinstance(m, dict)
                ]
                target = self.model.strip()
                matched = any(
                    name == target
                    or name == f"{target}:latest"
                    or (":" not in target and name.split(":")[0] == target)
                    for name in model_names
                )
                if not matched:
                    available_str = (
                        ", ".join(n for n in model_names if n) or "none"
                    )
                    return {
                        "connected": True,
                        "model_available": False,
                        "status": "error",
                        "error_type": "model_unavailable",
                        "message": f"Connected to Ollama, but model '{target}' is not installed (available: {available_str}).",
                    }
                return {
                    "connected": True,
                    "model_available": True,
                    "status": "ok",
                    "error_type": None,
                    "message": f"Connected to Ollama ({target} ready).",
                }
        except httpx.TimeoutException:
            return {
                "connected": False,
                "model_available": False,
                "status": "error",
                "error_type": "timeout",
                "message": f"Timed out connecting to Ollama at {self.base_url}.",
            }
        except httpx.HTTPError as exc:
            return {
                "connected": False,
                "model_available": False,
                "status": "error",
                "error_type": "network_failure",
                "message": f"Failed to connect to Ollama at {self.base_url}: {exc}",
            }
        except Exception as exc:
            return {
                "connected": False,
                "model_available": False,
                "status": "error",
                "error_type": "network_failure",
                "message": f"Connection check failed: {exc}",
            }

    async def detect_context_window(self) -> Optional[int]:
        """Queries Ollama /api/show for the active model's configured context_length."""
        if not self.base_url.startswith(("http://", "https://")) or not self.model:
            return None
        try:
            async with httpx.AsyncClient(timeout=3.0) as client:
                response = await client.post(
                    f"{self.base_url}/api/show",
                    json={"name": self.model.strip()},
                )
                if response.status_code != 200:
                    return None
                data = response.json()
                if not isinstance(data, dict):
                    return None
                model_info = data.get("model_info")
                if isinstance(model_info, dict):
                    for k, v in model_info.items():
                        if str(k).endswith(".context_length") and isinstance(v, (int, float)) and v >= 2048:
                            return int(v)
                params_str = str(data.get("parameters") or "")
                for line in params_str.splitlines():
                    parts = line.split()
                    if len(parts) >= 2 and parts[0] == "num_ctx":
                        try:
                            val = int(parts[1])
                            if val >= 2048:
                                return val
                        except ValueError:
                            pass
        except Exception:
            return None
        return None

    async def list_models(self) -> List[Dict[str, Any]]:
        """Lists installed Ollama models from /api/tags."""
        if not self.base_url.startswith(("http://", "https://")):
            return []
        try:
            async with httpx.AsyncClient(timeout=5.0) as client:
                response = await client.get(f"{self.base_url}/api/tags")
                if response.status_code >= 400:
                    return []
                data = response.json()
                raw = data.get("models") if isinstance(data, dict) else None
                if not isinstance(raw, list):
                    return []
                out: List[Dict[str, Any]] = []
                for item in raw:
                    if not isinstance(item, dict):
                        continue
                    name = str(item.get("name", "")).strip()
                    if not name:
                        continue
                    out.append(
                        {
                            "id": name,
                            "label": name,
                            "context_window": 32768 if "qwen3" in name.lower() else 12288,
                            "input_price_per_1m": 0.0,
                            "output_price_per_1m": 0.0,
                        }
                    )
                return out
        except Exception:
            return []

    async def get_loaded_models(self) -> List[Dict[str, Any]]:
        """Queries Ollama /api/ps to return models currently resident in GPU VRAM / RAM."""
        if not self.base_url.startswith(("http://", "https://")):
            return []
        try:
            async with httpx.AsyncClient(timeout=4.0) as client:
                response = await client.get(f"{self.base_url}/api/ps")
                if response.status_code >= 400:
                    return []
                data = response.json()
                raw = data.get("models") if isinstance(data, dict) else None
                if not isinstance(raw, list):
                    return []
                out: List[Dict[str, Any]] = []
                for item in raw:
                    if not isinstance(item, dict):
                        continue
                    out.append(
                        {
                            "name": str(item.get("name") or item.get("model") or ""),
                            "size": int(item.get("size") or 0),
                            "size_vram": int(item.get("size_vram") or 0),
                            "expires_at": item.get("expires_at"),
                        }
                    )
                return out
        except Exception:
            return []

    async def validate_connection(self) -> bool:
        try:
            async with httpx.AsyncClient(timeout=5.0) as client:
                response = await client.get(f"{self.base_url}/api/tags")
                return response.status_code == 200
        except Exception:
            return False

    async def embed(
        self,
        texts: list[str],
        model: Optional[str] = None,
        cpu_only: bool = True,
    ) -> list[list[float]]:
        """Generates dense vector embeddings via Ollama /api/embed.

        Defaults to CPU execution (num_gpu=0) so the active generation LLM
        is never evicted from GPU VRAM during background indexing or retrieval.
        """
        if not texts:
            return []

        embed_model = (model or "nomic-embed-text").strip()
        payload: Dict[str, Any] = {
            "model": embed_model,
            "input": texts,
        }
        if cpu_only:
            payload["options"] = {"num_gpu": 0}

        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                response = await client.post(
                    f"{self.base_url}/api/embed",
                    json=payload,
                )
                response.raise_for_status()
                data = response.json()
                if not isinstance(data, dict):
                    raise AIProviderError("Malformed embedding response from Ollama")
                if data.get("error"):
                    raise AIProviderError(f"Ollama embedding error: {data['error']}")
                embeddings = data.get("embeddings")
                if not isinstance(embeddings, list):
                    raise AIProviderError("Missing 'embeddings' list in Ollama response")
                return [[float(x) for x in vec] for vec in embeddings]
        except httpx.ConnectError as exc:
            raise AIProviderConnectionError(
                f"Failed to connect to Ollama at {self.base_url}: {exc}"
            ) from exc
        except httpx.TimeoutException as exc:
            raise AIProviderTimeoutError(
                f"Ollama embedding request timed out: {exc}"
            ) from exc
        except httpx.HTTPError as exc:
            raise AIProviderError(f"Ollama HTTP error during embedding: {exc}") from exc

