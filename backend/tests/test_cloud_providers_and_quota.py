import json
import time
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from ai.providers.anthropic_provider import AnthropicProvider
from ai.providers.exceptions import (
    AIProviderCreditsExhaustedError,
    AIProviderRateLimitError,
    AllModelsExhaustedError,
)
from ai.providers.gemini_provider import GeminiProvider
from ai.providers.openai_provider import OpenAICompatibleProvider
from ai.providers.options import AIRequestOptions
from api.dependencies import get_db
from app.main import app
from database.database import AIProvider, Base
from repositories.provider_repository import ProviderRepository
from retrieval.abstract_worker import abstract_worker
from services.agent_session_service import agent_session_service
from services.ai_service import AIService
from services.quota_service import quota_service


def _parse_sse(raw: str):
    out = []
    for block in raw.split("\n\n"):
        for line in block.splitlines():
            if line.startswith("data: "):
                out.append(json.loads(line[6:]))
    return out


@pytest_asyncio.fixture
async def test_db_session():
    engine = create_async_engine("sqlite+aiosqlite:///:memory:", echo=False)
    sessionmaker = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    async with sessionmaker() as session:
        yield session
    await engine.dispose()


@pytest_asyncio.fixture
async def api_client():
    engine = create_async_engine("sqlite+aiosqlite:///:memory:", echo=False)
    sessionmaker = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    async def override_get_db():
        async with sessionmaker() as session:
            try:
                yield session
                await session.commit()
            except Exception:
                await session.rollback()
                raise

    app.dependency_overrides[get_db] = override_get_db
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac, sessionmaker

    app.dependency_overrides.clear()
    await engine.dispose()


class _MockStreamResponse:
    def __init__(self, status_code: int, lines: list[str], headers=None, body_text: str = ""):
        self.status_code = status_code
        self._lines = lines
        self.headers = headers or {}
        self._body_text = body_text

    async def aread(self) -> bytes:
        return self._body_text.encode("utf-8")

    async def aiter_lines(self):
        for line in self._lines:
            yield line

    def raise_for_status(self):
        return None

    async def aclose(self):
        return None

    async def __aenter__(self):
        return self

    async def __aexit__(self, exc_type, exc, tb):
        return False


# ---------------------------------------------------------------------------
# 1. AnthropicProvider tests
# ---------------------------------------------------------------------------


def test_anthropic_message_and_tool_translation():
    provider = AnthropicProvider(
        base_url="https://api.anthropic.com",
        api_key="sk-ant-test",
        model="claude-sonnet-4-20250514",
    )
    long_sys = "System rule " * 120  # >= 1024 chars -> cache_control
    messages = [
        {"role": "system", "content": long_sys},
        {"role": "user", "content": "Check my files"},
        {
            "role": "assistant",
            "content": "Checking now.",
            "tool_calls": [
                {
                    "id": "call_1",
                    "type": "function",
                    "function": {"name": "list_files", "arguments": '{"dir":"."}'},
                },
                {
                    "id": "call_2",
                    "type": "function",
                    "function": {"name": "read_file", "arguments": '{"path":"a.md"}'},
                },
            ],
        },
        {"role": "tool", "tool_call_id": "call_1", "name": "list_files", "content": "['a.md']"},
        {"role": "tool", "tool_call_id": "call_2", "name": "read_file", "content": "Hello"},
    ]
    tools = [
        {
            "type": "function",
            "function": {
                "name": "list_files",
                "description": "List files",
                "parameters": {"type": "object", "properties": {"dir": {"type": "string"}}},
            },
        }
    ]
    payload = provider._build_payload(
        messages,
        options=AIRequestOptions(temperature=0.3, tools=tools),
        stream=True,
    )
    assert payload["system"][0]["cache_control"] == {"type": "ephemeral"}
    assert payload["max_tokens"] == 4096
    assert payload["tools"][0]["input_schema"]["type"] == "object"
    # Consecutive tool results must merge into a single user message
    assert payload["messages"][-1]["role"] == "user"
    assert len(payload["messages"][-1]["content"]) == 2
    assert payload["messages"][-1]["content"][0]["type"] == "tool_result"


