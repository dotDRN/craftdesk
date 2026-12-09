import time
from typing import Any, Callable, Dict, List, Optional, Tuple
from sqlalchemy.ext.asyncio import AsyncSession

from ai.providers.exceptions import (
    AIProviderCreditsExhaustedError,
    AIProviderRateLimitError,
    AllModelsExhaustedError,
)
from services.ai_service import AIService, ResolvedCandidate
from services.quota_service import quota_service


async def resolve_candidates_compat(
    ai_service: AIService,
    session: Optional[AsyncSession],
    *,
    provider_id: Optional[str] = None,
    model: Optional[str] = None,
    surface: str = "chat",
) -> List[ResolvedCandidate]:
    """Resolves ordered failover candidates, with graceful fallback for test mocks."""
    if hasattr(ai_service, "resolve_candidate_chain"):
        return await ai_service.resolve_candidate_chain(
            session,
            requested_provider_id=provider_id,
            requested_model=model,
            surface=surface,
        )

    provider = await ai_service.get_active_provider()
    cfg = None
    if hasattr(ai_service, "get_active_provider_config"):
        try:
            cfg = await ai_service.get_active_provider_config()
        except Exception:
            cfg = None
    ctx = 12288
    if hasattr(ai_service, "resolve_context_window"):
        try:
            ctx = int(ai_service.resolve_context_window(cfg, provider))
        except Exception:
            ctx = 12288
    resolved_model = (
        (model or "").strip()
        or getattr(cfg, "default_model", "")
        or getattr(provider, "model", "")
        or "default"
    )
    return [
        ResolvedCandidate(
            provider=provider,
            config=cfg,
            model=resolved_model,
            context_window=ctx,
            quota_status={"status": "available", "remaining_percent": None, "reset_at": None},
            is_fallback=False,
        )
    ]


async def resolve_pinned_compat(
    ai_service: AIService,
    *,
    provider_id: Optional[str] = None,
    model: Optional[str] = None,
) -> Tuple[Any, Any, str, int]:
    """Resolves a pinned (provider_id, model) for multi-step agent continuation."""
    if (provider_id or model) and hasattr(ai_service, "resolve_provider"):
        return await ai_service.resolve_provider(provider_id=provider_id, model=model)
    provider = await ai_service.get_active_provider()
    cfg = None
    if hasattr(ai_service, "get_active_provider_config"):
        try:
            cfg = await ai_service.get_active_provider_config()
        except Exception:
            cfg = None
    ctx = 12288
    if hasattr(ai_service, "resolve_context_window"):
        try:
            ctx = int(ai_service.resolve_context_window(cfg, provider))
        except Exception:
            ctx = 12288
    resolved_model = (
        (model or "").strip()
        or getattr(cfg, "default_model", "")
        or getattr(provider, "model", "")
        or "default"
    )
    return provider, cfg, resolved_model, ctx


async def get_embedding_fn_compat(
    ai_service: Any, fallback_provider: Any
) -> Optional[Callable[..., Any]]:
    if hasattr(ai_service, "get_embedding_fn"):
        try:
            fn = await ai_service.get_embedding_fn()
            if fn is not None:
                return fn
        except Exception:
            pass
    return getattr(fallback_provider, "embed", None)


def build_model_switched_event(
    *,
    from_provider_id: Optional[str],
    from_model: Optional[str],
    to_candidate: ResolvedCandidate,
    reason: str,
    reset_at: Optional[float] = None,
) -> Dict[str, Any]:
    return {
        "type": "model_switched",
        "from_provider_id": from_provider_id,
        "from_model": from_model,
        "to_provider_id": getattr(to_candidate.config, "id", None) if to_candidate.config else None,
        "to_provider_name": getattr(to_candidate.config, "name", None) if to_candidate.config else None,
        "to_model": to_candidate.model,
        "reason": reason,
        "reset_at": reset_at,
    }


async def handle_failover_exception(
    session: Optional[AsyncSession],
    *,
    exc: Exception,
    failed_candidate: ResolvedCandidate,
    next_candidate: Optional[ResolvedCandidate],
) -> Tuple[Optional[Dict[str, Any]], Optional[AllModelsExhaustedError]]:
    """Persists rate-limit / credit exhaustion and returns either a switch event or AllModelsExhaustedError."""
    cfg = failed_candidate.config
    reset_at: Optional[float] = None
    reason = str(exc)

    if session is not None and cfg is not None:
        if isinstance(exc, AIProviderCreditsExhaustedError):
            await quota_service.record_credits_exhausted(
                session, provider=cfg, model=failed_candidate.model, reason=reason
            )
            await session.commit()
        elif isinstance(exc, AIProviderRateLimitError):
            reset_at = exc.reset_at or (
                time.time() + float(exc.retry_after_seconds or 60.0)
            )
            await quota_service.record_rate_limit(
                session,
                provider_id=cfg.id,
                model=failed_candidate.model,
                retry_after_seconds=exc.retry_after_seconds,
                scope=exc.scope,
                reset_at=reset_at,
                reason=reason,
                rate_limits=exc.rate_limit_info,
            )
            await session.commit()

    if next_candidate is not None:
        evt = build_model_switched_event(
            from_provider_id=getattr(cfg, "id", None) if cfg else None,
            from_model=failed_candidate.model,
            to_candidate=next_candidate,
            reason=reason,
            reset_at=reset_at,
        )
        return evt, None

    exhausted = AllModelsExhaustedError(
        "All configured AI models have reached their usage or rate limits.",
        next_reset_at=reset_at,
        details=[
            {
                "provider_id": getattr(cfg, "id", None) if cfg else None,
                "model": failed_candidate.model,
                "reason": reason,
                "reset_at": reset_at,
            }
        ],
    )
    return None, exhausted


async def record_usage_and_quota_event(
    session: Optional[AsyncSession],
    *,
    provider: Any,
    provider_config: Any,
    model: str,
    surface: str,
    fallback_prompt_tokens: int = 0,
    fallback_completion_tokens: int = 0,
) -> Optional[Dict[str, Any]]:
    """Logs usage to SQLite and returns a quota_update SSE event payload."""
    if session is None or provider_config is None or not getattr(provider_config, "id", None):
        return None
    usage = getattr(provider, "last_usage", None)
    p_tok = (
        int(usage.get("prompt_tokens") or 0)
        if isinstance(usage, dict)
        else int(fallback_prompt_tokens or 0)
    )
    c_tok = (
        int(usage.get("completion_tokens") or 0)
        if isinstance(usage, dict)
        else int(fallback_completion_tokens or 0)
    )
    rate_limits = getattr(provider, "last_rate_limits", None)
    try:
        await quota_service.record_usage(
            session,
            provider=provider_config,
            model=model,
            surface=surface,
            prompt_tokens=p_tok,
            completion_tokens=c_tok,
            rate_limits=rate_limits if isinstance(rate_limits, dict) else None,
        )
        status_dto = await quota_service.compute_model_quota_status(
            session, provider_config, {"id": model}
        )
        await session.commit()
        return {
            "type": "quota_update",
            "provider_id": provider_config.id,
            "model": model,
            "status": status_dto["status"],
            "remaining_percent": status_dto["remaining_percent"],
            "reset_at": status_dto["reset_at"],
            "reason": status_dto["reason"],
            "usage_today": status_dto["usage_today"],
        }
    except Exception:
        return None
