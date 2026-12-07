import json
import pytest
import pytest_asyncio
from httpx import AsyncClient, ASGITransport
from sqlalchemy import event, text
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker, AsyncSession

from app.main import app
from database.database import Base, FTS5_INITIALIZATION_STATEMENTS
from api.dependencies import get_db, get_ai_service
from ai.prompt_builder import PromptBuilder
from ai.providers.base import ProviderStreamEvent
from ai.providers.exceptions import ToolCallingUnsupportedError
from api.schemas.ai import EditorScopePayload, InteractRequest
from services.orchestrator_service import orchestrator_service


def parse_sse_events(raw_text: str):
    events = []
    for block in raw_text.strip().split("\n\n"):
        block = block.strip()
        if not block:
            continue
        for line in block.splitlines():
            line = line.strip()
            if line.startswith("data:"):
                events.append(json.loads(line[len("data:") :].strip()))
    return events


class ScriptedAgentProvider:
    """Mock provider that yields scripted ProviderStreamEvent sequences per turn."""

    def __init__(self, turns, raise_unsupported_on_tools=False, fallback_outputs=None):
        self.turns = list(turns)
        self.raise_unsupported_on_tools = raise_unsupported_on_tools
        self.fallback_outputs = list(fallback_outputs or [])
        self.tool_calls_received = []
        self.chat_stream_calls = []

    async def chat_with_tools_stream(self, messages, tools, options=None):
        self.tool_calls_received.append({"messages": list(messages), "tools": tools})
        if self.raise_unsupported_on_tools:
            raise ToolCallingUnsupportedError("Model does not support tools")
        events = self.turns.pop(0) if self.turns else []
        for ev in events:
            yield ev

    async def chat_stream(self, messages, options=None):
        self.chat_stream_calls.append({"messages": list(messages)})
        out = self.fallback_outputs.pop(0) if self.fallback_outputs else "Done."
        yield out


@pytest_asyncio.fixture
async def agent_client():
    test_engine = create_async_engine("sqlite+aiosqlite:///:memory:", echo=False)

    @event.listens_for(test_engine.sync_engine, "connect")
    def _set_pragma(dbapi_conn, _):
        cursor = dbapi_conn.cursor()
        cursor.execute("PRAGMA foreign_keys=ON;")
        cursor.close()

    test_sessionmaker = async_sessionmaker(
        test_engine, class_=AsyncSession, expire_on_commit=False
    )

    async with test_engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        for stmt in FTS5_INITIALIZATION_STATEMENTS:
            await conn.execute(text(stmt))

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
async def test_agent_classification_preserves_legacy_edit_without_blocks():
    # Legacy selection rewrite without document_blocks stays in 'edit' capability
    legacy_req = InteractRequest(
        prompt="Rewrite this to sound sharper",
        editor_scope=EditorScopePayload(selected_text="Hello world"),
    )
    assert orchestrator_service.classify(legacy_req).capability_id == "edit"

    # Whole-doc edit/format with document_blocks routes to 'agent'
    doc_req = InteractRequest(
        prompt="Make b0 a heading 1 and tighten paragraph b1",
        editor_scope=EditorScopePayload(
            document_path="Ch1.md",
            document_blocks=[
                {"id": "b0", "type": "paragraph", "markdown": "Title"},
                {"id": "b1", "type": "paragraph", "markdown": "Body text"},
            ],
        ),
    )
    plan = orchestrator_service.classify(doc_req)
    assert plan.capability_id == "agent"
    assert plan.is_agentic is True

    # File management routes to 'agent' even without selection
    file_req = InteractRequest(prompt="Create a new file Chapters/Chapter_02.md")
    assert orchestrator_service.classify(file_req).capability_id == "agent"