@pytest.mark.asyncio
async def test_anthropic_streaming_tools_usage_and_headers():
    provider = AnthropicProvider(
        base_url="https://api.anthropic.com",
        api_key="sk-ant-test",
        model="claude-sonnet-4-20250514",
    )
    sse_lines = [
        'data: {"type":"message_start","message":{"usage":{"input_tokens":120}}}',
        'data: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}',
        'data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Working"}}',
        'data: {"type":"content_block_stop","index":0}',
        'data: {"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"tu_1","name":"insert_blocks"}}',
        'data: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"{\\"text\\":"}}',
        'data: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"\\"Hi\\"}"}}',
        'data: {"type":"content_block_stop","index":1}',
        'data: {"type":"message_delta","usage":{"output_tokens":45}}',
        'data: {"type":"message_stop"}',
    ]
    headers = {
        "anthropic-ratelimit-requests-limit": "50",
        "anthropic-ratelimit-requests-remaining": "49",
        "anthropic-ratelimit-input-tokens-limit": "40000",
        "anthropic-ratelimit-input-tokens-remaining": "39000",
    }
    mock_resp = _MockStreamResponse(200, sse_lines, headers=headers)
    mock_client = MagicMock()
    mock_client.stream.return_value = mock_resp

    with patch("httpx.AsyncClient") as cls_mock:
        cls_mock.return_value.__aenter__.return_value = mock_client
        events = [
            ev
            async for ev in provider.chat_with_tools_stream(
                [{"role": "user", "content": "Edit"}], []
            )
        ]

    assert events[0].type == "text" and events[0].text == "Working"
    assert events[1].type == "tool_call" and events[1].tool_name == "insert_blocks"
    assert events[1].arguments == {"text": "Hi"}
    assert events[2].type == "usage" and events[2].prompt_tokens == 120
    assert provider.last_rate_limits["rpm_remaining"] == 49


@pytest.mark.asyncio
async def test_anthropic_error_classification():
    provider = AnthropicProvider(
        base_url="https://api.anthropic.com",
        api_key="sk-ant-test",
        model="claude-sonnet-4-20250514",
    )
    low_credit = MagicMock(
        status_code=400,
        text='{"type":"error","error":{"type":"invalid_request_error","message":"Your credit balance is too low to access the Anthropic API."}}',
        headers={},
    )
    mock_client = AsyncMock()
    mock_client.post.return_value = low_credit

    with patch("httpx.AsyncClient") as cls_mock:
        cls_mock.return_value.__aenter__.return_value = mock_client
        with pytest.raises(AIProviderCreditsExhaustedError):
            await provider.chat([{"role": "user", "content": "Hi"}])

    rl_resp = MagicMock(
        status_code=429,
        text='{"type":"error","error":{"type":"rate_limit_error","message":"Too many requests"}}',
        headers={"retry-after": "12"},
    )
    mock_client.post.return_value = rl_resp
    with patch("httpx.AsyncClient") as cls_mock:
        cls_mock.return_value.__aenter__.return_value = mock_client
        with pytest.raises(AIProviderRateLimitError) as exc_info:
            await provider.chat([{"role": "user", "content": "Hi"}])
        assert exc_info.value.retry_after_seconds == 12.0


# ---------------------------------------------------------------------------
# 2. GeminiProvider tests
# ---------------------------------------------------------------------------


def test_gemini_payload_and_schema_sanitization():
    provider = GeminiProvider(
        base_url="https://generativelanguage.googleapis.com",
        api_key="AIzaTest",
        model="models/gemini-2.5-flash",
    )
    assert provider.model == "gemini-2.5-flash"
    assert provider.headers["x-goog-api-key"] == "AIzaTest"

    payload = provider._build_payload(
        [
            {"role": "system", "content": "Be concise."},
            {"role": "user", "content": "Write scene"},
        ],
        options=AIRequestOptions(
            temperature=0.4,
            max_tokens=512,
            tools=[
                {
                    "type": "function",
                    "function": {
                        "name": "save_note",
                        "description": "Save a note",
                        "parameters": {
                            "$schema": "http://json-schema.org/draft-07/schema#",
                            "type": "object",
                            "additionalProperties": False,
                            "properties": {"title": {"type": "string", "default": "Untitled"}},
                        },
                    },
                }
            ],
        ),
    )
    assert payload["systemInstruction"]["parts"][0]["text"] == "Be concise."
    decl_params = payload["tools"][0]["functionDeclarations"][0]["parameters"]
    assert "$schema" not in decl_params
    assert "additionalProperties" not in decl_params
    assert "default" not in decl_params["properties"]["title"]


