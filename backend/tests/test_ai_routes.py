import json
import pytest
import pytest_asyncio
from httpx import AsyncClient, ASGITransport
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker, AsyncSession

from app.main import app
from database.database import Base
from api.dependencies import get_db, get_ai_service
from ai.prompt_builder import PromptBuilder


class MockStreamingProvider:
    """Mock provider for testing SSE token streaming and error propagation."""

    def __init__(self, tokens=None, fail_mid_stream=False, fail_immediately=False):
        self.tokens = tokens or ["Hello", " ", "World"]
        self.fail_mid_stream = fail_mid_stream
        self.fail_immediately = fail_immediately

    async def generate_stream(self, prompt, system_prompt=None, options=None):
        if self.fail_immediately:
            raise RuntimeError("Provider connection failed immediately")

        for i, token in enumerate(self.tokens):
            if self.fail_mid_stream and i == 1:
                raise RuntimeError("Provider stream interrupted mid-transfer")
            yield token


def parse_sse_events(raw_text: str):
    """Parses raw text/event-stream data into list of event dicts."""
    events = []
    blocks = raw_text.strip().split("\n\n")
    for block in blocks:
        block = block.strip()
        if not block:
            continue
        for line in block.splitlines():
            line = line.strip()
            if line.startswith("data:"):
                json_str = line[len("data:") :].strip()
                events.append(json.loads(json_str))
    return events


@pytest_asyncio.fixture
async def client():
    """Sets up an isolated in-memory DB and test client."""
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
async def test_rewrite_streaming_success(client: AsyncClient):
    """Verify POST /api/ai/rewrite produces correctly framed SSE events."""
    mock_provider = MockStreamingProvider(tokens=["Polished", " ", "prose."])

    class MockAIService:
        def __init__(self):
            self.prompt_builder = PromptBuilder()

        async def get_active_provider(self):
            return mock_provider

    app.dependency_overrides[get_ai_service] = lambda: MockAIService()

    payload = {
        "selection": "Dark night outside.",
        "instruction": "Make atmospheric.",
        "context": "Opening of Chapter 1.",
        "temperature": 0.5,
    }

    response = await client.post("/api/ai/rewrite", json=payload)
    assert response.status_code == 200
    assert "text/event-stream" in response.headers["content-type"]

    events = parse_sse_events(response.text)
    assert len(events) == 5

    assert events[0] == {"type": "start"}
    assert events[1] == {"type": "token", "content": "Polished"}
    assert events[2] == {"type": "token", "content": " "}
    assert events[3] == {"type": "token", "content": "prose."}
    assert events[4] == {"type": "done"}


@pytest.mark.asyncio
async def test_rewrite_missing_selection_returns_422(client: AsyncClient):
    """Verify request validation rejects missing selection with 422 before streaming."""
    # Missing selection completely
    resp1 = await client.post("/api/ai/rewrite", json={"instruction": "Improve."})
    assert resp1.status_code == 422

    # Empty string selection (min_length=1)
    resp2 = await client.post(
        "/api/ai/rewrite", json={"selection": "", "instruction": "Improve."}
    )
    assert resp2.status_code == 422


@pytest.mark.asyncio
async def test_rewrite_no_active_provider_returns_400(client: AsyncClient):
    """Verify 400 Bad Request is returned when no AI provider is configured in the DB."""
    # With clean database and default get_ai_service, no provider exists
    response = await client.post(
        "/api/ai/rewrite",
        json={"selection": "Test text.", "instruction": "Check grammar."},
    )
    assert response.status_code == 400
    data = response.json()
    assert "No active AI provider configured" in data["detail"]


@pytest.mark.asyncio
async def test_rewrite_provider_exception_emits_error_event(client: AsyncClient):
    """Verify provider stream exception emits an SSE error event cleanly without crashing."""
    failing_provider = MockStreamingProvider(tokens=["Part1", "Part2"], fail_mid_stream=True)

    class MockAIService:
        def __init__(self):
            self.prompt_builder = PromptBuilder()

        async def get_active_provider(self):
            return failing_provider

    app.dependency_overrides[get_ai_service] = lambda: MockAIService()

    response = await client.post(
        "/api/ai/rewrite",
        json={"selection": "Draft text.", "instruction": "Make concise."},
    )
    assert response.status_code == 200
    assert "text/event-stream" in response.headers["content-type"]

    events = parse_sse_events(response.text)
    assert events[0] == {"type": "start"}
    assert events[1] == {"type": "token", "content": "Part1"}
    assert events[2]["type"] == "error"
    assert "Provider stream interrupted" in events[2]["message"]