@pytest.mark.asyncio
async def test_agent_single_turn_edit_and_confirmation_respects_turbo_mode(agent_client: AsyncClient):
    provider = ScriptedAgentProvider(
        turns=[
            [
                ProviderStreamEvent(type="text", text="Formatted title and deleted draft."),
                ProviderStreamEvent(
                    type="tool_call",
                    tool_call_id="call_fmt",
                    tool_name="format_blocks",
                    arguments={"block_ids": ["b0"], "block_type": "h1"},
                ),
                ProviderStreamEvent(
                    type="tool_call",
                    tool_call_id="call_del",
                    tool_name="delete_file",
                    arguments={"path": "Drafts/old.md"},
                ),
            ],
            [
                ProviderStreamEvent(
                    type="tool_call",
                    tool_call_id="call_del_turbo",
                    tool_name="delete_file",
                    arguments={"path": "Drafts/old.md"},
                ),
            ],
        ]
    )

    class MockAIService:
        prompt_builder = PromptBuilder()

        async def get_active_provider(self):
            return provider

    app.dependency_overrides[get_ai_service] = lambda: MockAIService()

    # 1. Standard permissions -> delete_file requires_confirmation=True
    resp = await agent_client.post(
        "/api/ai/interact",
        json={
            "prompt": "Format b0 as h1 and delete Drafts/old.md",
            "mode": "agent",
            "editor_scope": {
                "document_path": "Chapter1.md",
                "document_blocks": [{"id": "b0", "type": "paragraph", "markdown": "Title"}],
            },
            "permissions": {"turboMode": False, "fileDelete": "ask", "inFileEdits": "auto_apply"},
        },
    )
    assert resp.status_code == 200
    events = parse_sse_events(resp.text)
    tool_events = [e for e in events if e["type"] == "tool_call"]
    assert len(tool_events) == 2
    assert tool_events[0]["tool_name"] == "format_blocks"
    assert tool_events[0]["requires_confirmation"] is False
    assert tool_events[1]["tool_name"] == "delete_file"
    assert tool_events[1]["is_destructive"] is True
    assert tool_events[1]["requires_confirmation"] is True

    # 2. Turbo mode -> delete_file requires_confirmation=False
    resp_turbo = await agent_client.post(
        "/api/ai/interact",
        json={
            "prompt": "Delete Drafts/old.md",
            "mode": "agent",
            "permissions": {"turboMode": True},
        },
    )
    assert resp_turbo.status_code == 200
    events_turbo = parse_sse_events(resp_turbo.text)
    del_ev = next(e for e in events_turbo if e["type"] == "tool_call")
    assert del_ev["requires_confirmation"] is False


@pytest.mark.asyncio
async def test_agent_multi_step_read_then_continue_loop_and_fallback(agent_client: AsyncClient):
    provider = ScriptedAgentProvider(
        turns=[
            # Turn 1: Read file
            [
                ProviderStreamEvent(
                    type="tool_call",
                    tool_call_id="call_read_1",
                    tool_name="read_file",
                    arguments={"path": "Lore/Mara.md"},
                )
            ],
            # Turn 2: After observing Mara.md, edit active document
            [
                ProviderStreamEvent(
                    type="tool_call",
                    tool_call_id="call_edit_1",
                    tool_name="replace_block",
                    arguments={"block_id": "b0", "content_markdown": "Mara adjusted her brass compass."},
                ),
                ProviderStreamEvent(type="text", text="Updated b0 with Mara's brass compass."),
            ],
        ]
    )

    class MockAIService:
        prompt_builder = PromptBuilder()

        async def get_active_provider(self):
            return provider

    app.dependency_overrides[get_ai_service] = lambda: MockAIService()

    # Step 1
    r1 = await agent_client.post(
        "/api/ai/interact",
        json={
            "prompt": "Read Lore/Mara.md and update b0 to mention her item",
            "mode": "agent",
            "editor_scope": {
                "document_path": "Ch1.md",
                "document_blocks": [{"id": "b0", "type": "paragraph", "markdown": "Mara waited."}],
            },
            "permissions": {"maxAgentSteps": 4},
        },
    )
    ev1 = parse_sse_events(r1.text)
    awaiting = next(e for e in ev1 if e["type"] == "awaiting_tool_results")
    run_id = awaiting["run_id"]
    assert awaiting["pending_call_ids"] == ["call_read_1"]

    # Step 2: Client posts read_file observation to /continue
    r2 = await agent_client.post(
        "/api/ai/interact/continue",
        json={
            "run_id": run_id,
            "tool_results": [
                {
                    "call_id": "call_read_1",
                    "tool_name": "read_file",
                    "ok": True,
                    "result": {"content": "Mara always carries a tarnished brass compass."},
                }
            ],
        },
    )
    assert r2.status_code == 200
    ev2 = parse_sse_events(r2.text)
    edit_ev = next(e for e in ev2 if e["type"] == "tool_call")
    assert edit_ev["tool_name"] == "replace_block"
    assert edit_ev["arguments"]["block_id"] == "b0"
    assert any(e["type"] == "done" and not e.get("awaiting_continuation") for e in ev2)

    # Verify fallback mode works seamlessly when native tool calling raises ToolCallingUnsupportedError
    fallback_provider = ScriptedAgentProvider(
        turns=[],
        raise_unsupported_on_tools=True,
        fallback_outputs=[
            '<think>planning</think>\nCreating file now.\n<ai_commands>[{"name":"create_file","arguments":{"path":"Notes/New.md","content_markdown":"# Notes"}}]</ai_commands>'
        ],
    )
    app.dependency_overrides[get_ai_service] = lambda: type(
        "MockFallbackService", (), {"prompt_builder": PromptBuilder(), "get_active_provider": staticmethod(lambda: _ret(fallback_provider))}
    )()

    async def _ret(val):
        return val

    r_fb = await agent_client.post(
        "/api/ai/interact",
        json={"prompt": "Create Notes/New.md", "mode": "agent"},
    )
    assert r_fb.status_code == 200
    ev_fb = parse_sse_events(r_fb.text)
    fb_tool = next(e for e in ev_fb if e["type"] == "tool_call")
    assert fb_tool["tool_name"] == "create_file"
    assert fb_tool["arguments"]["path"] == "Notes/New.md"
    tokens = "".join(e["content"] for e in ev_fb if e["type"] == "token")
    assert "<ai_commands>" not in tokens
    assert "Creating file now." in tokens