@pytest.mark.asyncio
async def test_gemini_streaming_and_429_retry_info():
    provider = GeminiProvider(
        base_url="https://generativelanguage.googleapis.com",
        api_key="AIzaTest",
        model="gemini-2.5-flash",
    )
    sse_lines = [
        'data: {"candidates":[{"content":{"parts":[{"text":"Starlight"}]}}],"usageMetadata":{"promptTokenCount":50,"candidatesTokenCount":10}}',
        'data: {"candidates":[{"content":{"parts":[{"functionCall":{"name":"read_file","args":{"path":"ch1.md"}}}]}}],"usageMetadata":{"promptTokenCount":50,"candidatesTokenCount":25}}',
    ]
    mock_resp = _MockStreamResponse(200, sse_lines)
    mock_client = MagicMock()
    mock_client.stream.return_value = mock_resp

    with patch("httpx.AsyncClient") as cls_mock:
        cls_mock.return_value.__aenter__.return_value = mock_client
        events = [
            ev
            async for ev in provider.chat_with_tools_stream(
                [{"role": "user", "content": "Read"}], []
            )
        ]
    assert events[0].type == "text" and events[0].text == "Starlight"
    assert events[1].type == "tool_call" and events[1].tool_name == "read_file"
    assert events[2].type == "usage" and events[2].completion_tokens == 25

    # Test 429 RPM RetryInfo vs RPD QuotaFailure
    rpm_body = json.dumps(
        {
            "error": {
                "code": 429,
                "status": "RESOURCE_EXHAUSTED",
                "message": "Quota exceeded",
                "details": [
                    {"@type": "type.googleapis.com/google.rpc.RetryInfo", "retryDelay": "16s"},
                    {
                        "@type": "type.googleapis.com/google.rpc.QuotaFailure",
                        "violations": [{"quotaId": "GenerateRequestsPerMinutePerProject"}],
                    },
                ],
            }
        }
    )
    with pytest.raises(AIProviderRateLimitError) as rpm_exc:
        provider._raise_for_http_error_payload(429, rpm_body)
    assert rpm_exc.value.scope == "rpm"
    assert rpm_exc.value.retry_after_seconds == 16.0

    rpd_body = json.dumps(
        {
            "error": {
                "code": 429,
                "status": "RESOURCE_EXHAUSTED",
                "message": "Daily quota exceeded",
                "details": [
                    {
                        "@type": "type.googleapis.com/google.rpc.QuotaFailure",
                        "violations": [{"quotaId": "GenerateRequestsPerDayPerProject"}],
                    }
                ],
            }
        }
    )
    with pytest.raises(AIProviderRateLimitError) as rpd_exc:
        provider._raise_for_http_error_payload(429, rpd_body)
    assert rpd_exc.value.scope == "rpd"
    assert rpd_exc.value.reset_at > time.time()


# ---------------------------------------------------------------------------
# 3. OpenAI reasoning payload, headers, and OpenRouter key info
# ---------------------------------------------------------------------------


def test_openai_reasoning_payload_and_headers():
    provider = OpenAICompatibleProvider(
        base_url="https://api.openai.com/v1",
        api_key="sk-test",
        model="o3",
    )
    payload = provider._build_chat_payload(
        [{"role": "user", "content": "Reason"}],
        options=AIRequestOptions(temperature=0.5, top_p=0.9, max_tokens=2048),
    )
    assert "max_completion_tokens" in payload and payload["max_completion_tokens"] == 2048
    assert "max_tokens" not in payload
    assert "temperature" not in payload
    assert "top_p" not in payload

    rl = provider._capture_rate_limits(
        {
            "x-ratelimit-limit-requests": "500",
            "x-ratelimit-remaining-requests": "400",
            "x-ratelimit-reset-requests": "12s",
        }
    )
    assert rl is not None and rl["rpm_remaining"] == 400
    assert rl["retry_after_seconds"] == 12.0

    with pytest.raises(AIProviderCreditsExhaustedError):
        provider._raise_for_http_error_payload(
            429,
            '{"error":{"code":"insufficient_quota","message":"You exceeded your current quota"}}',
            {},
        )


@pytest.mark.asyncio
async def test_openrouter_key_info_parsing():
    provider = OpenAICompatibleProvider(
        base_url="https://openrouter.ai/api/v1",
        api_key="sk-or-test",
        model="anthropic/claude-sonnet-4",
    )
    mock_resp = MagicMock(status_code=200)
    mock_resp.json.return_value = {
        "data": {"limit": 10.0, "limit_remaining": 6.5, "usage_daily": 1.2}
    }
    mock_client = AsyncMock()
    mock_client.get.return_value = mock_resp

    with patch("httpx.AsyncClient") as cls_mock:
        cls_mock.return_value.__aenter__.return_value = mock_client
        info = await provider.fetch_openrouter_key_info()
    assert info is not None
    assert info["limit"] == 10.0
    assert info["limit_remaining"] == 6.5


