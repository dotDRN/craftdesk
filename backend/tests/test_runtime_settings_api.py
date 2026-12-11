import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

import models  # noqa: F401
from api.dependencies import get_db
from app.main import app
from database.database import Base
from services.prompt_budgeter import estimate_prose_tokens
from services.runtime_settings_service import (
    RuntimeSettingsModel,
    get_cached_runtime_settings,
    set_cached_runtime_settings_for_test,
)


@pytest_asyncio.fixture
async def client():
    set_cached_runtime_settings_for_test(RuntimeSettingsModel())
    test_engine = create_async_engine("sqlite+aiosqlite:///:memory:", echo=False)
    test_sessionmaker = async_sessionmaker(
        test_engine, class_=AsyncSession, expire_on_commit=False
    )

    async with test_engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    async def override_get_db():
        async with test_sessionmaker() as session:
            try:
                yield session
                await session.commit()
            except Exception:
                await session.rollback()
                raise

    app.dependency_overrides[get_db] = override_get_db

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac

    app.dependency_overrides.clear()
    await test_engine.dispose()
    set_cached_runtime_settings_for_test(RuntimeSettingsModel())


@pytest.mark.asyncio
async def test_get_settings_returns_defaults_and_bounds(client: AsyncClient):
    res = await client.get("/api/settings")
    assert res.status_code == 200
    body = res.json()

    assert body["settings"]["chunk_target_tokens"] == 350
    assert body["settings"]["chunk_max_tokens"] == 500
    assert body["settings"]["default_model_context_window"] == 12288
    assert body["settings"]["retrieval_default_top_k"] == 8
    assert body["settings"]["web_search_max_results"] == 4
    assert body["settings"]["token_safety_margin"] == 1.15
    assert body["settings"]["stream_idle_timeout_sec"] == 30.0
    assert body["settings"]["default_temperature"] == 0.7

    # Ensure zero sensitive infra/credential keys are exposed
    for forbidden in ("database_url", "api_key", "cors_origins", "secret_key", "environment"):
        assert forbidden not in body["settings"]

    assert "bounds" in body
    assert body["bounds"]["web_search_max_results"]["min"] == 1
    assert body["bounds"]["web_search_max_results"]["max"] == 10


@pytest.mark.asyncio
async def test_put_settings_persists_and_updates_runtime_cache(client: AsyncClient):
    res = await client.put(
        "/api/settings",
        json={
            "chunk_target_tokens": 420,
            "chunk_max_tokens": 680,
            "token_safety_margin": 1.35,
            "web_search_max_results": 7,
        },
    )
    assert res.status_code == 200
    data = res.json()["settings"]
    assert data["chunk_target_tokens"] == 420
    assert data["chunk_max_tokens"] == 680
    assert data["token_safety_margin"] == 1.35
    assert data["web_search_max_results"] == 7

    # Unmodified fields keep defaults
    assert data["default_model_context_window"] == 12288

    # Fast cache is updated synchronously and prompt_budgeter uses updated margin
    cached = get_cached_runtime_settings()
    assert cached.token_safety_margin == 1.35

    sample = "A" * 320  # 320 / 3.2 = 100 base tokens
    assert estimate_prose_tokens(sample) == 135

    # Re-reading GET /api/settings loads persisted row from SQLite AppPreference
    get_res = await client.get("/api/settings")
    assert get_res.status_code == 200
    assert get_res.json()["settings"]["chunk_target_tokens"] == 420


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "bad_payload",
    [
        {"database_url": "sqlite:///hacked.db"},
        {"api_key": "sk-test-secret"},
        {"cors_origins": ["*"]},
        {"secret_key": "override"},
        {"environment": "production"},
        {"chunk_target_tokens": 10},  # below ge=150
        {"web_search_max_results": 999},  # above le=10
        {"chunk_target_tokens": 600, "chunk_max_tokens": 400},  # cross-field violation
    ],
)
async def test_put_settings_rejects_sensitive_or_invalid_fields(
    client: AsyncClient, bad_payload: dict
):
    res = await client.put("/api/settings", json=bad_payload)
    assert res.status_code == 422

    # Ensure defaults were NOT mutated
    after = await client.get("/api/settings")
    assert after.json()["settings"] == RuntimeSettingsModel().model_dump()


@pytest.mark.asyncio
async def test_reset_settings_restores_defaults(client: AsyncClient):
    await client.put("/api/settings", json={"default_temperature": 1.4, "retrieval_default_top_k": 20})
    assert get_cached_runtime_settings().default_temperature == 1.4

    reset_res = await client.post("/api/settings/reset")
    assert reset_res.status_code == 200
    reset_settings = reset_res.json()["settings"]
    assert reset_settings["default_temperature"] == 0.7
    assert reset_settings["retrieval_default_top_k"] == 8
    assert get_cached_runtime_settings().default_temperature == 0.7
