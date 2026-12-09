import json
import re
import time
import uuid
from typing import AsyncGenerator, Optional, Any, Dict, List
import httpx

from .base import BaseAIProvider, ProviderStreamEvent
from .catalog import infer_model_metadata, parse_duration_seconds
from .options import AIRequestOptions
from .exceptions import (
    AIProviderError,
    AIProviderConnectionError,
    AIProviderCreditsExhaustedError,
    AIProviderRateLimitError,
    AIProviderTimeoutError,
    ToolCallingUnsupportedError,
)

DEFAULT_OPENAI_TIMEOUT = httpx.Timeout(connect=10.0, read=120.0, write=10.0, pool=10.0)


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
        self.last_usage: Optional[Dict[str, int]] = None
        self.last_rate_limits: Optional[Dict[str, Any]] = None
        self._disable_stream_options: bool = False

    def _is_reasoning_model(self) -> bool:
        m = (self.model or "").lower().strip()
        bare = m.split("/")[-1]
        return bool(
            re.match(r"^(?:o1|o3|o4)(?:[-]|$)", bare) or bare.startswith("gpt-5")
        )

    def _supports_custom_sampling(self) -> bool:
        m = (self.model or "").lower().strip()
        bare = m.split("/")[-1]
        return not bool(re.match(r"^(?:o1|o3|o4)(?:[-]|$)", bare))

    @staticmethod
    def _parse_int_header(headers: Any, name: str) -> Optional[int]:
        if not headers or not hasattr(headers, "get"):
            return None
        val = headers.get(name)
        if not isinstance(val, (str, int, float)):
            return None
        try:
            return int(float(str(val).strip()))
        except (ValueError, TypeError):
            return None

    def _capture_rate_limits(self, headers: Any) -> Optional[Dict[str, Any]]:
        if not headers or not hasattr(headers, "get"):
            return None
        rpm_limit = self._parse_int_header(headers, "x-ratelimit-limit-requests")
        rpm_remaining = self._parse_int_header(headers, "x-ratelimit-remaining-requests")
        tpm_limit = self._parse_int_header(headers, "x-ratelimit-limit-tokens")
        tpm_remaining = self._parse_int_header(headers, "x-ratelimit-remaining-tokens")
        raw_req_r = headers.get("x-ratelimit-reset-requests")
        raw_tok_r = headers.get("x-ratelimit-reset-tokens")
        raw_retry = headers.get("retry-after")
        reset_req_s = parse_duration_seconds(raw_req_r) if isinstance(raw_req_r, (str, int, float)) else None
        reset_tok_s = parse_duration_seconds(raw_tok_r) if isinstance(raw_tok_r, (str, int, float)) else None
        retry_after_s = parse_duration_seconds(raw_retry) if isinstance(raw_retry, (str, int, float)) else None

        delays = [d for d in (retry_after_s, reset_tok_s, reset_req_s) if d is not None]
        reset_at = (time.time() + max(delays)) if delays else None

        if (
            rpm_limit is None
            and rpm_remaining is None
            and tpm_limit is None
            and tpm_remaining is None
            and reset_at is None
        ):
            return None

        info: Dict[str, Any] = {
            "rpm_limit": rpm_limit,
            "rpm_remaining": rpm_remaining,
            "tpm_limit": tpm_limit,
            "tpm_remaining": tpm_remaining,
            "reset_at": reset_at,
            "retry_after_seconds": retry_after_s or reset_tok_s or reset_req_s,
        }
        self.last_rate_limits = info
        return info

    def _raise_for_http_error_payload(
        self, status_code: int, body_text: str, headers: Any
    ) -> None:
        detail = ""
        err_code = ""
        try:
            err_data = json.loads(body_text)
            if isinstance(err_data, dict):
                err_obj = err_data.get("error")
                if isinstance(err_obj, dict):
                    detail = str(err_obj.get("message", ""))
                    err_code = str(err_obj.get("code", "") or err_obj.get("type", ""))
                elif err_obj:
                    detail = str(err_obj)
        except Exception:
            detail = body_text.strip()

        lower_all = f"{err_code} {detail}".lower()
        if status_code == 402 or (
            status_code in (400, 403, 429)
            and any(
                marker in lower_all
                for marker in (
                    "insufficient_quota",
                    "credit_balance_exhausted",
                    "billing_hard_limit_reached",
                    "exceeded your current quota",
                    "insufficient credits",
                )
            )
        ):
            raise AIProviderCreditsExhaustedError(
                detail or f"Provider credits or billing quota exhausted (HTTP {status_code})."
            )

        if status_code == 429:
            rl = self._capture_rate_limits(headers) or {}
            retry_s = rl.get("retry_after_seconds") or 60.0
            reset_at = rl.get("reset_at") or (time.time() + float(retry_s))
            scope = "tpm" if "token" in lower_all else "rpm"
            raise AIProviderRateLimitError(
                detail or "Rate limit exceeded (HTTP 429).",
                retry_after_seconds=float(retry_s),
                scope=scope,
                reset_at=float(reset_at),
                rate_limit_info=rl,
            )

        if detail:
            raise AIProviderError(f"OpenAI error (HTTP {status_code}): {detail}")

    def _capture_usage(self, data: Dict[str, Any]) -> Optional[Dict[str, int]]:
        usage_obj = data.get("usage")
        if isinstance(usage_obj, dict) and (
            usage_obj.get("prompt_tokens") is not None
            or usage_obj.get("completion_tokens") is not None
        ):
            usage = {
                "prompt_tokens": int(usage_obj.get("prompt_tokens") or 0),
                "completion_tokens": int(usage_obj.get("completion_tokens") or 0),
            }
            self.last_usage = usage
            return usage
        return None

    def infer_context_window(self) -> int:
        return int(infer_model_metadata("openai", self.model)["context_window"])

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
        if stream and not self._disable_stream_options:
            payload["stream_options"] = {"include_usage": True}

        if options:
            allow_sampling = self._supports_custom_sampling()
            if allow_sampling and options.temperature is not None:
                payload["temperature"] = options.temperature
            if allow_sampling and options.top_p is not None:
                payload["top_p"] = options.top_p
            if options.max_tokens is not None:
                if self._is_reasoning_model():
                    payload["max_completion_tokens"] = options.max_tokens
                else:
                    payload["max_tokens"] = options.max_tokens
            if options.stop_sequences:
                payload["stop"] = options.stop_sequences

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
        if stream and not self._disable_stream_options:
            payload["stream_options"] = {"include_usage": True}
        if options:
            if options.tools:
                payload["tools"] = options.tools
            if options.tool_choice is not None:
                payload["tool_choice"] = options.tool_choice
            if options.json_schema is not None:
                payload["response_format"] = {
                    "type": "json_schema",
                    "json_schema": {
                        "name": "structured_output",
                        "strict": False,
                        "schema": options.json_schema,
                    },
                }
            allow_sampling = self._supports_custom_sampling()
            if allow_sampling and options.temperature is not None:
                payload["temperature"] = options.temperature
            if allow_sampling and options.top_p is not None:
                payload["top_p"] = options.top_p
            if options.max_tokens is not None:
                if self._is_reasoning_model():
                    payload["max_completion_tokens"] = options.max_tokens
                else:
                    payload["max_tokens"] = options.max_tokens
            if options.stop_sequences:
                payload["stop"] = options.stop_sequences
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
                    f"{self.base_url}/chat/completions",
                    headers=self.headers,
                    json=payload,
                )
                if (
                    response.status_code == 400
                    and options
                    and options.json_schema is not None
                    and "response_format" in payload
                ):
                    # Fallback for OpenAI-compatible backends that only accept json_object
                    fallback_payload = dict(payload)
                    fallback_payload["response_format"] = {"type": "json_object"}
                    response = await client.post(
                        f"{self.base_url}/chat/completions",
                        headers=self.headers,
                        json=fallback_payload,
                    )
                if (
                    isinstance(getattr(response, "status_code", None), int)
                    and response.status_code >= 400
                ):
                    self._raise_for_http_error_payload(
                        response.status_code,
                        getattr(response, "text", "") or "",
                        getattr(response, "headers", None),
                    )
                response.raise_for_status()
                self._capture_rate_limits(getattr(response, "headers", None))
                try:
                    data = response.json()
                    self._capture_usage(data)
                    return str(data["choices"][0]["message"]["content"])
                except (json.JSONDecodeError, KeyError, IndexError, TypeError, ValueError) as exc:
                    raise AIProviderError(
                        f"Malformed response from OpenAI-compatible endpoint: {exc}"
                    ) from exc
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

    async def chat_stream(
        self,
        messages: List[Dict[str, Any]],
        options: Optional[AIRequestOptions] = None,
    ) -> AsyncGenerator[str, None]:
        self.last_usage = None
        payload = self._build_chat_payload(messages, options=options, stream=True)
        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                for attempt in range(2):
                    try:
                        async with client.stream(
                            "POST",
                            f"{self.base_url}/chat/completions",
                            headers=self.headers,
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
                                    if isinstance(err_data, dict):
                                        err_obj = err_data.get("error")
                                        if isinstance(err_obj, dict):
                                            detail = str(err_obj.get("message", ""))
                                        elif err_obj:
                                            detail = str(err_obj)
                                except Exception:
                                    detail = body_bytes.decode(
                                        "utf-8", errors="replace"
                                    ).strip()
                                if (
                                    attempt == 0
                                    and response.status_code == 400
                                    and "stream_options" in payload
                                    and "stream_options" in detail.lower()
                                ):
                                    self._disable_stream_options = True
                                    payload.pop("stream_options", None)
                                    continue
                                if detail or response.status_code in (402, 429):
                                    self._raise_for_http_error_payload(
                                        response.status_code,
                                        body_bytes.decode("utf-8", errors="replace"),
                                        getattr(response, "headers", None),
                                    )
                            response.raise_for_status()
                            self._capture_rate_limits(getattr(response, "headers", None))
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
                                            self._capture_usage(data)
                                            choices = data.get("choices") or []
                                            if choices:
                                                delta = choices[0].get("delta", {})
                                                content = delta.get("content", "")
                                                if content:
                                                    yield content
                                        except (json.JSONDecodeError, KeyError, IndexError):
                                            continue
                            finally:
                                await response.aclose()
                            break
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
        except (
            AIProviderConnectionError,
            AIProviderTimeoutError,
            AIProviderRateLimitError,
            AIProviderCreditsExhaustedError,
            AIProviderError,
        ):
            raise
        except Exception as exc:
            raise AIProviderError(f"Unexpected error in OpenAI stream: {exc}") from exc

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
            stop_sequences=list(options.stop_sequences) if options else [],
            tools=tools,
            tool_choice=options.tool_choice if options else None,
        )
        self.last_usage = None
        payload = self._build_chat_payload(messages, options=merged_opts, stream=True)
        pending_calls: Dict[int, Dict[str, Any]] = {}

        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                for attempt in range(2):
                    try:
                        async with client.stream(
                            "POST",
                            f"{self.base_url}/chat/completions",
                            headers=self.headers,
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
                                    if isinstance(err_data, dict):
                                        err_obj = err_data.get("error")
                                        if isinstance(err_obj, dict):
                                            detail = str(err_obj.get("message", ""))
                                        elif err_obj:
                                            detail = str(err_obj)
                                except Exception:
                                    detail = body_bytes.decode(
                                        "utf-8", errors="replace"
                                    ).strip()
                                lower_detail = detail.lower()
                                if (
                                    attempt == 0
                                    and response.status_code == 400
                                    and "stream_options" in payload
                                    and "stream_options" in lower_detail
                                ):
                                    self._disable_stream_options = True
                                    payload.pop("stream_options", None)
                                    continue
                                if (
                                    response.status_code == 400
                                    and "tool" in lower_detail
                                    and (
                                        "support" in lower_detail
                                        or "unsupported" in lower_detail
                                        or "not allowed" in lower_detail
                                    )
                                ):
                                    raise ToolCallingUnsupportedError(
                                        f"Model '{self.model}' does not support tool calling: {detail}"
                                    )
                                if detail or response.status_code in (402, 429):
                                    self._raise_for_http_error_payload(
                                        response.status_code,
                                        body_bytes.decode("utf-8", errors="replace"),
                                        getattr(response, "headers", None),
                                    )
                            response.raise_for_status()
                            self._capture_rate_limits(getattr(response, "headers", None))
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
                                            self._capture_usage(data)
                                            choices = data.get("choices") or []
                                            if not choices:
                                                continue
                                            choice = choices[0]
                                            delta = choice.get("delta", {})
                                            content = delta.get("content", "")
                                            if content:
                                                yield ProviderStreamEvent(
                                                    type="text", text=str(content)
                                                )
                                            tc_deltas = delta.get("tool_calls")
                                            if isinstance(tc_deltas, list):
                                                for tc in tc_deltas:
                                                    if not isinstance(tc, dict):
                                                        continue
                                                    idx = int(tc.get("index", 0))
                                                    entry = pending_calls.setdefault(
                                                        idx,
                                                        {
                                                            "id": "",
                                                            "name": "",
                                                            "arguments": "",
                                                        },
                                                    )
                                                    if tc.get("id"):
                                                        entry["id"] = str(tc["id"])
                                                    fn = tc.get("function") or {}
                                                    if fn.get("name"):
                                                        entry["name"] += str(fn["name"])
                                                    if fn.get("arguments"):
                                                        arg_val = fn["arguments"]
                                                        if isinstance(arg_val, dict):
                                                            entry["arguments"] = json.dumps(arg_val)
                                                        else:
                                                            entry["arguments"] += str(arg_val)
                                        except (json.JSONDecodeError, KeyError, IndexError):
                                            continue
                            finally:
                                await response.aclose()
                            break
                    except httpx.ConnectError as exc:
                        raise AIProviderConnectionError(
                            f"Failed to connect to OpenAI endpoint at {self.base_url}: {exc}"
                        ) from exc
                    except httpx.TimeoutException as exc:
                        raise AIProviderTimeoutError(
                            f"OpenAI tool stream timed out: {exc}"
                        ) from exc
                    except httpx.HTTPError as exc:
                        raise AIProviderError(
                            f"OpenAI HTTP error during tool streaming: {exc}"
                        ) from exc
        except (
            ToolCallingUnsupportedError,
            AIProviderConnectionError,
            AIProviderTimeoutError,
            AIProviderRateLimitError,
            AIProviderCreditsExhaustedError,
            AIProviderError,
        ):
            raise
        except Exception as exc:
            raise AIProviderError(f"Unexpected error in OpenAI tool stream: {exc}") from exc

        if self.last_usage:
            yield ProviderStreamEvent(
                type="usage",
                prompt_tokens=self.last_usage.get("prompt_tokens"),
                completion_tokens=self.last_usage.get("completion_tokens"),
            )

        for idx in sorted(pending_calls.keys()):
            entry = pending_calls[idx]
            fn_name = entry["name"].strip()
            if not fn_name:
                continue
            raw_args = entry["arguments"].strip()
            try:
                parsed_args = json.loads(raw_args) if raw_args else {}
                if not isinstance(parsed_args, dict):
                    parsed_args = {}
            except json.JSONDecodeError:
                parsed_args = {}
            call_id = entry["id"] or f"call_{uuid.uuid4().hex[:12]}"
            yield ProviderStreamEvent(
                type="tool_call",
                tool_call_id=call_id,
                tool_name=fn_name,
                arguments=parsed_args,
            )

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
                if (
                    isinstance(getattr(response, "status_code", None), int)
                    and response.status_code >= 400
                ):
                    self._raise_for_http_error_payload(
                        response.status_code,
                        getattr(response, "text", "") or "",
                        getattr(response, "headers", None),
                    )
                response.raise_for_status()
                self._capture_rate_limits(getattr(response, "headers", None))
                try:
                    data = response.json()
                    self._capture_usage(data)
                    return str(data["choices"][0]["message"]["content"])
                except (json.JSONDecodeError, KeyError, IndexError, TypeError, ValueError) as exc:
                    raise AIProviderError(
                        f"Malformed response from OpenAI-compatible endpoint: {exc}"
                    ) from exc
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
        self.last_usage = None
        payload = self._build_payload(
            prompt, system_prompt=system_prompt, options=options, stream=True
        )
        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                for attempt in range(2):
                    try:
                        async with client.stream(
                            "POST",
                            f"{self.base_url}/chat/completions",
                            headers=self.headers,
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
                                    if isinstance(err_data, dict):
                                        err_obj = err_data.get("error")
                                        if isinstance(err_obj, dict):
                                            detail = str(err_obj.get("message", ""))
                                        elif err_obj:
                                            detail = str(err_obj)
                                except Exception:
                                    detail = body_bytes.decode(
                                        "utf-8", errors="replace"
                                    ).strip()
                                if (
                                    attempt == 0
                                    and response.status_code == 400
                                    and "stream_options" in payload
                                    and "stream_options" in detail.lower()
                                ):
                                    self._disable_stream_options = True
                                    payload.pop("stream_options", None)
                                    continue
                                if detail or response.status_code in (402, 429):
                                    self._raise_for_http_error_payload(
                                        response.status_code,
                                        body_bytes.decode("utf-8", errors="replace"),
                                        getattr(response, "headers", None),
                                    )
                            response.raise_for_status()
                            self._capture_rate_limits(getattr(response, "headers", None))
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
                                            self._capture_usage(data)
                                            choices = data.get("choices") or []
                                            if choices:
                                                delta = choices[0].get("delta", {})
                                                content = delta.get("content", "")
                                                if content:
                                                    yield content
                                        except (json.JSONDecodeError, KeyError, IndexError):
                                            continue
                            finally:
                                await response.aclose()
                            break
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
        except (
            AIProviderConnectionError,
            AIProviderTimeoutError,
            AIProviderRateLimitError,
            AIProviderCreditsExhaustedError,
            AIProviderError,
        ):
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
                response = await client.get(
                    f"{self.base_url}/models", headers=self.headers
                )
                if response.status_code in (401, 403):
                    return {
                        "connected": False,
                        "model_available": False,
                        "status": "error",
                        "error_type": "invalid_configuration",
                        "message": f"Authentication failed (HTTP {response.status_code}). Check your API key.",
                    }
                if response.status_code >= 400:
                    return {
                        "connected": False,
                        "model_available": False,
                        "status": "error",
                        "error_type": "network_failure",
                        "message": f"Endpoint returned HTTP {response.status_code}.",
                    }
                try:
                    data = response.json()
                except Exception:
                    return {
                        "connected": True,
                        "model_available": False,
                        "status": "error",
                        "error_type": "malformed_response",
                        "message": "Malformed JSON response from /models endpoint.",
                    }
                if not isinstance(data, dict) or (
                    "data" in data and not isinstance(data["data"], list)
                ):
                    return {
                        "connected": True,
                        "model_available": False,
                        "status": "error",
                        "error_type": "malformed_response",
                        "message": "Malformed response structure from /models endpoint.",
                    }
                target = self.model.strip()
                if isinstance(data.get("data"), list) and data["data"]:
                    model_ids = [
                        str(m.get("id", ""))
                        for m in data["data"]
                        if isinstance(m, dict)
                    ]
                    if model_ids and target not in model_ids:
                        return {
                            "connected": True,
                            "model_available": False,
                            "status": "error",
                            "error_type": "model_unavailable",
                            "message": f"Connected to endpoint, but model '{target}' was not found.",
                        }
                return {
                    "connected": True,
                    "model_available": True,
                    "status": "ok",
                    "error_type": None,
                    "message": f"Connected to OpenAI-compatible endpoint ({target} ready).",
                }
        except httpx.TimeoutException:
            return {
                "connected": False,
                "model_available": False,
                "status": "error",
                "error_type": "timeout",
                "message": f"Timed out connecting to endpoint at {self.base_url}.",
            }
        except httpx.HTTPError as exc:
            return {
                "connected": False,
                "model_available": False,
                "status": "error",
                "error_type": "network_failure",
                "message": f"Failed to connect to endpoint at {self.base_url}: {exc}",
            }
        except Exception as exc:
            return {
                "connected": False,
                "model_available": False,
                "status": "error",
                "error_type": "network_failure",
                "message": f"Connection check failed: {exc}",
            }

    async def list_models(self) -> List[Dict[str, Any]]:
        """Lists available models from an OpenAI-compatible /models endpoint."""
        if not self.base_url.startswith(("http://", "https://")):
            return []
        try:
            async with httpx.AsyncClient(timeout=8.0) as client:
                response = await client.get(
                    f"{self.base_url}/models", headers=self.headers
                )
                if response.status_code >= 400:
                    return []
                data = response.json()
                raw_list = data.get("data") if isinstance(data, dict) else None
                if not isinstance(raw_list, list):
                    return []
                models: List[Dict[str, Any]] = []
                is_official_openai = "api.openai.com" in self.base_url
                for item in raw_list:
                    if not isinstance(item, dict):
                        continue
                    mid = str(item.get("id", "")).strip()
                    if not mid:
                        continue
                    if is_official_openai:
                        lower = mid.lower()
                        if not any(
                            lower.startswith(p)
                            for p in ("gpt-", "o1", "o3", "o4", "chatgpt-")
                        ):
                            continue
                        if any(
                            skip in lower
                            for skip in (
                                "embedding",
                                "whisper",
                                "tts",
                                "dall-e",
                                "moderation",
                                "realtime",
                                "audio",
                                "transcribe",
                                "image",
                            )
                        ):
                            continue
                    meta = infer_model_metadata("openai", mid)
                    ctx = item.get("context_length") or meta["context_window"]
                    models.append(
                        {
                            "id": mid,
                            "label": str(item.get("name") or mid),
                            "context_window": int(ctx),
                            "input_price_per_1m": meta["input_price_per_1m"],
                            "output_price_per_1m": meta["output_price_per_1m"],
                        }
                    )
                models.sort(key=lambda m: m["id"])
                return models
        except Exception:
            return []

    async def fetch_openrouter_key_info(self) -> Optional[Dict[str, Any]]:
        """Fetches real-time key credit limits and usage from OpenRouter /api/v1/key."""
        if "openrouter.ai" not in self.base_url or not self.api_key:
            return None
        try:
            async with httpx.AsyncClient(timeout=5.0) as client:
                response = await client.get(
                    f"{self.base_url}/key",
                    headers={"Authorization": f"Bearer {self.api_key}"},
                )
                if response.status_code >= 400:
                    return None
                payload = response.json()
                data = payload.get("data") if isinstance(payload, dict) else None
                if not isinstance(data, dict):
                    return None
                return {
                    "limit": data.get("limit"),
                    "limit_remaining": data.get("limit_remaining"),
                    "limit_reset": data.get("limit_reset"),
                    "usage": data.get("usage"),
                    "usage_daily": data.get("usage_daily"),
                    "usage_weekly": data.get("usage_weekly"),
                    "usage_monthly": data.get("usage_monthly"),
                    "is_free_tier": data.get("is_free_tier"),
                }
        except Exception:
            return None

    async def validate_connection(self) -> bool:
        try:
            async with httpx.AsyncClient(timeout=5.0) as client:
                response = await client.get(
                    f"{self.base_url}/models", headers=self.headers
                )
                return response.status_code == 200
        except Exception:
            return False