# ---------------------------------------------------------------------------
# 4. QuotaService, Failover Chain & AbstractWorker reserve guard
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_quota_budget_cooldown_recovery_and_candidate_chain(test_db_session: AsyncSession):
    repo = ProviderRepository(test_db_session)
    cloud_primary = await repo.create(
        name="Claude",
        provider_type="anthropic",
        default_model="claude-sonnet-4-20250514",
        api_key="sk-ant-12345678",
        budget_type="requests",
        budget_limit=2.0,
        budget_period="daily",
    )
    local_backup = await repo.create(
        name="Local Ollama",
        provider_type="ollama",
        default_model="qwen3:8b",
        base_url="http://localhost:11434",
    )
    await test_db_session.commit()

    # Record 2 requests -> hits budget_limit=2 -> budget_reached (0%)
    await quota_service.record_usage(
        test_db_session,
        provider=cloud_primary,
        model="claude-sonnet-4-20250514",
        surface="chat",
        prompt_tokens=500,
        completion_tokens=200,
    )
    await quota_service.record_usage(
        test_db_session,
        provider=cloud_primary,
        model="claude-sonnet-4-20250514",
        surface="chat",
        prompt_tokens=500,
        completion_tokens=200,
    )
    await test_db_session.commit()

    status = await quota_service.compute_model_quota_status(
        test_db_session, cloud_primary, {"id": "claude-sonnet-4-20250514"}
    )
    assert status["status"] == "budget_reached"
    assert status["remaining_percent"] == 0.0

    # Candidate chain skips exhausted cloud and routes to local backup!
    ai_svc = AIService(repo)
    candidates = await ai_svc.resolve_candidate_chain(
        test_db_session,
        requested_provider_id=cloud_primary.id,
        requested_model="claude-sonnet-4-20250514",
        surface="chat",
    )
    assert len(candidates) == 1
    assert candidates[0].config.id == local_backup.id
    assert candidates[0].is_fallback is True

    # Decoupled embedding function works even when primary is cloud
    embed_fn = await ai_svc.get_embedding_fn()
    assert embed_fn is not None

    # Utility reserve guard skips cloud utility model when < 15% remaining
    await repo.set_utility(cloud_primary.id)
    await test_db_session.commit()
    util_prov = await ai_svc.get_utility_provider_if_quota_allows(
        session=test_db_session, min_cloud_reserve_pct=15.0
    )
    assert util_prov is None


@pytest.mark.asyncio
async def test_expired_cooldown_recovers_and_all_exhausted_raises(test_db_session: AsyncSession):
    repo = ProviderRepository(test_db_session)
    p = await repo.create(
        name="Gemini",
        provider_type="gemini",
        default_model="gemini-2.5-flash",
        api_key="AIza12345678",
    )
    await test_db_session.commit()

    # Cooldown in the past auto-recovers
    await quota_service.record_rate_limit(
        test_db_session,
        provider_id=p.id,
        model="gemini-2.5-flash",
        reset_at=time.time() - 5.0,
    )
    await test_db_session.commit()
    st = await quota_service.compute_model_quota_status(
        test_db_session, p, {"id": "gemini-2.5-flash"}
    )
    assert st["status"] == "available"

    # Active cooldown in the future exhausts the only model
    await quota_service.record_rate_limit(
        test_db_session,
        provider_id=p.id,
        model="gemini-2.5-flash",
        reset_at=time.time() + 120.0,
    )
    await test_db_session.commit()

    ai_svc = AIService(repo)
    with pytest.raises(AllModelsExhaustedError) as exc_info:
        await ai_svc.resolve_candidate_chain(
            test_db_session,
            requested_provider_id=p.id,
            requested_model="gemini-2.5-flash",
        )
    assert exc_info.value.next_reset_at is not None