@pytest.mark.asyncio
async def test_list_tools_endpoint(agent_client: AsyncClient):
    resp = await agent_client.get("/api/ai/tools")
    assert resp.status_code == 200
    tools = resp.json()["tools"]
    assert len(tools) >= 20


@pytest.mark.asyncio
async def test_agent_injects_attached_files_scopes_tools_and_enforces_write_tool(
    agent_client: AsyncClient,
):
    # Turn 1: model mistakenly replies in chat text instead of calling an editor tool
    # Turn 2 (corrective retry): model calls insert_blocks
    provider = ScriptedAgentProvider(
        turns=[
            [
                ProviderStreamEvent(
                    type="text",
                    text="Summary: Revenue grew 24% to $4.2M across Europe.",
                )
            ],
            [
                ProviderStreamEvent(
                    type="tool_call",
                    tool_call_id="call_sum_1",
                    tool_name="insert_blocks",
                    arguments={
                        "anchor_block_id": "b0",
                        "position": "after",
                        "content_markdown": "## Summary\n\nRevenue grew 24% to $4.2M across Europe.",
                    },
                )
            ],
        ]
    )

    class MockAIService:
        prompt_builder = PromptBuilder()

        async def get_active_provider(self):
            return provider

    app.dependency_overrides[get_ai_service] = lambda: MockAIService()

    resp = await agent_client.post(
        "/api/ai/interact",
        json={
            "prompt": "Write a short summary of the attached file in this file",
            "mode": "agent",
            "explicit_context": "=== FILE: Report.txt ===\nRevenue grew 24% to $4.2M across Europe.",
            "editor_scope": {
                "document_path": "Notes.md",
                "document_blocks": [{"id": "b0", "type": "paragraph", "markdown": ""}],
            },
        },
    )
    assert resp.status_code == 200
    events = parse_sse_events(resp.text)

    # First call should have wrapped attached file inside <attached_context_files> and omitted file_destructive tools
    first_call = provider.tool_calls_received[0]
    last_user_msg = first_call["messages"][-1]["content"]
    assert "<attached_context_files" in last_user_msg
    assert "Report.txt" in last_user_msg
    tool_names = {t["function"]["name"] for t in first_call["tools"]}
    assert "insert_blocks" in tool_names
    assert "delete_folder" not in tool_names

    # Corrective retry ran and emitted insert_blocks tool_call without dumping speculative prose
    assert len(provider.tool_calls_received) == 2
    tool_ev = next(e for e in events if e["type"] == "tool_call")
    assert tool_ev["tool_name"] == "insert_blocks"
    assert "Revenue grew 24%" in tool_ev["arguments"]["content_markdown"]
    tokens = "".join(e["content"] for e in events if e["type"] == "token")
    assert "Applied edits directly to the document." in tokens
