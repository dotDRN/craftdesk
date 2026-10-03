import pytest
import pytest_asyncio
from httpx import AsyncClient, ASGITransport
from app.main import app
from database.database import init_db

@pytest_asyncio.fixture(autouse=True)
async def setup_db():
    await init_db()

@pytest.mark.asyncio
async def test_provider_crud():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Create first provider (should become active)
        resp1 = await client.post("/api/providers", json={
            "name": "Local Ollama",
            "provider_type": "ollama",
            "default_model": "qwen2.5:1.5b",
            "base_url": "http://localhost:11434"
        })
        assert resp1.status_code == 200
        p1 = resp1.json()
        assert p1["name"] == "Local Ollama"
        assert p1["is_active"] is True
        assert "api_key" not in p1

        # 2. Create second provider (should NOT be active)
        resp2 = await client.post("/api/providers", json={
            "name": "Cloud OpenAI",
            "provider_type": "openai_compatible",
            "default_model": "gpt-4o",
            "api_key": "sk-secret123"
        })
        assert resp2.status_code == 200
        p2 = resp2.json()
        assert p2["is_active"] is False

        # 3. List providers and verify API keys are hidden
        list_resp = await client.get("/api/providers")
        assert list_resp.status_code == 200
        providers = list_resp.json()
        assert len(providers) >= 2
        for p in providers:
            assert "api_key" not in p

        # 4. Set second provider as active
        active_resp = await client.put(f"/api/providers/{p2['id']}/active")
        assert active_resp.status_code == 200

        # 5. Verify states
        list_resp_2 = await client.get("/api/providers")
        providers_2 = list_resp_2.json()
        for p in providers_2:
            if p["id"] == p1["id"]:
                assert p["is_active"] is False
            elif p["id"] == p2["id"]:
                assert p["is_active"] is True
