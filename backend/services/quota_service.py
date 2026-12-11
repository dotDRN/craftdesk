from datetime import datetime, timedelta, timezone
import json
import time
from typing import Any, Dict, List, Optional, Tuple
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ai.providers.catalog import (
    estimate_cost_usd,
    infer_model_metadata,
    is_local_provider_type,
)
from database.database import AIProvider
from models.usage import AIUsageLog, AppPreference, ModelQuotaState

ROUTING_PREFS_KEY = "ai_routing_prefs"

DEFAULT_ROUTING_PREFS: Dict[str, Any] = {
    "fallback_mode": "auto",  # "auto" | "cheaper_or_local" | "ask"
    "fallback_chain": [],  # list of {"provider_id": str, "model": str}
    "interaction_bar_model": None,  # {"provider_id": str, "model": str} | None
    "chat_model": None,  # {"provider_id": str, "model": str} | None
}


def parse_enabled_models(provider: AIProvider) -> List[Dict[str, Any]]:
    """Returns normalized list of enabled model entries for a provider."""
    raw = getattr(provider, "enabled_models", None)
    items: List[Dict[str, Any]] = []
    seen: set[str] = set()
    if raw:
        try:
            parsed = json.loads(raw)
            if isinstance(parsed, list):
                for entry in parsed:
                    if isinstance(entry, str):
                        mid = entry.strip()
                        if mid and mid not in seen:
                            seen.add(mid)
                            meta = infer_model_metadata(provider.provider_type, mid)
                            items.append(
                                {
                                    "id": mid,
                                    "label": mid,
                                    "context_window": meta["context_window"],
                                    "input_price_per_1m": meta["input_price_per_1m"],
                                    "output_price_per_1m": meta["output_price_per_1m"],
                                }
                            )
                    elif isinstance(entry, dict):
                        mid = str(entry.get("id") or "").strip()
                        if mid and mid not in seen:
                            seen.add(mid)
                            meta = infer_model_metadata(provider.provider_type, mid)
                            items.append(
                                {
                                    "id": mid,
                                    "label": str(entry.get("label") or mid),
                                    "context_window": int(
                                        entry.get("context_window")
                                        or meta["context_window"]
                                    ),
                                    "input_price_per_1m": entry.get("input_price_per_1m")
                                    if entry.get("input_price_per_1m") is not None
                                    else meta["input_price_per_1m"],
                                    "output_price_per_1m": entry.get("output_price_per_1m")
                                    if entry.get("output_price_per_1m") is not None
                                    else meta["output_price_per_1m"],
                                }
                            )
        except Exception:
            pass

    default_mid = (provider.default_model or "").strip()
    if default_mid and default_mid not in seen:
        meta = infer_model_metadata(provider.provider_type, default_mid)
        ctx = (
            provider.context_window
            if isinstance(provider.context_window, int) and provider.context_window >= 2048
            else meta["context_window"]
        )
        items.insert(
            0,
            {
                "id": default_mid,
                "label": default_mid,
                "context_window": int(ctx),
                "input_price_per_1m": meta["input_price_per_1m"],
                "output_price_per_1m": meta["output_price_per_1m"],
            },
        )
    return items


def _state_key(provider_id: str, model: str) -> str:
    return f"{provider_id}::{(model or '').strip()}"


def _period_bounds(period: str, now_ts: Optional[float] = None) -> Tuple[float, float]:
    now_ts = now_ts or time.time()
    now_dt = datetime.fromtimestamp(now_ts, tz=timezone.utc)
    clean = (period or "monthly").lower()
    if clean == "daily":
        start = now_dt.replace(hour=0, minute=0, second=0, microsecond=0)
        end = start + timedelta(days=1)
        return start.timestamp(), end.timestamp()
    if clean == "rolling_24h":
        return now_ts - 86400.0, now_ts + 3600.0
    # monthly
    start = now_dt.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    if start.month == 12:
        end = start.replace(year=start.year + 1, month=1)
    else:
        end = start.replace(month=start.month + 1)
    return start.timestamp(), end.timestamp()