# ---------------------------------------------------------------------------
# 5. End-to-End API Routes: API Key Masking, Multi-Model Routing, Failover & 429
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_provider_api_key_masking_and_concurrent_route_failover(api_client):
    client, sessionmaker = api_client

    r1 = await client.post(
        "/api/providers",
        json={
            "name": "Anthropic",
            "provider_type": "anthropic",
            "default_model": "claude-sonnet-4-20250514",
            "api_key": "sk-ant-secret9876",
            "enabled_models": [
                {"id": "claude-sonnet-4-20250514", "label": "Claude Sonnet 4"},
                {"id": "claude-3-5-haiku-latest", "label": "Claude 3.5 Haiku"},
            ],
        },
    )
    assert r1.status_code == 200
    p1 = r1.json()
    assert "api_key" not in p1
    assert p1["has_api_key"] is True
    assert p1["api_key_hint"] == "sk-...9876"
    assert len(p1["enabled_models"]) == 2

    r2 = await client.post(
        "/api/providers",
        json={
            "name": "OpenAI",
            "provider_type": "openai",
            "default_model": "gpt-4.1",
            "api_key": "sk-proj-abcd1234",
        },
    )
    assert r2.status_code == 200
    p2 = r2.json()

    # Configure explicit fallback_chain so haiku fails over directly to OpenAI gpt-4.1
    rp_resp = await client.put(
        "/api/providers/routing-preferences",
        json={
            "fallback_mode": "auto",
            "fallback_chain": [{"provider_id": p2["id"], "model": "gpt-4.1"}],
        },
    )
    assert rp_resp.status_code == 200

    # Check quota-status endpoint
    qs_resp = await client.get("/api/providers/quota-status")
    assert qs_resp.status_code == 200
    qs_data = qs_resp.json()
    assert qs_data["has_any_available"] is True
    assert len(qs_data["models"]) == 3

    # Stream /api/ai/chat targeting p1/haiku; simulate 429 rate limit -> automatic failover to p2/gpt-4.1!
    async def mock_anthropic_fail(*args, **kwargs):
        raise AIProviderRateLimitError("RPM exceeded", retry_after_seconds=45.0, scope="rpm")
        yield  # pragma: no cover

    async def mock_openai_ok(*args, **kwargs):
        yield "Recovered "
        yield "from GPT-4.1"

    with (
        patch.object(AnthropicProvider, "chat_stream", side_effect=mock_anthropic_fail),
        patch.object(OpenAICompatibleProvider, "chat_stream", side_effect=mock_openai_ok),
    ):
        chat_resp = await client.post(
            "/api/ai/chat",
            json={
                "provider_id": p1["id"],
                "model": "claude-3-5-haiku-latest",
                "messages": [{"role": "user", "content": "Brainstorm ideas"}],
            },
        )
    assert chat_resp.status_code == 200
    events = _parse_sse(chat_resp.text)
    types = [e["type"] for e in events]
    assert "model_switched" in types
    assert "quota_update" in types
    switched = next(e for e in events if e["type"] == "model_switched")
    assert switched["from_model"] == "claude-3-5-haiku-latest"
    assert switched["to_model"] == "gpt-4.1"
    done = next(e for e in events if e["type"] == "done")
    assert done["model"] == "gpt-4.1"

    # Now mark remaining models as credits_exhausted -> verify /api/ai/chat returns HTTP 429 all_models_exhausted
    async with sessionmaker() as s:
        repo = ProviderRepository(s)
        prov1 = await repo.get_by_id(p1["id"])
        prov2 = await repo.get_by_id(p2["id"])
        await quota_service.record_credits_exhausted(
            s, provider=prov1, model="claude-sonnet-4-20250514"
        )
        await quota_service.record_credits_exhausted(
            s, provider=prov2, model="gpt-4.1"
        )
        await s.commit()

    locked_resp = await client.post(
        "/api/ai/chat",
        json={"messages": [{"role": "user", "content": "Hello"}]},
    )
    assert locked_resp.status_code == 429
    assert locked_resp.json()["detail"]["code"] == "all_models_exhausted"


@pytest.mark.asyncio
async def test_agent_session_pins_provider_and_model():
    sess = agent_session_service.create_session(
        messages=[{"role": "user", "content": "Edit"}],
        tool_categories=["editor_write"],
        excluded_domains=[],
        project_id="proj-1",
        conversation_id=None,
        active_doc_path="ch1.md",
        original_prompt="Edit",
        provider_id="prov-bar",
        model="claude-sonnet-4-20250514",
    )
    fetched = agent_session_service.get_session(sess.run_id)
    assert fetched is not None
    assert fetched.provider_id == "prov-bar"
    assert fetched.model == "claude-sonnet-4-20250514"
    agent_session_service.delete_session(sess.run_id)
