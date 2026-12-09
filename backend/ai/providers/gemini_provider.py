from datetime import datetime, timedelta, timezone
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

DEFAULT_GEMINI_TIMEOUT = httpx.Timeout(connect=10.0, read=120.0, write=10.0, pool=10.0)


def _next_midnight_pacific_timestamp() -> float:
    """Computes the next midnight US Pacific (UTC-8 standard / UTC-7 approx) for daily RPD resets."""
    pacific_offset = timezone(timedelta(hours=-8))
    now_pt = datetime.now(pacific_offset)
    next_midnight = (now_pt + timedelta(days=1)).replace(
        hour=0, minute=0, second=5, microsecond=0
    )
    return next_midnight.timestamp()


def _sanitize_gemini_schema(schema: Any, *, is_properties_map: bool = False) -> Any:
    """Recursively strips JSON Schema fields rejected by Gemini functionDeclarations/responseSchema."""
    if isinstance(schema, dict):
        cleaned: Dict[str, Any] = {}
        for k, v in schema.items():
            if not is_properties_map and k in (
                "$schema",
                "$defs",
                "additionalProperties",
                "default",
                "title",
            ):
                continue
            cleaned[k] = _sanitize_gemini_schema(
                v, is_properties_map=(not is_properties_map and k == "properties")
            )
        return cleaned
    if isinstance(schema, list):
        return [_sanitize_gemini_schema(item, is_properties_map=False) for item in schema]
    return schema


