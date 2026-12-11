import asyncio
import json
import math
from contextlib import asynccontextmanager
from dataclasses import dataclass
from typing import Any, AsyncIterator, Dict, List, Optional, Tuple

from services.runtime_settings_service import get_cached_runtime_settings


SAFETY_MARGIN = 1.15
PROSE_CHARS_PER_TOKEN = 3.2
JSON_CHARS_PER_TOKEN = 2.8


class ActiveStreamTracker:
    """Tracks live foreground user LLM streams so background workers yield GPU/API priority."""

    def __init__(self) -> None:
        self._active_count: int = 0
        self._idle_event: Optional[asyncio.Event] = None

    def _get_event(self) -> asyncio.Event:
        if self._idle_event is None:
            self._idle_event = asyncio.Event()
            if self._active_count == 0:
                self._idle_event.set()
        return self._idle_event

    def is_busy(self) -> bool:
        return self._active_count > 0

    @asynccontextmanager
    async def track(self) -> AsyncIterator[None]:
        self._active_count += 1
        ev = self._get_event()
        ev.clear()
        try:
            yield
        finally:
            self._active_count = max(0, self._active_count - 1)
            if self._active_count == 0:
                ev.set()

    async def wait_until_idle(self, timeout: Optional[float] = None) -> bool:
        if self._active_count == 0:
            return True
        effective_timeout = (
            timeout
            if timeout is not None
            else get_cached_runtime_settings().stream_idle_timeout_sec
        )
        ev = self._get_event()
        try:
            await asyncio.wait_for(ev.wait(), timeout=effective_timeout)
            return True
        except asyncio.TimeoutError:
            return self._active_count == 0


active_stream_tracker = ActiveStreamTracker()


class TokenCalibrator:
    """Calibrates conservative char-based token estimates against actual provider prompt_tokens."""

    MIN_MULTIPLIER = 0.75
    MAX_MULTIPLIER = 1.50

    def __init__(self, ema_alpha: float = 0.25) -> None:
        self.ema_alpha = ema_alpha
        self._multipliers: Dict[Tuple[str, str], float] = {}

    @staticmethod
    def provider_key(provider: Any) -> Tuple[str, str]:
        ptype = type(provider).__name__
        model = str(getattr(provider, "model", "") or "default")
        return (ptype, model)

    def get_multiplier(self, key: Optional[Tuple[str, str]]) -> float:
        if not key:
            return 1.0
        return self._multipliers.get(key, 1.0)

    def record_actual(
        self,
        key: Optional[Tuple[str, str]],
        estimated_tokens: int,
        actual_prompt_tokens: int,
    ) -> float:
        if not key or estimated_tokens <= 50 or actual_prompt_tokens <= 0:
            return 1.0
        ratio = actual_prompt_tokens / float(estimated_tokens)
        clamped_obs = max(self.MIN_MULTIPLIER, min(self.MAX_MULTIPLIER, ratio))
        prev = self._multipliers.get(key, 1.0)
        updated = prev * (1.0 - self.ema_alpha) + clamped_obs * self.ema_alpha
        updated = max(self.MIN_MULTIPLIER, min(self.MAX_MULTIPLIER, updated))
        self._multipliers[key] = round(updated, 4)
        return self._multipliers[key]


token_calibrator = TokenCalibrator()


def estimate_prose_tokens(
    text: str,
    provider_key: Optional[Tuple[str, str]] = None,
) -> int:
    """Conservative cross-provider prose estimator: (chars / 3.2) * safety_margin * calibration."""
    if not text:
        return 0
    mult = token_calibrator.get_multiplier(provider_key)
    safety = get_cached_runtime_settings().token_safety_margin
    return max(1, math.ceil((len(text) / PROSE_CHARS_PER_TOKEN) * safety * mult))


def estimate_json_tokens(
    obj: Any,
    provider_key: Optional[Tuple[str, str]] = None,
) -> int:
    """Conservative cross-provider JSON/tool-schema estimator: (chars / 2.8) * safety_margin * calibration."""
    if obj is None:
        return 0
    if isinstance(obj, str):
        raw = obj
    else:
        try:
            raw = json.dumps(obj, separators=(",", ":"), ensure_ascii=False)
        except Exception:
            raw = str(obj)
    if not raw:
        return 0
    mult = token_calibrator.get_multiplier(provider_key)
    safety = get_cached_runtime_settings().token_safety_margin
    return max(1, math.ceil((len(raw) / JSON_CHARS_PER_TOKEN) * safety * mult))


def estimate_messages_tokens(
    messages: List[Dict[str, Any]],
    provider_key: Optional[Tuple[str, str]] = None,
) -> int:
    total = 0
    for m in messages:
        total += 6
        content = m.get("content")
        if isinstance(content, str):
            total += estimate_prose_tokens(content, provider_key=provider_key)
        elif content is not None:
            total += estimate_json_tokens(content, provider_key=provider_key)
        if m.get("tool_calls"):
            total += estimate_json_tokens(m["tool_calls"], provider_key=provider_key)
    return total


@dataclass
class AgentBudgetAllocation:
    context_window: int
    response_reserve: int
    max_input_tokens: int
    tool_schema_tokens: int
    static_prefix_budget: int
    active_doc_blocks_budget: int
    temp_attachments_budget: int
    retrieved_rag_budget: int
    bar_receipts_budget: int
    workspace_tree_budget: int


@dataclass
class ChatBudgetAllocation:
    context_window: int
    response_reserve: int
    max_input_tokens: int
    static_prefix_budget: int
    history_budget: int
    rag_and_attachments_budget: int