class QuotaService:
    """Tracks per-model token/cost usage, live rate-limit state, budgets, and routing prefs."""

    async def get_routing_prefs(self, session: AsyncSession) -> Dict[str, Any]:
        res = await session.execute(
            select(AppPreference).where(AppPreference.key == ROUTING_PREFS_KEY)
        )
        pref = res.scalars().first()
        merged = dict(DEFAULT_ROUTING_PREFS)
        if pref and pref.value_json:
            try:
                parsed = json.loads(pref.value_json)
                if isinstance(parsed, dict):
                    merged.update(parsed)
            except Exception:
                pass
        return merged

    async def save_routing_prefs(
        self, session: AsyncSession, updates: Dict[str, Any]
    ) -> Dict[str, Any]:
        current = await self.get_routing_prefs(session)
        for k in (
            "fallback_mode",
            "fallback_chain",
            "interaction_bar_model",
            "chat_model",
        ):
            if k in updates:
                current[k] = updates[k]
        res = await session.execute(
            select(AppPreference).where(AppPreference.key == ROUTING_PREFS_KEY)
        )
        pref = res.scalars().first()
        serialized = json.dumps(current)
        if pref is None:
            pref = AppPreference(key=ROUTING_PREFS_KEY, value_json=serialized)
            session.add(pref)
        else:
            pref.value_json = serialized
        await session.flush()
        return current

    async def _get_or_create_state(
        self, session: AsyncSession, provider_id: str, model: str
    ) -> ModelQuotaState:
        key = _state_key(provider_id, model)
        res = await session.execute(
            select(ModelQuotaState).where(ModelQuotaState.id == key)
        )
        state = res.scalars().first()
        if state is None:
            state = ModelQuotaState(
                id=key,
                provider_id=provider_id,
                model=model.strip(),
                status="available",
                updated_at=time.time(),
            )
            session.add(state)
            await session.flush()
        return state

    async def record_usage(
        self,
        session: AsyncSession,
        *,
        provider: AIProvider,
        model: str,
        surface: str,
        prompt_tokens: int,
        completion_tokens: int,
        rate_limits: Optional[Dict[str, Any]] = None,
    ) -> ModelQuotaState:
        clean_model = (model or provider.default_model).strip()
        enabled = parse_enabled_models(provider)
        entry = next((m for m in enabled if m["id"] == clean_model), None)
        cost = estimate_cost_usd(
            provider.provider_type,
            clean_model,
            prompt_tokens,
            completion_tokens,
            input_price_per_1m=entry.get("input_price_per_1m") if entry else None,
            output_price_per_1m=entry.get("output_price_per_1m") if entry else None,
        )
        log = AIUsageLog(
            provider_id=provider.id,
            model=clean_model,
            surface=surface,
            prompt_tokens=max(0, int(prompt_tokens or 0)),
            completion_tokens=max(0, int(completion_tokens or 0)),
            estimated_cost_usd=cost,
            created_at=time.time(),
        )
        session.add(log)

        state = await self._get_or_create_state(session, provider.id, clean_model)
        now = time.time()
        if rate_limits:
            if rate_limits.get("rpm_limit") is not None:
                state.rpm_limit = int(rate_limits["rpm_limit"])
            if rate_limits.get("rpm_remaining") is not None:
                state.rpm_remaining = int(rate_limits["rpm_remaining"])
            if rate_limits.get("tpm_limit") is not None:
                state.tpm_limit = int(rate_limits["tpm_limit"])
            if rate_limits.get("tpm_remaining") is not None:
                state.tpm_remaining = int(rate_limits["tpm_remaining"])
            if rate_limits.get("reset_at") is not None:
                state.rate_reset_at = float(rate_limits["reset_at"])

        # Clear transient cooldown/offline on successful completion
        if state.status in ("cooldown", "offline"):
            state.status = "available"
            state.reason = None

        state.updated_at = now
        await session.flush()
        return state

    async def record_rate_limit(
        self,
        session: AsyncSession,
        *,
        provider_id: str,
        model: str,
        retry_after_seconds: Optional[float] = None,
        scope: str = "rpm",
        reset_at: Optional[float] = None,
        reason: Optional[str] = None,
        rate_limits: Optional[Dict[str, Any]] = None,
    ) -> ModelQuotaState:
        now = time.time()
        resolved_reset = (
            float(reset_at)
            if reset_at is not None
            else now + float(retry_after_seconds or 60.0)
        )
        state = await self._get_or_create_state(session, provider_id, model)
        state.status = "cooldown"
        state.rate_reset_at = resolved_reset
        state.reason = reason or f"Rate limit ({scope.upper()}) reached"
        if rate_limits:
            if rate_limits.get("rpm_limit") is not None:
                state.rpm_limit = int(rate_limits["rpm_limit"])
            if rate_limits.get("rpm_remaining") is not None:
                state.rpm_remaining = int(rate_limits["rpm_remaining"])
            if rate_limits.get("tpm_limit") is not None:
                state.tpm_limit = int(rate_limits["tpm_limit"])
            if rate_limits.get("tpm_remaining") is not None:
                state.tpm_remaining = int(rate_limits["tpm_remaining"])
        state.updated_at = now
        await session.flush()
        return state

    async def record_credits_exhausted(
        self,
        session: AsyncSession,
        *,
        provider: AIProvider,
        model: str,
        reason: Optional[str] = None,
    ) -> None:
        now = time.time()
        models = [m["id"] for m in parse_enabled_models(provider)] or [model]
        if model not in models:
            models.append(model)
        for mid in models:
            state = await self._get_or_create_state(session, provider.id, mid)
            state.status = "credits_exhausted"
            state.reason = reason or "Provider credits or billing quota exhausted."
            state.rate_reset_at = None
            state.updated_at = now
        await session.flush()

    async def clear_quota_lock(
        self,
        session: AsyncSession,
        provider_id: str,
        model: Optional[str] = None,
    ) -> int:
        stmt = select(ModelQuotaState).where(ModelQuotaState.provider_id == provider_id)
        if model:
            stmt = stmt.where(ModelQuotaState.model == model.strip())
        res = await session.execute(stmt)
        rows = list(res.scalars().all())
        now = time.time()
        for row in rows:
            row.status = "available"
            row.reason = None
            row.rate_reset_at = None
            row.updated_at = now
        await session.flush()
        return len(rows)

    async def update_openrouter_credits(
        self,
        session: AsyncSession,
        provider: AIProvider,
        key_info: Dict[str, Any],
    ) -> None:
        limit = key_info.get("limit")
        remaining = key_info.get("limit_remaining")
        if limit is None or remaining is None:
            return
        now = time.time()
        for entry in parse_enabled_models(provider):
            state = await self._get_or_create_state(session, provider.id, entry["id"])
            state.credit_limit_usd = float(limit)
            state.credit_remaining_usd = float(remaining)
            if float(remaining) <= 0.0:
                state.status = "credits_exhausted"
                state.reason = "OpenRouter key credit limit reached."
            elif state.status == "credits_exhausted":
                state.status = "available"
                state.reason = None
            state.updated_at = now
        await session.flush()

    async def _aggregate_usage(
        self,
        session: AsyncSession,
        provider_id: str,
        since_ts: float,
        model: Optional[str] = None,
    ) -> Dict[str, Any]:
        stmt = select(
            func.count(AIUsageLog.id),
            func.coalesce(func.sum(AIUsageLog.prompt_tokens), 0),
            func.coalesce(func.sum(AIUsageLog.completion_tokens), 0),
            func.coalesce(func.sum(AIUsageLog.estimated_cost_usd), 0.0),
        ).where(
            AIUsageLog.provider_id == provider_id,
            AIUsageLog.created_at >= since_ts,
        )
        if model:
            stmt = stmt.where(AIUsageLog.model == model)
        res = await session.execute(stmt)
        row = res.first()
        if not row:
            return {"requests": 0, "prompt_tokens": 0, "completion_tokens": 0, "cost_usd": 0.0}
        return {
            "requests": int(row[0] or 0),
            "prompt_tokens": int(row[1] or 0),
            "completion_tokens": int(row[2] or 0),
            "cost_usd": round(float(row[3] or 0.0), 6),
        }

    async def compute_model_quota_status(
        self,
        session: AsyncSession,
        provider: AIProvider,
        model_entry: Dict[str, Any],
        now_ts: Optional[float] = None,
    ) -> Dict[str, Any]:
        now = now_ts or time.time()
        mid = str(model_entry["id"])
        is_local = is_local_provider_type(provider.provider_type)

        state_res = await session.execute(
            select(ModelQuotaState).where(
                ModelQuotaState.id == _state_key(provider.id, mid)
            )
        )
        state = state_res.scalars().first()

        status = state.status if state else "available"
        reason = state.reason if state else None
        reset_at = state.rate_reset_at if state else None

        # Auto-recover expired cooldowns
        if status == "cooldown" and reset_at is not None and now >= reset_at:
            status = "available"
            reason = None
            reset_at = None
            if state is not None:
                state.status = "available"
                state.reason = None
                state.rate_reset_at = None
                state.updated_at = now
                await session.flush()

        # Clear stale RPM/TPM reset_at in the past
        if reset_at is not None and now >= reset_at and status in ("available", "warning"):
            reset_at = None

        day_start, _ = _period_bounds("daily", now)
        usage_today = await self._aggregate_usage(session, provider.id, day_start, model=mid)

        budget_type = getattr(provider, "budget_type", "none") or "none"
        budget_limit = getattr(provider, "budget_limit", None)
        budget_period = getattr(provider, "budget_period", "monthly") or "monthly"
        period_start, period_end = _period_bounds(budget_period, now)
        # Budget aggregates across all models under this provider key
        usage_period = await self._aggregate_usage(session, provider.id, period_start, model=None)
        period_tokens = usage_period["prompt_tokens"] + usage_period["completion_tokens"]

        remaining_percent: Optional[float] = None
        percent_source = "none"
        reset_label: Optional[str] = None

        if is_local:
            status = "available" if status != "offline" else "offline"
            remaining_percent = 100.0 if status == "available" else 0.0
            percent_source = "local"
            reset_at = None
        else:
            # 1. OpenRouter real credit limit
            if (
                state
                and state.credit_limit_usd is not None
                and state.credit_limit_usd > 0
                and state.credit_remaining_usd is not None
            ):
                pct = max(
                    0.0,
                    min(100.0, (state.credit_remaining_usd / state.credit_limit_usd) * 100.0),
                )
                remaining_percent = round(pct, 1)
                percent_source = "openrouter_credits"
                reset_label = "OpenRouter credits"

            # 2. User-configured budget cap (USD / Requests / Tokens)
            if budget_type != "none" and budget_limit and budget_limit > 0:
                used_val = 0.0
                if budget_type == "usd":
                    used_val = float(usage_period["cost_usd"])
                elif budget_type == "requests":
                    used_val = float(usage_period["requests"])
                elif budget_type == "tokens":
                    used_val = float(period_tokens)
                pct = max(0.0, min(100.0, ((budget_limit - used_val) / budget_limit) * 100.0))
                if remaining_percent is None or pct < remaining_percent:
                    remaining_percent = round(pct, 1)
                    percent_source = "user_budget"
                    reset_label = f"{budget_period.replace('_', ' ').title()} cap"
                    if reset_at is None:
                        reset_at = period_end
                if used_val >= budget_limit and status != "credits_exhausted":
                    status = "budget_reached"
                    reason = f"{budget_period.title()} {budget_type} budget reached ({used_val:.2f}/{budget_limit})."
                    reset_at = period_end
                elif pct <= 20.0 and status == "available":
                    status = "warning"

            # 3. Live rate-limit headers (OpenAI / Anthropic)
            if state and (
                (state.rpm_limit and state.rpm_remaining is not None)
                or (state.tpm_limit and state.tpm_remaining is not None)
            ):
                candidates_pct: List[float] = []
                if state.rpm_limit and state.rpm_remaining is not None and state.rpm_limit > 0:
                    candidates_pct.append((state.rpm_remaining / state.rpm_limit) * 100.0)
                if state.tpm_limit and state.tpm_remaining is not None and state.tpm_limit > 0:
                    candidates_pct.append((state.tpm_remaining / state.tpm_limit) * 100.0)
                if candidates_pct:
                    rl_pct = round(max(0.0, min(100.0, min(candidates_pct))), 1)
                    if remaining_percent is None or status == "cooldown":
                        remaining_percent = 0.0 if status == "cooldown" else rl_pct
                        percent_source = "rate_limit"
                        reset_label = "Rate-limit window"
                    elif rl_pct <= 15.0 and status == "available":
                        status = "warning"

            if status == "cooldown":
                remaining_percent = 0.0
                if not reset_label:
                    reset_label = "Rate cooldown"
            elif status == "credits_exhausted":
                remaining_percent = 0.0
                reset_label = "Billing top-up required"

        return {
            "provider_id": provider.id,
            "provider_name": provider.name,
            "provider_type": provider.provider_type,
            "model": mid,
            "label": model_entry.get("label") or mid,
            "is_local": is_local,
            "status": status,
            "remaining_percent": remaining_percent,
            "percent_source": percent_source,
            "reset_at": reset_at,
            "reset_label": reset_label,
            "reason": reason,
            "usage_today": usage_today,
            "usage_period": {
                "requests": usage_period["requests"],
                "tokens": period_tokens,
                "cost_usd": usage_period["cost_usd"],
                "budget_type": budget_type,
                "budget_limit": budget_limit,
                "budget_period": budget_period,
            },
            "rate_limits": {
                "rpm_limit": state.rpm_limit if state else None,
                "rpm_remaining": state.rpm_remaining if state else None,
                "tpm_limit": state.tpm_limit if state else None,
                "tpm_remaining": state.tpm_remaining if state else None,
            },
            "credit_limit_usd": state.credit_limit_usd if state else None,
            "credit_remaining_usd": state.credit_remaining_usd if state else None,
            "context_window": int(
                model_entry.get("context_window")
                or provider.context_window
                or infer_model_metadata(provider.provider_type, mid)["context_window"]
            ),
        }

    async def get_all_quota_statuses(
        self, session: AsyncSession, providers: List[AIProvider]
    ) -> Dict[str, Any]:
        now = time.time()
        models_out: List[Dict[str, Any]] = []
        for provider in providers:
            for entry in parse_enabled_models(provider):
                models_out.append(
                    await self.compute_model_quota_status(
                        session, provider, entry, now_ts=now
                    )
                )

        available_models = [
            m for m in models_out if m["status"] in ("available", "warning")
        ]
        has_any_available = True if not models_out else len(available_models) > 0

        earliest_reset_at: Optional[float] = None
        earliest_reset_model: Optional[str] = None
        if not has_any_available:
            with_reset = [
                m
                for m in models_out
                if m.get("reset_at") is not None and float(m["reset_at"]) > now
            ]
            if with_reset:
                soonest = min(with_reset, key=lambda m: float(m["reset_at"]))
                earliest_reset_at = float(soonest["reset_at"])
                earliest_reset_model = str(soonest["model"])

        routing_prefs = await self.get_routing_prefs(session)
        return {
            "models": models_out,
            "has_any_available": has_any_available,
            "earliest_reset_at": earliest_reset_at,
            "earliest_reset_model": earliest_reset_model,
            "routing_prefs": routing_prefs,
        }


quota_service = QuotaService()