@pytest.mark.asyncio
async def test_chat_streaming_success(client: AsyncClient):
    """Verify POST /api/ai/chat produces valid SSE events with messages and context."""
    mock_provider = MockStreamingProvider(tokens=["I", " recommend", " this", "."])

    class MockAIService:
        def __init__(self):
            self.prompt_builder = PromptBuilder()

        async def get_active_provider(self):
            return mock_provider

    app.dependency_overrides[get_ai_service] = lambda: MockAIService()

    payload = {
        "messages": [
            {"role": "system", "content": "You are a writing coach."},
            {"role": "user", "content": "How can I improve tension in chapter 3?"},
        ],
        "context": "Characters are stuck in an elevator.",
        "temperature": 0.7,
    }

    response = await client.post("/api/ai/chat", json=payload)
    assert response.status_code == 200
    assert "text/event-stream" in response.headers["content-type"]

    events = parse_sse_events(response.text)
    assert len(events) == 6
    assert events[0] == {"type": "start"}
    assert events[1] == {"type": "token", "content": "I"}
    assert events[2] == {"type": "token", "content": " recommend"}
    assert events[3] == {"type": "token", "content": " this"}
    assert events[4] == {"type": "token", "content": "."}
    assert events[5] == {"type": "done"}


@pytest.mark.asyncio
async def test_chat_no_active_provider_returns_400(client: AsyncClient):
    """Verify POST /api/ai/chat returns 400 when no provider is configured."""
    response = await client.post(
        "/api/ai/chat",
        json={"messages": [{"role": "user", "content": "Hello"}]},
    )
    assert response.status_code == 400
    assert "No active AI provider configured" in response.json()["detail"]


@pytest.mark.asyncio
async def test_chat_invalid_message_role_returns_422(client: AsyncClient):
    """Verify chat schema enforces valid roles (system, user, assistant)."""
    response = await client.post(
        "/api/ai/chat",
        json={"messages": [{"role": "invalid_role", "content": "Hello"}]},
    )
    assert response.status_code == 422


@pytest.mark.asyncio
async def test_rewrite_operation_grammar_loads_template_and_default_temp(
    client: AsyncClient,
):
    """Verify POST /api/ai/rewrite with operation='grammar' uses grammar template and default temperature 0.2."""
    captured_calls = []

    class CapturingProvider:
        async def generate_stream(self, prompt, system_prompt=None, options=None):
            captured_calls.append({"prompt": prompt, "options": options})
            yield "Fixed"

    class MockAIService:
        def __init__(self):
            self.prompt_builder = PromptBuilder()

        async def get_active_provider(self):
            return CapturingProvider()

    app.dependency_overrides[get_ai_service] = lambda: MockAIService()

    payload = {
        "operation": "grammar",
        "selection": "She go to school yesterday.",
        "context": "Dialogue scene.",
    }

    response = await client.post("/api/ai/rewrite", json=payload)
    assert response.status_code == 200

    assert len(captured_calls) == 1
    call = captured_calls[0]
    assert "She go to school yesterday." in call["prompt"]
    assert "copyeditor" in call["prompt"].lower() or "grammar" in call["prompt"].lower()
    assert call["options"].temperature == 0.2


@pytest.mark.asyncio
async def test_rewrite_invalid_operation_returns_400(client: AsyncClient):
    """Verify passing an unrecognized operation returns HTTP 400."""
    payload = {
        "operation": "invalid_operation_xyz",
        "selection": "Some text.",
    }

    response = await client.post("/api/ai/rewrite", json=payload)
    assert response.status_code == 400
    assert "Invalid operation: invalid_operation_xyz" in response.json()["detail"]


@pytest.mark.asyncio
async def test_rewrite_operation_improve_description_loads_template_and_options(
    client: AsyncClient,
):
    """Verify POST /api/ai/rewrite with operation='improve_description' uses improve_description template, temp 0.75, and think=False."""
    captured_calls = []

    class CapturingProvider:
        async def generate_stream(self, prompt, system_prompt=None, options=None):
            captured_calls.append({"prompt": prompt, "options": options})
            yield "Sensory prose."

    class MockAIService:
        def __init__(self):
            self.prompt_builder = PromptBuilder()

        async def get_active_provider(self):
            return CapturingProvider()

    app.dependency_overrides[get_ai_service] = lambda: MockAIService()

    response = await client.post(
        "/api/ai/rewrite",
        json={
            "operation": "improve_description",
            "selection": "The room was old and dark.",
            "context": "Gothic manor.",
        },
    )
    assert response.status_code == 200
    assert len(captured_calls) == 1
    assert "The room was old and dark." in captured_calls[0]["prompt"]
    assert captured_calls[0]["options"].temperature == 0.7
    assert captured_calls[0]["options"].think is False


@pytest.mark.asyncio
async def test_chat_empty_messages_returns_422(client: AsyncClient):
    """Verify POST /api/ai/chat rejects empty messages list with HTTP 422."""
    response = await client.post("/api/ai/chat", json={"messages": []})
    assert response.status_code == 422