class PromptBudgeter:
    """Deterministic cross-provider token accountant preventing silent context-window overflow."""

    DEFAULT_RESPONSE_RESERVE = 2048

    @classmethod
    def allocate_agent_budgets(
        cls,
        *,
        context_window: int,
        tool_schema_tokens: int = 0,
        static_prefix_tokens: int = 0,
        response_reserve: Optional[int] = None,
        is_file_manage: bool = False,
    ) -> AgentBudgetAllocation:
        ctx_win = max(4096, int(context_window or 12288))
        reserve = response_reserve if response_reserve is not None else min(
            cls.DEFAULT_RESPONSE_RESERVE, max(1024, ctx_win // 5)
        )
        max_input = max(2048, ctx_win - reserve)
        remaining = max(1024, max_input - max(0, tool_schema_tokens) - max(0, static_prefix_tokens))

        if is_file_manage:
            workspace_tree_budget = int(remaining * 0.22)
            active_doc_blocks_budget = int(remaining * 0.10)
            temp_attachments_budget = int(remaining * 0.25)
            retrieved_rag_budget = int(remaining * 0.23)
            bar_receipts_budget = max(250, remaining - (
                workspace_tree_budget
                + active_doc_blocks_budget
                + temp_attachments_budget
                + retrieved_rag_budget
            ))
        else:
            active_doc_blocks_budget = int(remaining * 0.35)
            temp_attachments_budget = int(remaining * 0.30)
            retrieved_rag_budget = int(remaining * 0.20)
            bar_receipts_budget = int(remaining * 0.10)
            workspace_tree_budget = max(150, remaining - (
                active_doc_blocks_budget
                + temp_attachments_budget
                + retrieved_rag_budget
                + bar_receipts_budget
            ))

        return AgentBudgetAllocation(
            context_window=ctx_win,
            response_reserve=reserve,
            max_input_tokens=max_input,
            tool_schema_tokens=max(0, tool_schema_tokens),
            static_prefix_budget=max(0, static_prefix_tokens),
            active_doc_blocks_budget=active_doc_blocks_budget,
            temp_attachments_budget=temp_attachments_budget,
            retrieved_rag_budget=retrieved_rag_budget,
            bar_receipts_budget=bar_receipts_budget,
            workspace_tree_budget=workspace_tree_budget,
        )

    @classmethod
    def allocate_chat_budgets(
        cls,
        *,
        context_window: int,
        has_attachments: bool = False,
        tool_schema_tokens: int = 0,
        response_reserve: Optional[int] = None,
    ) -> ChatBudgetAllocation:
        ctx_win = max(4096, int(context_window or 12288))
        reserve = response_reserve if response_reserve is not None else min(
            cls.DEFAULT_RESPONSE_RESERVE, max(1024, ctx_win // 5)
        )
        max_input = max(2048, ctx_win - reserve - max(0, tool_schema_tokens))
        static_prefix_budget = min(int(max_input * 0.35), max(1200, int(ctx_win * 0.22)))
        flexible = max(1200, max_input - static_prefix_budget)

        if has_attachments:
            history_budget = max(1800, int(flexible * 0.35))
            rag_budget = max(1600, flexible - history_budget)
        else:
            history_budget = max(2048, int(flexible * 0.55))
            rag_budget = max(1200, flexible - history_budget)

        return ChatBudgetAllocation(
            context_window=ctx_win,
            response_reserve=reserve,
            max_input_tokens=max_input,
            static_prefix_budget=static_prefix_budget,
            history_budget=history_budget,
            rag_and_attachments_budget=rag_budget,
        )

    @classmethod
    def compact_tool_loop_messages(
        cls,
        messages: List[Dict[str, Any]],
        *,
        max_input_tokens: int,
        tool_schema_tokens: int = 0,
        provider_key: Optional[Tuple[str, str]] = None,
    ) -> List[Dict[str, Any]]:
        """Compacts older tool observations if multi-step tool loop exceeds 80% of max_input_tokens."""
        if not messages:
            return messages

        threshold = int(max(1024, max_input_tokens - tool_schema_tokens) * 0.80)
        current_tokens = estimate_messages_tokens(messages, provider_key=provider_key)
        if current_tokens <= threshold:
            return [dict(m) for m in messages]

        result = [dict(m) for m in messages]
        # Keep system message (idx 0), original user prompt (first non-system), and latest 3 messages intact
        protected_tail_start = max(2, len(result) - 3)

        for idx in range(1, protected_tail_start):
            if current_tokens <= threshold:
                break
            msg = result[idx]
            role = msg.get("role")
            content = str(msg.get("content") or "")
            if role == "tool" and len(content) > 320:
                tool_name = msg.get("name") or "tool"
                compact = f"[Earlier {tool_name} output compacted ({len(content)} chars): {content[:240].strip()}...]"
                saved = estimate_prose_tokens(content, provider_key=provider_key) - estimate_prose_tokens(
                    compact, provider_key=provider_key
                )
                result[idx] = {**msg, "content": compact}
                current_tokens -= max(0, saved)
            elif role == "user" and content.startswith("TOOL OBSERVATIONS:") and len(content) > 400:
                compact = f"[Earlier tool observations compacted: {content[:260].strip()}...]"
                saved = estimate_prose_tokens(content, provider_key=provider_key) - estimate_prose_tokens(
                    compact, provider_key=provider_key
                )
                result[idx] = {**msg, "content": compact}
                current_tokens -= max(0, saved)
            elif role == "assistant" and len(content) > 400:
                compact = content[:240].strip() + " [...]"
                saved = estimate_prose_tokens(content, provider_key=provider_key) - estimate_prose_tokens(
                    compact, provider_key=provider_key
                )
                result[idx] = {**msg, "content": compact}
                current_tokens -= max(0, saved)

        return result
