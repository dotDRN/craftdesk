import pytest
import pytest_asyncio
from httpx import AsyncClient, ASGITransport
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker, AsyncSession
from app.main import app
from database.database import Base
from api.dependencies import get_db


@pytest_asyncio.fixture
async def client():
    # Use isolated in-memory SQLite database for every test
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


@pytest.mark.asyncio
async def test_health_check(client: AsyncClient):
    resp = await client.get("/api/hello")
    assert resp.status_code == 200
    assert resp.json() == {"message": "Backend is running"}

    for health_path in ("/health", "/api/health"):
        h_resp = await client.get(health_path)
        assert h_resp.status_code == 200
        assert h_resp.json()["status"] == "ok"


@pytest.mark.asyncio
async def test_get_providers_empty_on_clean_db(client: AsyncClient):
    resp = await client.get("/api/providers")
    assert resp.status_code == 200
    assert resp.json() == []


@pytest.mark.asyncio
async def test_provider_crud_and_activation(client: AsyncClient):
    # 1. Create first provider (should become active automatically)
    resp1 = await client.post(
        "/api/providers",
        json={
            "name": "Local Ollama",
            "provider_type": "ollama",
            "default_model": "qwen2.5:1.5b",
            "base_url": "http://localhost:11434",
        },
    )
    assert resp1.status_code == 200
    p1 = resp1.json()
    assert p1["name"] == "Local Ollama"
    assert p1["is_active"] is True
    assert "api_key" not in p1

    # 2. Create second provider (should NOT be active by default)
    resp2 = await client.post(
        "/api/providers",
        json={
            "name": "Cloud OpenAI",
            "provider_type": "openai_compatible",
            "default_model": "gpt-4o",
            "api_key": "sk-secret123",
        },
    )
    assert resp2.status_code == 200
    p2 = resp2.json()
    assert p2["is_active"] is False
    assert "api_key" not in p2

    # 3. List providers and verify ordering and exclusion of api_key
    list_resp = await client.get("/api/providers")
    assert list_resp.status_code == 200
    providers = list_resp.json()
    assert len(providers) == 2
    for p in providers:
        assert "api_key" not in p

    # 4. Set second provider as active
    active_resp = await client.put(f"/api/providers/{p2['id']}/active")
    assert active_resp.status_code == 200
    assert active_resp.json() == {"status": "success"}

    # 5. Verify states have toggled
    list_resp_2 = await client.get("/api/providers")
    providers_2 = {p["id"]: p for p in list_resp_2.json()}
    assert providers_2[p1["id"]]["is_active"] is False
    assert providers_2[p2["id"]]["is_active"] is True

    # 6. Delete first provider
    del_resp = await client.delete(f"/api/providers/{p1['id']}")
    assert del_resp.status_code == 200
    assert del_resp.json() == {"status": "success"}

    # 7. Confirm deletion
    list_resp_3 = await client.get("/api/providers")
    remaining_ids = [p["id"] for p in list_resp_3.json()]
    assert p1["id"] not in remaining_ids
    assert p2["id"] in remaining_ids


@pytest.mark.asyncio
async def test_provider_validation_failure(client: AsyncClient):
    # Missing required fields
    resp = await client.post("/api/providers", json={})
    assert resp.status_code == 422


@pytest.mark.asyncio
async def test_provider_not_found(client: AsyncClient):
    resp_act = await client.put("/api/providers/non-existent-id/active")
    assert resp_act.status_code == 404

    resp_del = await client.delete("/api/providers/non-existent-id")
    assert resp_del.status_code == 404

    resp_test = await client.post("/api/providers/non-existent-id/test")
    assert resp_test.status_code == 404


@pytest.mark.asyncio
async def test_delete_active_provider_promotes_remaining(client: AsyncClient):
    r1 = await client.post(
        "/api/providers",
        json={
            "name": "First",
            "provider_type": "ollama",
            "default_model": "qwen3:8b",
            "base_url": "http://localhost:11434",
        },
    )
    r2 = await client.post(
        "/api/providers",
        json={
            "name": "Second",
            "provider_type": "ollama",
            "default_model": "llama3",
            "base_url": "http://localhost:11434",
        },
    )
    p1 = r1.json()
    p2 = r2.json()
    assert p1["is_active"] is True
    assert p2["is_active"] is False

    # Delete the active provider p1; p2 should become active automatically
    del_resp = await client.delete(f"/api/providers/{p1['id']}")
    assert del_resp.status_code == 200

    remaining = (await client.get("/api/providers")).json()
    assert len(remaining) == 1
    assert remaining[0]["id"] == p2["id"]
    assert remaining[0]["is_active"] is True


@pytest.mark.asyncio
async def test_provider_connection_validation_diagnostics(client: AsyncClient):
    from unittest.mock import AsyncMock, MagicMock, patch
    import httpx

    create_resp = await client.post(
        "/api/providers",
        json={
            "name": "Local Ollama",
            "provider_type": "ollama",
            "default_model": "qwen3:8b",
            "base_url": "http://localhost:11434",
        },
    )
    provider_id = create_resp.json()["id"]

    # 1. Healthy connection with matching model
    mock_ok_resp = MagicMock()
    mock_ok_resp.status_code = 200
    mock_ok_resp.json.return_value = {"models": [{"name": "qwen3:8b"}]}
    mock_http_client = AsyncMock()
    mock_http_client.get.return_value = mock_ok_resp

    with patch("httpx.AsyncClient", return_value=mock_http_client) as mock_cls:
        mock_cls.return_value.__aenter__.return_value = mock_http_client
        test_resp = await client.post(f"/api/providers/{provider_id}/test")
        assert test_resp.status_code == 200
        body = test_resp.json()
        assert body["status"] == "ok"
        assert body["connected"] is True
        assert body["model_available"] is True
        assert body["error_type"] is None

    # 2. Connected but model unavailable
    mock_missing_resp = MagicMock()
    mock_missing_resp.status_code = 200
    mock_missing_resp.json.return_value = {"models": [{"name": "nomic-embed-text:latest"}]}
    mock_http_client.get.return_value = mock_missing_resp

    with patch("httpx.AsyncClient", return_value=mock_http_client) as mock_cls:
        mock_cls.return_value.__aenter__.return_value = mock_http_client
        test_resp = await client.post(f"/api/providers/{provider_id}/test")
        body = test_resp.json()
        assert body["status"] == "error"
        assert body["connected"] is True
        assert body["model_available"] is False
        assert body["error_type"] == "model_unavailable"

    # 3. Timeout error
    mock_http_client.get.side_effect = httpx.ReadTimeout("Timed out")
    with patch("httpx.AsyncClient", return_value=mock_http_client) as mock_cls:
        mock_cls.return_value.__aenter__.return_value = mock_http_client
        test_resp = await client.post(f"/api/providers/{provider_id}/test")
        body = test_resp.json()
        assert body["status"] == "error"
        assert body["connected"] is False
        assert body["error_type"] == "timeout"

    # 4. Malformed response
    mock_malformed_resp = MagicMock()
    mock_malformed_resp.status_code = 200
    mock_malformed_resp.json.return_value = {"unexpected": "shape"}
    mock_http_client.get.side_effect = None
    mock_http_client.get.return_value = mock_malformed_resp
    with patch("httpx.AsyncClient", return_value=mock_http_client) as mock_cls:
        mock_cls.return_value.__aenter__.return_value = mock_http_client
        test_resp = await client.post(f"/api/providers/{provider_id}/test")
        body = test_resp.json()
        assert body["status"] == "error"
        assert body["error_type"] == "malformed_response"
