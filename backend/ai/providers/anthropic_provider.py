import json
import time
import uuid
from typing import Any, AsyncGenerator, Dict, List, Optional, Tuple
import httpx

from .base import BaseAIProvider, ProviderStreamEvent
from .catalog import infer_model_metadata, parse_duration_seconds
from .exceptions import (
    AIProviderConnectionError,
    AIProviderCreditsExhaustedError,
    AIProviderError,
    AIProviderRateLimitError,
    AIProviderTimeoutError,
)
from .options import AIRequestOptions

DEFAULT_ANTHROPIC_TIMEOUT = httpx.Timeout(connect=10.0, read=120.0, write=10.0, pool=10.0)
ANTHROPIC_VERSION = "2023-06-01"


class AnthropicProvider(BaseAIProvider):
    """Native Anthropic Claude Messages API provider using httpx."""

    def __init__(
        self,
        base_url: str,
        api_key: str,
        model: str,
        timeout: Optional[httpx.Timeout] = None,
    ):
        cleaned_base = (base_url or "https://api.anthropic.com").strip().rstrip("/")
        if cleaned_base.endswith("/v1"):
            cleaned_base = cleaned_base[:-3]
        self.base_url = cleaned_base or "https://api.anthropic.com"
        self.api_key = api_key or ""
        self.model = model
        self.timeout = timeout or DEFAULT_ANTHROPIC_TIMEOUT
        self.headers = {
            "x-api-key": self.api_key,
            "anthropic-version": ANTHROPIC_VERSION,
            "content-type": "application/json",
        }
        self.last_usage: Optional[Dict[str, int]] = None
        self.last_rate_limits: Optional[Dict[str, Any]] = None

    def infer_context_window(self) -> int:
        return int(infer_model_metadata("anthropic", self.model)["context_window"] or 200000)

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
        rpm_limit = self._parse_int_header(headers, "anthropic-ratelimit-requests-limit")
        rpm_remaining = self._parse_int_header(headers, "anthropic-ratelimit-requests-remaining")
        itpm_limit = self._parse_int_header(headers, "anthropic-ratelimit-input-tokens-limit")
        itpm_remaining = self._parse_int_header(headers, "anthropic-ratelimit-input-tokens-remaining")
        otpm_limit = self._parse_int_header(headers, "anthropic-ratelimit-output-tokens-limit")
        otpm_remaining = self._parse_int_header(headers, "anthropic-ratelimit-output-tokens-remaining")

        tpm_limit = itpm_limit
        if otpm_limit is not None:
            tpm_limit = (itpm_limit or 0) + otpm_limit
        tpm_remaining = itpm_remaining
        if otpm_remaining is not None and itpm_remaining is not None:
            tpm_remaining = min(itpm_remaining, otpm_remaining)

        raw_req_r = headers.get("anthropic-ratelimit-requests-reset")
        raw_in_r = headers.get("anthropic-ratelimit-input-tokens-reset")
        raw_out_r = headers.get("anthropic-ratelimit-output-tokens-reset")
        raw_retry = headers.get("retry-after")
        reset_req_s = parse_duration_seconds(raw_req_r) if isinstance(raw_req_r, (str, int, float)) else None
        reset_in_s = parse_duration_seconds(raw_in_r) if isinstance(raw_in_r, (str, int, float)) else None
        reset_out_s = parse_duration_seconds(raw_out_r) if isinstance(raw_out_r, (str, int, float)) else None
        retry_after_s = parse_duration_seconds(raw_retry) if isinstance(raw_retry, (str, int, float)) else None

        delays = [d for d in (retry_after_s, reset_req_s, reset_in_s, reset_out_s) if d is not None]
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
            "retry_after_seconds": retry_after_s or reset_in_s or reset_req_s,
        }
        self.last_rate_limits = info
        return info

    def _raise_for_http_error_payload(
        self, status_code: int, body_text: str, headers: Any
    ) -> None:
        detail = ""
        err_type = ""
        try:
            err_data = json.loads(body_text)
            if isinstance(err_data, dict):
                err_obj = err_data.get("error")
                if isinstance(err_obj, dict):
                    detail = str(err_obj.get("message", ""))
                    err_type = str(err_obj.get("type", ""))
                elif err_obj:
                    detail = str(err_obj)
        except Exception:
            detail = body_text.strip()

        lower_all = f"{err_type} {detail}".lower()
        if any(
            marker in lower_all
            for marker in (
                "credit balance is too low",
                "insufficient credits",
                "billing",
            )
        ) and status_code in (400, 402, 403):
            raise AIProviderCreditsExhaustedError(
                detail or f"Anthropic credit balance exhausted (HTTP {status_code})."
            )

        if status_code in (429, 529):
            rl = self._capture_rate_limits(headers) or {}
            retry_s = rl.get("retry_after_seconds") or 60.0
            reset_at = rl.get("reset_at") or (time.time() + float(retry_s))
            scope = "tpm" if "token" in lower_all else "rpm"
            raise AIProviderRateLimitError(
                detail or f"Anthropic rate limit or overload (HTTP {status_code}).",
                retry_after_seconds=float(retry_s),
                scope=scope,
                reset_at=float(reset_at),
                rate_limit_info=rl,
            )

        raise AIProviderError(
            f"Anthropic error (HTTP {status_code}): {detail or 'Unknown error'}"
        )

    @staticmethod
    def _translate_tools(tools: Optional[List[Dict[str, Any]]]) -> Optional[List[Dict[str, Any]]]:
        if not tools:
            return None
        out: List[Dict[str, Any]] = []
        for t in tools:
            if not isinstance(t, dict):
                continue
            fn = t.get("function") if t.get("type") == "function" else t
            if not isinstance(fn, dict):
                continue
            name = str(fn.get("name", "")).strip()
            if not name:
                continue
            out.append(
                {
                    "name": name,
                    "description": str(fn.get("description") or ""),
                    "input_schema": fn.get("parameters") or {"type": "object", "properties": {}},
                }
            )
        return out or None

    @staticmethod
    def _translate_messages(
        messages: List[Dict[str, Any]],
        extra_system: Optional[str] = None,
    ) -> Tuple[Optional[List[Dict[str, Any]]], List[Dict[str, Any]]]:
        system_chunks: List[str] = []
        if extra_system and extra_system.strip():
            system_chunks.append(extra_system.strip())

        converted: List[Dict[str, Any]] = []
        pending_tool_results: List[Dict[str, Any]] = []

        def _flush_tool_results() -> None:
            nonlocal pending_tool_results
            if not pending_tool_results:
                return
            blocks = list(pending_tool_results)
            pending_tool_results = []
            if converted and converted[-1]["role"] == "user":
                existing = converted[-1]["content"]
                if isinstance(existing, str):
                    converted[-1]["content"] = [{"type": "text", "text": existing}, *blocks]
                elif isinstance(existing, list):
                    converted[-1]["content"].extend(blocks)
            else:
                converted.append({"role": "user", "content": blocks})

        for msg in messages:
            role = str(msg.get("role") or "user")
            content = msg.get("content")
            if role == "system":
                if isinstance(content, str) and content.strip():
                    system_chunks.append(content.strip())
                continue

            if role == "tool":
                tool_use_id = str(msg.get("tool_call_id") or f"call_{uuid.uuid4().hex[:8]}")
                text_val = content if isinstance(content, str) else json.dumps(content or "")
                pending_tool_results.append(
                    {
                        "type": "tool_result",
                        "tool_use_id": tool_use_id,
                        "content": text_val,
                    }
                )
                continue

            _flush_tool_results()

            if role == "assistant":
                blocks: List[Dict[str, Any]] = []
                if isinstance(content, str) and content:
                    blocks.append({"type": "text", "text": content})
                tool_calls = msg.get("tool_calls")
                if isinstance(tool_calls, list):
                    for tc in tool_calls:
                        if not isinstance(tc, dict):
                            continue
                        fn = tc.get("function") or {}
                        fn_name = str(fn.get("name") or tc.get("name") or "").strip()
                        if not fn_name:
                            continue
                        raw_args = fn.get("arguments", tc.get("arguments", {}))
                        if isinstance(raw_args, str):
                            try:
                                parsed_args = json.loads(raw_args) if raw_args.strip() else {}
                            except json.JSONDecodeError:
                                parsed_args = {}
                        elif isinstance(raw_args, dict):
                            parsed_args = raw_args
                        else:
                            parsed_args = {}
                        blocks.append(
                            {
                                "type": "tool_use",
                                "id": str(tc.get("id") or f"call_{uuid.uuid4().hex[:10]}"),
                                "name": fn_name,
                                "input": parsed_args,
                            }
                        )
                if not blocks:
                    blocks.append({"type": "text", "text": ""})
                if converted and converted[-1]["role"] == "assistant":
                    prev_content = converted[-1]["content"]
                    if isinstance(prev_content, list):
                        prev_content.extend(blocks)
                    else:
                        converted[-1]["content"] = [{"type": "text", "text": str(prev_content)}, *blocks]
                else:
                    converted.append({"role": "assistant", "content": blocks})
                continue

            # Regular user message
            text_str = content if isinstance(content, str) else json.dumps(content or "")
            if converted and converted[-1]["role"] == "user":
                prev_content = converted[-1]["content"]
                if isinstance(prev_content, str):
                    converted[-1]["content"] = f"{prev_content}\n\n{text_str}".strip()
                elif isinstance(prev_content, list):
                    prev_content.append({"type": "text", "text": text_str})
            else:
                converted.append({"role": "user", "content": text_str})

        _flush_tool_results()

        if not converted:
            converted.append({"role": "user", "content": ""})

        system_blocks: Optional[List[Dict[str, Any]]] = None
        if system_chunks:
            merged_sys = "\n\n".join(system_chunks)
            block: Dict[str, Any] = {"type": "text", "text": merged_sys}
            if len(merged_sys) >= 1024:
                block["cache_control"] = {"type": "ephemeral"}
            system_blocks = [block]

        return system_blocks, converted

    def _build_payload(
        self,
        messages: List[Dict[str, Any]],
        options: Optional[AIRequestOptions] = None,
        stream: bool = False,
        extra_system: Optional[str] = None,
    ) -> Dict[str, Any]:
        sys_extra = extra_system
        if options and options.json_schema is not None:
            schema_note = (
                "Respond ONLY with valid JSON matching this JSON schema:\n"
                + json.dumps(options.json_schema)
            )
            sys_extra = f"{sys_extra}\n\n{schema_note}".strip() if sys_extra else schema_note

        system_blocks, anthropic_msgs = self._translate_messages(messages, extra_system=sys_extra)
        payload: Dict[str, Any] = {
            "model": self.model,
            "messages": anthropic_msgs,
            "max_tokens": (options.max_tokens if options and options.max_tokens else 4096),
            "stream": stream,
        }
        if system_blocks:
            payload["system"] = system_blocks
        if options:
            if options.temperature is not None:
                payload["temperature"] = options.temperature
            if options.top_p is not None:
                payload["top_p"] = options.top_p
            if options.stop_sequences:
                payload["stop_sequences"] = options.stop_sequences
            translated_tools = self._translate_tools(options.tools)
            if translated_tools:
                payload["tools"] = translated_tools
        return payload

    @staticmethod
    def _extract_text_from_response(data: Dict[str, Any]) -> str:
        content = data.get("content")
        if isinstance(content, list):
            parts = [
                str(b.get("text", ""))
                for b in content
                if isinstance(b, dict) and b.get("type") == "text"
            ]
            return "".join(parts)
        return str(data.get("text", ""))

    def _capture_usage_dict(self, usage_obj: Any) -> Optional[Dict[str, int]]:
        if not isinstance(usage_obj, dict):
            return None
        in_tok = usage_obj.get("input_tokens")
        out_tok = usage_obj.get("output_tokens")
        if in_tok is not None or out_tok is not None:
            usage = {
                "prompt_tokens": int(in_tok or 0),
                "completion_tokens": int(out_tok or 0),
            }
            self.last_usage = usage
            return usage
        return None

    async def chat(
        self,
        messages: List[Dict[str, Any]],
        options: Optional[AIRequestOptions] = None,
    ) -> str:
        self.last_usage = None
        payload = self._build_payload(messages, options=options, stream=False)
        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                response = await client.post(
                    f"{self.base_url}/v1/messages",
                    headers=self.headers,
                    json=payload,
                )
                if response.status_code >= 400:
                    self._raise_for_http_error_payload(
                        response.status_code, response.text, response.headers
                    )
                self._capture_rate_limits(response.headers)
                data = response.json()
                self._capture_usage_dict(data.get("usage"))
                return self._extract_text_from_response(data)
        except httpx.ConnectError as exc:
            raise AIProviderConnectionError(
                f"Failed to connect to Anthropic at {self.base_url}: {exc}"
            ) from exc
        except httpx.TimeoutException as exc:
            raise AIProviderTimeoutError(f"Anthropic request timed out: {exc}") from exc
        except (
            AIProviderConnectionError,
            AIProviderTimeoutError,
            AIProviderRateLimitError,
            AIProviderCreditsExhaustedError,
            AIProviderError,
        ):
            raise
        except httpx.HTTPError as exc:
            raise AIProviderError(f"Anthropic HTTP error: {exc}") from exc

    async def chat_stream(
        self,
        messages: List[Dict[str, Any]],
        options: Optional[AIRequestOptions] = None,
    ) -> AsyncGenerator[str, None]:
        async for ev in self.chat_with_tools_stream(messages, [], options=options):
            if ev.type == "text" and ev.text:
                yield ev.text

    async def chat_with_tools_stream(
        self,
        messages: List[Dict[str, Any]],
        tools: List[Dict[str, Any]],
        options: Optional[AIRequestOptions] = None,
    ) -> AsyncGenerator[ProviderStreamEvent, None]:
        merged_opts = AIRequestOptions(
            temperature=options.temperature if options else 0.7,
            top_p=options.top_p if options else None,
            max_tokens=options.max_tokens if options else 4096,
            stop_sequences=list(options.stop_sequences) if options else [],
            tools=tools or (options.tools if options else None),
            json_schema=options.json_schema if options else None,
        )
        self.last_usage = None
        payload = self._build_payload(messages, options=merged_opts, stream=True)
        active_blocks: Dict[int, Dict[str, Any]] = {}
        input_tokens = 0
        output_tokens = 0

        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                async with client.stream(
                    "POST",
                    f"{self.base_url}/v1/messages",
                    headers=self.headers,
                    json=payload,
                    timeout=self.timeout,
                ) as response:
                    if (
                        isinstance(getattr(response, "status_code", None), int)
                        and response.status_code >= 400
                    ):
                        body_bytes = await response.aread()
                        self._raise_for_http_error_payload(
                            response.status_code,
                            body_bytes.decode("utf-8", errors="replace"),
                            getattr(response, "headers", None),
                        )
                    self._capture_rate_limits(getattr(response, "headers", None))
                    try:
                        async for line in response.aiter_lines():
                            if not line or not line.startswith("data: "):
                                continue
                            json_str = line[6:].strip()
                            if not json_str or json_str == "[DONE]":
                                continue
                            try:
                                evt = json.loads(json_str)
                            except json.JSONDecodeError:
                                continue
                            if not isinstance(evt, dict):
                                continue
                            etype = evt.get("type")
                            if etype == "error":
                                err_obj = evt.get("error") or {}
                                raise AIProviderError(
                                    f"Anthropic stream error: {err_obj.get('message', evt)}"
                                )
                            elif etype == "message_start":
                                msg_obj = evt.get("message") or {}
                                u = msg_obj.get("usage") or {}
                                if u.get("input_tokens") is not None:
                                    input_tokens = int(u["input_tokens"])
                            elif etype == "content_block_start":
                                idx = int(evt.get("index", 0))
                                cb = evt.get("content_block") or {}
                                if cb.get("type") == "tool_use":
                                    active_blocks[idx] = {
                                        "type": "tool_use",
                                        "id": str(cb.get("id") or f"call_{uuid.uuid4().hex[:10]}"),
                                        "name": str(cb.get("name") or ""),
                                        "input_json": "",
                                    }
                                else:
                                    active_blocks[idx] = {"type": "text"}
                            elif etype == "content_block_delta":
                                idx = int(evt.get("index", 0))
                                delta = evt.get("delta") or {}
                                dtype = delta.get("type")
                                if dtype == "text_delta":
                                    txt = delta.get("text", "")
                                    if txt:
                                        yield ProviderStreamEvent(type="text", text=str(txt))
                                elif dtype == "input_json_delta":
                                    blk = active_blocks.get(idx)
                                    if blk and blk.get("type") == "tool_use":
                                        blk["input_json"] += str(delta.get("partial_json", ""))
                            elif etype == "content_block_stop":
                                idx = int(evt.get("index", 0))
                                blk = active_blocks.pop(idx, None)
                                if blk and blk.get("type") == "tool_use" and blk.get("name"):
                                    raw_json = str(blk.get("input_json") or "").strip()
                                    try:
                                        parsed = json.loads(raw_json) if raw_json else {}
                                        if not isinstance(parsed, dict):
                                            parsed = {}
                                    except json.JSONDecodeError:
                                        parsed = {}
                                    yield ProviderStreamEvent(
                                        type="tool_call",
                                        tool_call_id=blk["id"],
                                        tool_name=blk["name"],
                                        arguments=parsed,
                                    )
                            elif etype == "message_delta":
                                u = evt.get("usage") or {}
                                if u.get("output_tokens") is not None:
                                    output_tokens = int(u["output_tokens"])
                            elif etype == "message_stop":
                                break
                    finally:
                        await response.aclose()
        except httpx.ConnectError as exc:
            raise AIProviderConnectionError(
                f"Failed to connect to Anthropic at {self.base_url}: {exc}"
            ) from exc
        except httpx.TimeoutException as exc:
            raise AIProviderTimeoutError(f"Anthropic stream timed out: {exc}") from exc
        except (
            AIProviderConnectionError,
            AIProviderTimeoutError,
            AIProviderRateLimitError,
            AIProviderCreditsExhaustedError,
            AIProviderError,
        ):
            raise
        except httpx.HTTPError as exc:
            raise AIProviderError(f"Anthropic HTTP error during streaming: {exc}") from exc

        if input_tokens > 0 or output_tokens > 0:
            self.last_usage = {
                "prompt_tokens": input_tokens,
                "completion_tokens": output_tokens,
            }
            yield ProviderStreamEvent(
                type="usage",
                prompt_tokens=input_tokens,
                completion_tokens=output_tokens,
            )

    async def generate(
        self,
        prompt: str,
        system_prompt: Optional[str] = None,
        options: Optional[AIRequestOptions] = None,
    ) -> str:
        msgs: List[Dict[str, Any]] = []
        if system_prompt:
            msgs.append({"role": "system", "content": system_prompt})
        msgs.append({"role": "user", "content": prompt})
        return await self.chat(msgs, options=options)

    async def generate_stream(
        self,
        prompt: str,
        system_prompt: Optional[str] = None,
        options: Optional[AIRequestOptions] = None,
    ) -> AsyncGenerator[str, None]:
        msgs: List[Dict[str, Any]] = []
        if system_prompt:
            msgs.append({"role": "system", "content": system_prompt})
        msgs.append({"role": "user", "content": prompt})
        async for chunk in self.chat_stream(msgs, options=options):
            yield chunk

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

    async def list_models(self) -> List[Dict[str, Any]]:
        """Lists Anthropic models via GET /v1/models."""
        if not self.api_key:
            return []
        try:
            async with httpx.AsyncClient(timeout=8.0) as client:
                response = await client.get(
                    f"{self.base_url}/v1/models", headers=self.headers
                )
                if response.status_code >= 400:
                    return []
                data = response.json()
                raw = data.get("data") if isinstance(data, dict) else None
                if not isinstance(raw, list):
                    return []
                out: List[Dict[str, Any]] = []
                for item in raw:
                    if not isinstance(item, dict):
                        continue
                    mid = str(item.get("id", "")).strip()
                    if not mid:
                        continue
                    meta = infer_model_metadata("anthropic", mid)
                    out.append(
                        {
                            "id": mid,
                            "label": str(item.get("display_name") or mid),
                            "context_window": meta["context_window"],
                            "input_price_per_1m": meta["input_price_per_1m"],
                            "output_price_per_1m": meta["output_price_per_1m"],
                        }
                    )
                return out
        except Exception:
            return []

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
        if not self.api_key:
            return {
                "connected": False,
                "model_available": False,
                "status": "error",
                "error_type": "invalid_configuration",
                "message": "Anthropic API key is required.",
            }
        try:
            async with httpx.AsyncClient(timeout=6.0) as client:
                response = await client.get(
                    f"{self.base_url}/v1/models", headers=self.headers
                )
                if response.status_code in (401, 403):
                    return {
                        "connected": False,
                        "model_available": False,
                        "status": "error",
                        "error_type": "invalid_configuration",
                        "message": f"Authentication failed (HTTP {response.status_code}). Check your Anthropic API key.",
                    }
                if response.status_code >= 400:
                    return {
                        "connected": False,
                        "model_available": False,
                        "status": "error",
                        "error_type": "network_failure",
                        "message": f"Anthropic returned HTTP {response.status_code}.",
                    }
                data = response.json()
                ids = [
                    str(m.get("id", ""))
                    for m in (data.get("data") or [])
                    if isinstance(m, dict)
                ]
                target = self.model.strip()
                if ids and target not in ids and not target.endswith("-latest"):
                    return {
                        "connected": True,
                        "model_available": False,
                        "status": "error",
                        "error_type": "model_unavailable",
                        "message": f"Connected to Anthropic, but model '{target}' was not found.",
                    }
                return {
                    "connected": True,
                    "model_available": True,
                    "status": "ok",
                    "error_type": None,
                    "message": f"Connected to Anthropic ({target} ready).",
                }
        except httpx.TimeoutException:
            return {
                "connected": False,
                "model_available": False,
                "status": "error",
                "error_type": "timeout",
                "message": "Timed out connecting to Anthropic API.",
            }
        except httpx.HTTPError as exc:
            return {
                "connected": False,
                "model_available": False,
                "status": "error",
                "error_type": "network_failure",
                "message": f"Failed to connect to Anthropic: {exc}",
            }

    async def validate_connection(self) -> bool:
        res = await self.check_health()
        return bool(res.get("connected") and res.get("model_available"))
