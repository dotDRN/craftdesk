import time
import uuid
from typing import Optional
from sqlalchemy import String, Integer, Float, Text
from sqlalchemy.orm import Mapped, mapped_column
from database.database import Base


class AIUsageLog(Base):
    """Stores per-request token consumption and estimated USD cost for quota tracking."""

    __tablename__ = "ai_usage_logs"

    id: Mapped[str] = mapped_column(
        String, primary_key=True, default=lambda: str(uuid.uuid4())
    )
    provider_id: Mapped[str] = mapped_column(String, nullable=False, index=True)
    model: Mapped[str] = mapped_column(String, nullable=False, index=True)
    surface: Mapped[str] = mapped_column(String, nullable=False, default="chat")
    prompt_tokens: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    completion_tokens: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    estimated_cost_usd: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    created_at: Mapped[float] = mapped_column(
        Float, nullable=False, default=time.time, index=True
    )


class ModelQuotaState(Base):
    """Persists latest live rate-limit, cooldown, and billing state per (provider_id, model)."""

    __tablename__ = "model_quota_state"

    id: Mapped[str] = mapped_column(String, primary_key=True)
    provider_id: Mapped[str] = mapped_column(String, nullable=False, index=True)
    model: Mapped[str] = mapped_column(String, nullable=False)
    status: Mapped[str] = mapped_column(String, nullable=False, default="available")
    reason: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    rpm_limit: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    rpm_remaining: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    tpm_limit: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    tpm_remaining: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    rate_reset_at: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    credit_limit_usd: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    credit_remaining_usd: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    updated_at: Mapped[float] = mapped_column(Float, nullable=False, default=time.time)


class AppPreference(Base):
    """Generic JSON key-value store for user routing and fallback preferences."""

    __tablename__ = "app_preferences"

    key: Mapped[str] = mapped_column(String, primary_key=True)
    value_json: Mapped[str] = mapped_column(Text, nullable=False, default="{}")