class GeminiProvider(BaseAIProvider):
    """Native Google Gemini Developer API provider using httpx and x-goog-api-key header."""

    def __init__(
        self,
        base_url: str,
        api_key: str,
        model: str,
        timeout: Optional[httpx.Timeout] = None,
    ):
        cleaned_base = (
            (base_url or "https://generativelanguage.googleapis.com")
            .strip()
            .rstrip("/")
        )
        if cleaned_base.endswith("/v1beta"):
            cleaned_base = cleaned_base[:-7]
        self.base_url = cleaned_base or "https://generativelanguage.googleapis.com"
        self.api_key = api_key or ""
        clean_model = (model or "").strip()
        if clean_model.startswith("models/"):
            clean_model = clean_model[7:]
        self.model = clean_model
        self.timeout = timeout or DEFAULT_GEMINI_TIMEOUT
        self.headers = {
            "x-goog-api-key": self.api_key,
            "Content-Type": "application/json",
        }
        self.last_usage: Optional[Dict[str, int]] = None
        self.last_rate_limits: Optional[Dict[str, Any]] = None

    def infer_context_window(self) -> int:
        return int(infer_model_metadata("gemini", self.model)["context_window"] or 1048576)

    def _raise_for_http_error_payload(self, status_code: int, body_text: str) -> None:
        detail = ""
        status_str = ""
        details_list: List[Dict[str, Any]] = []
        try:
            parsed = json.loads(body_text)
            if isinstance(parsed, dict):
                err = parsed.get("error")
                if isinstance(err, dict):
                    detail = str(err.get("message", ""))
                    status_str = str(err.get("status", ""))
                    if isinstance(err.get("details"), list):
                        details_list = [d for d in err["details"] if isinstance(d, dict)]
        except Exception:
            detail = body_text.strip()

        lower_detail = f"{status_str} {detail}".lower()
        if status_code == 403 and any(
            m in lower_detail for m in ("billing", "quota", "disabled")
        ):
            raise AIProviderCreditsExhaustedError(
                detail or "Gemini billing/quota is disabled or exhausted (HTTP 403)."
            )

        if status_code == 429 or status_str == "RESOURCE_EXHAUSTED":
            retry_s: Optional[float] = None
            scope = "rpm"
            reset_at: Optional[float] = None
            for d in details_list:
                dtype = str(d.get("@type", ""))
                if dtype.endswith("RetryInfo"):
                    parsed_delay = parse_duration_seconds(d.get("retryDelay"))
                    if parsed_delay is not None:
                        retry_s = parsed_delay
                elif dtype.endswith("QuotaFailure"):
                    violations = d.get("violations") or []
                    if isinstance(violations, list):
                        for v in violations:
                            if not isinstance(v, dict):
                                continue
                            qid = f"{v.get('quotaId', '')} {v.get('quotaMetric', '')}".lower()
                            if "perday" in qid or "daily" in qid or "rpd" in qid:
                                scope = "rpd"
                                reset_at = _next_midnight_pacific_timestamp()
                            elif "token" in qid or "tpm" in qid:
                                scope = "tpm"

            if reset_at is None:
                delay = retry_s if retry_s is not None else 60.0
                reset_at = time.time() + delay
                retry_s = delay
            elif retry_s is None:
                retry_s = max(1.0, reset_at - time.time())

            raise AIProviderRateLimitError(
                detail or "Gemini quota exhausted (HTTP 429 RESOURCE_EXHAUSTED).",
                retry_after_seconds=float(retry_s),
                scope=scope,
                reset_at=float(reset_at),
            )

        raise AIProviderError(
            f"Gemini error (HTTP {status_code}): {detail or 'Unknown error'}"
        )

    @staticmethod
    def _translate_tools(tools: Optional[List[Dict[str, Any]]]) -> Optional[List[Dict[str, Any]]]:
        if not tools:
            return None
        declarations: List[Dict[str, Any]] = []
        for t in tools:
            if not isinstance(t, dict):
                continue
            fn = t.get("function") if t.get("type") == "function" else t
            if not isinstance(fn, dict):
                continue
            name = str(fn.get("name", "")).strip()
            if not name:
                continue
            decl: Dict[str, Any] = {
                "name": name,
                "description": str(fn.get("description") or ""),
            }
            params = fn.get("parameters")
            if isinstance(params, dict) and params.get("properties"):
                decl["parameters"] = _sanitize_gemini_schema(params)
            declarations.append(decl)
        if not declarations:
            return None
        return [{"functionDeclarations": declarations}]

    @staticmethod
    def _translate_messages(
        messages: List[Dict[str, Any]],
        extra_system: Optional[str] = None,
    ) -> Tuple[Optional[Dict[str, Any]], List[Dict[str, Any]]]:
        system_chunks: List[str] = []
        if extra_system and extra_system.strip():
            system_chunks.append(extra_system.strip())

        contents: List[Dict[str, Any]] = []
        call_id_to_name: Dict[str, str] = {}

        for msg in messages:
            role = str(msg.get("role") or "user")
            content = msg.get("content")
            if role == "system":
                if isinstance(content, str) and content.strip():
                    system_chunks.append(content.strip())
                continue

            if role == "tool":
                fn_name = str(msg.get("name") or "").strip()
                if not fn_name and msg.get("tool_call_id"):
                    fn_name = call_id_to_name.get(str(msg["tool_call_id"]), "tool")
                fn_name = fn_name or "tool"
                raw_resp = content if isinstance(content, str) else json.dumps(content or "")
                try:
                    parsed_resp = json.loads(raw_resp)
                    if not isinstance(parsed_resp, dict):
                        parsed_resp = {"result": parsed_resp}
                except Exception:
                    parsed_resp = {"result": raw_resp}
                part = {
                    "functionResponse": {
                        "name": fn_name,
                        "response": parsed_resp,
                    }
                }
                if contents and contents[-1]["role"] == "user":
                    contents[-1]["parts"].append(part)
                else:
                    contents.append({"role": "user", "parts": [part]})
                continue

            if role == "assistant":
                parts: List[Dict[str, Any]] = []
                if isinstance(content, str) and content:
                    parts.append({"text": content})
                tool_calls = msg.get("tool_calls")
                if isinstance(tool_calls, list):
                    for tc in tool_calls:
                        if not isinstance(tc, dict):
                            continue
                        fn = tc.get("function") or {}
                        fn_name = str(fn.get("name") or tc.get("name") or "").strip()
                        if not fn_name:
                            continue
                        if tc.get("id"):
                            call_id_to_name[str(tc["id"])] = fn_name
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
                        parts.append(
                            {
                                "functionCall": {
                                    "name": fn_name,
                                    "args": parsed_args,
                                }
                            }
                        )
                if not parts:
                    parts.append({"text": ""})
                if contents and contents[-1]["role"] == "model":
                    contents[-1]["parts"].extend(parts)
                else:
                    contents.append({"role": "model", "parts": parts})
                continue

            text_str = content if isinstance(content, str) else json.dumps(content or "")
            if contents and contents[-1]["role"] == "user":
                contents[-1]["parts"].append({"text": text_str})
            else:
                contents.append({"role": "user", "parts": [{"text": text_str}]})

        if not contents:
            contents.append({"role": "user", "parts": [{"text": ""}]})

        system_instruction = (
            {"parts": [{"text": "\n\n".join(system_chunks)}]}
            if system_chunks
            else None
        )
        return system_instruction, contents

    def _build_payload(
        self,
        messages: List[Dict[str, Any]],
        options: Optional[AIRequestOptions] = None,
        extra_system: Optional[str] = None,
    ) -> Dict[str, Any]:
        sys_inst, contents = self._translate_messages(messages, extra_system=extra_system)
        payload: Dict[str, Any] = {"contents": contents}
        if sys_inst:
            payload["systemInstruction"] = sys_inst

        gen_cfg: Dict[str, Any] = {}
        if options:
            if options.temperature is not None:
                gen_cfg["temperature"] = options.temperature
            if options.top_p is not None:
                gen_cfg["topP"] = options.top_p
            if options.max_tokens is not None:
                gen_cfg["maxOutputTokens"] = options.max_tokens
            if options.stop_sequences:
                gen_cfg["stopSequences"] = options.stop_sequences
            if options.json_schema is not None:
                gen_cfg["responseMimeType"] = "application/json"
                gen_cfg["responseSchema"] = _sanitize_gemini_schema(options.json_schema)
            translated_tools = self._translate_tools(options.tools)
            if translated_tools:
                payload["tools"] = translated_tools
        if gen_cfg:
            payload["generationConfig"] = gen_cfg
        return payload

    def _capture_usage_metadata(self, data: Dict[str, Any]) -> Optional[Dict[str, int]]:
        um = data.get("usageMetadata")
        if isinstance(um, dict):
            in_tok = um.get("promptTokenCount")
            out_tok = um.get("candidatesTokenCount")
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
        payload = self._build_payload(messages, options=options)
        url = f"{self.base_url}/v1beta/models/{self.model}:generateContent"
        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                response = await client.post(url, headers=self.headers, json=payload)
                if response.status_code >= 400:
                    self._raise_for_http_error_payload(response.status_code, response.text)
                data = response.json()
                self._capture_usage_metadata(data)
                candidates = data.get("candidates") or []
                if not candidates:
                    return ""
                parts = (candidates[0].get("content") or {}).get("parts") or []
                return "".join(
                    str(p.get("text", ""))
                    for p in parts
                    if isinstance(p, dict) and "text" in p
                )
        except httpx.ConnectError as exc:
            raise AIProviderConnectionError(
                f"Failed to connect to Gemini API at {self.base_url}: {exc}"
            ) from exc
        except httpx.TimeoutException as exc:
            raise AIProviderTimeoutError(f"Gemini request timed out: {exc}") from exc
        except (
            AIProviderConnectionError,
            AIProviderTimeoutError,
            AIProviderRateLimitError,
            AIProviderCreditsExhaustedError,
            AIProviderError,
        ):
            raise
        except httpx.HTTPError as exc:
            raise AIProviderError(f"Gemini HTTP error: {exc}") from exc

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
            max_tokens=options.max_tokens if options else None,
            stop_sequences=list(options.stop_sequences) if options else [],
            tools=tools or (options.tools if options else None),
            json_schema=options.json_schema if options else None,
        )
        self.last_usage = None
        payload = self._build_payload(messages, options=merged_opts)
        url = f"{self.base_url}/v1beta/models/{self.model}:streamGenerateContent?alt=sse"
        latest_usage: Optional[Dict[str, int]] = None

        try:
            async with httpx.AsyncClient(timeout=self.timeout) as client:
                async with client.stream(
                    "POST", url, headers=self.headers, json=payload, timeout=self.timeout
                ) as response:
                    if (
                        isinstance(getattr(response, "status_code", None), int)
                        and response.status_code >= 400
                    ):
                        body_bytes = await response.aread()
                        self._raise_for_http_error_payload(
                            response.status_code,
                            body_bytes.decode("utf-8", errors="replace"),
                        )
                    try:
                        async for line in response.aiter_lines():
                            if not line or not line.startswith("data: "):
                                continue
                            json_str = line[6:].strip()
                            if not json_str or json_str == "[DONE]":
                                continue
                            try:
                                chunk = json.loads(json_str)
                            except json.JSONDecodeError:
                                continue
                            if not isinstance(chunk, dict):
                                continue
                            if chunk.get("error"):
                                self._raise_for_http_error_payload(
                                    int(chunk["error"].get("code") or 500),
                                    json.dumps(chunk),
                                )
                            u = self._capture_usage_metadata(chunk)
                            if u:
                                latest_usage = u
                            candidates = chunk.get("candidates") or []
                            if not candidates:
                                continue
                            parts = (candidates[0].get("content") or {}).get("parts") or []
                            for p in parts:
                                if not isinstance(p, dict):
                                    continue
                                if "text" in p and p["text"]:
                                    yield ProviderStreamEvent(
                                        type="text", text=str(p["text"])
                                    )
                                if "functionCall" in p and isinstance(p["functionCall"], dict):
                                    fc = p["functionCall"]
                                    fn_name = str(fc.get("name") or "").strip()
                                    if fn_name:
                                        args = fc.get("args")
                                        if not isinstance(args, dict):
                                            args = {}
                                        yield ProviderStreamEvent(
                                            type="tool_call",
                                            tool_call_id=f"call_{uuid.uuid4().hex[:12]}",
                                            tool_name=fn_name,
                                            arguments=args,
                                        )
                    finally:
                        await response.aclose()
        except httpx.ConnectError as exc:
            raise AIProviderConnectionError(
                f"Failed to connect to Gemini API at {self.base_url}: {exc}"
            ) from exc
        except httpx.TimeoutException as exc:
            raise AIProviderTimeoutError(f"Gemini stream timed out: {exc}") from exc
        except (
            AIProviderConnectionError,
            AIProviderTimeoutError,
            AIProviderRateLimitError,
            AIProviderCreditsExhaustedError,
            AIProviderError,
        ):
            raise
        except httpx.HTTPError as exc:
            raise AIProviderError(f"Gemini HTTP error during streaming: {exc}") from exc

        if latest_usage:
            yield ProviderStreamEvent(
                type="usage",
                prompt_tokens=latest_usage.get("prompt_tokens"),
                completion_tokens=latest_usage.get("completion_tokens"),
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
        """Lists Gemini models supporting generateContent via GET /v1beta/models."""
        if not self.api_key:
            return []
        try:
            async with httpx.AsyncClient(timeout=8.0) as client:
                response = await client.get(
                    f"{self.base_url}/v1beta/models",
                    headers={"x-goog-api-key": self.api_key},
                )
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
                    methods = item.get("supportedGenerationMethods") or []
                    if "generateContent" not in methods:
                        continue
                    raw_name = str(item.get("name") or "").strip()
                    mid = raw_name[7:] if raw_name.startswith("models/") else raw_name
                    if not mid or "embedding" in mid.lower() or "aqa" in mid.lower():
                        continue
                    meta = infer_model_metadata("gemini", mid)
                    ctx = item.get("inputTokenLimit") or meta["context_window"]
                    out.append(
                        {
                            "id": mid,
                            "label": str(item.get("displayName") or mid),
                            "context_window": int(ctx),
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
                "message": "Gemini API key is required.",
            }
        try:
            async with httpx.AsyncClient(timeout=6.0) as client:
                response = await client.get(
                    f"{self.base_url}/v1beta/models",
                    headers={"x-goog-api-key": self.api_key},
                )
                if response.status_code in (400, 401, 403):
                    return {
                        "connected": False,
                        "model_available": False,
                        "status": "error",
                        "error_type": "invalid_configuration",
                        "message": f"Authentication failed (HTTP {response.status_code}). Check your Gemini API key.",
                    }
                if response.status_code >= 400:
                    return {
                        "connected": False,
                        "model_available": False,
                        "status": "error",
                        "error_type": "network_failure",
                        "message": f"Gemini returned HTTP {response.status_code}.",
                    }
                data = response.json()
                raw = data.get("models") if isinstance(data, dict) else None
                ids = []
                if isinstance(raw, list):
                    for m in raw:
                        if isinstance(m, dict):
                            nm = str(m.get("name", ""))
                            ids.append(nm[7:] if nm.startswith("models/") else nm)
                target = self.model.strip()
                if ids and target not in ids:
                    return {
                        "connected": True,
                        "model_available": False,
                        "status": "error",
                        "error_type": "model_unavailable",
                        "message": f"Connected to Gemini, but model '{target}' was not found.",
                    }
                return {
                    "connected": True,
                    "model_available": True,
                    "status": "ok",
                    "error_type": None,
                    "message": f"Connected to Google Gemini ({target} ready).",
                }
        except httpx.TimeoutException:
            return {
                "connected": False,
                "model_available": False,
                "status": "error",
                "error_type": "timeout",
                "message": "Timed out connecting to Gemini API.",
            }
        except httpx.HTTPError as exc:
            return {
                "connected": False,
                "model_available": False,
                "status": "error",
                "error_type": "network_failure",
                "message": f"Failed to connect to Gemini API: {exc}",
            }

    async def validate_connection(self) -> bool:
        res = await self.check_health()
        return bool(res.get("connected") and res.get("model_available"))
