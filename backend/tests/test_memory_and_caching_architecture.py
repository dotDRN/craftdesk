import json
import pytest
import pytest_asyncio
from httpx import AsyncClient, ASGITransport
from sqlalchemy import event, select, text
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker, AsyncSession

from app.main import app
from api.dependencies import get_db, get_ai_service
from ai.prompt_builder import PromptBuilder
from ai.providers.base import ProviderStreamEvent
from ai.providers.options import AIRequestOptions
from database.database import (
    AIProvider,
    Base,
    FTS5_INITIALIZATION_STATEMENTS,
    _apply_column_migrations,
    _backfill_memories_fts,
)
from models.conversation import Conversation, Message
from models.document import WorkspaceDocument
from repositories.provider_repository import ProviderRepository
from retrieval.abstract_worker import BackgroundAbstractWorker
from services.ai_service import AIService
from services.chat_modes import resolve_chat_mode
from services.context_assembler import context_assembler
from services.conversation_service import conversation_service
from services.project_service import project_service
from services.prompt_budgeter import PromptBudgeter, TokenCalibrator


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


class FakeMemoryToolChatProvider:
    """Mock provider supporting chat_with_tools_stream + last_usage."""

    def __init__(self):
        self.model = "mock-tool-model"
        self.calls = []
        self.last_usage = None
        self._step = 0

    async def chat_with_tools_stream(self, messages, tools, options=None):
        self.calls.append({"messages": messages, "tools": tools, "options": options})
        self._step += 1
        if self._step == 1:
            yield ProviderStreamEvent(
                type="tool_call",
                tool_call_id="call_mem_1",
                tool_name="search_past_chats",
                arguments={"query": "Emerald cipher"},
            )
            yield ProviderStreamEvent(type="usage", prompt_tokens=420, completion_tokens=15)
        else:
            tool_obs = [m for m in messages if m.get("role") == "tool"]
            obs_text = tool_obs[-1]["content"] if tool_obs else ""
            yield ProviderStreamEvent(
                type="text",
                text=f"Found cipher in past thread: {obs_text}",
            )
            yield ProviderStreamEvent(type="usage", prompt_tokens=510, completion_tokens=20)
            self.last_usage = {"prompt_tokens": 510, "completion_tokens": 20}


class CapturingPlainChatProvider:
    """Mock provider supporting chat_stream for compaction, temp chat, and prefix stability tests."""

    def __init__(self, reply_text="Compacted & answered cleanly."):
        self.model = "mock-chat-model"
        self.reply_text = reply_text
        self.chat_calls = []
        self.last_usage = {"prompt_tokens": 300, "completion_tokens": 25}

    async def chat_stream(self, messages, options=None):
        self.chat_calls.append({"messages": messages, "options": options})
        if messages and "structured rolling memory" in str(messages[-1].get("content", "")):
            yield "### Key Decisions\n- Keep the silver key\n### Canon & Facts\n- Gate is locked\n### Open Questions\n- Who holds key?\n### Timeline Summary\n- Earlier turns discussed the vault."
        else:
            yield self.reply_text


@pytest_asyncio.fixture
async def arch_env():
    """Isolated in-memory SQLite + FTS5 environment."""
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
            clean = stmt.strip()
            if clean:
                await conn.execute(text(clean))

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
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        yield client, test_sessionmaker

    app.dependency_overrides.clear()
    await test_engine.dispose()


@pytest.mark.asyncio
async def test_legacy_sqlite_migration_and_memories_fts_backfill():
    engine = create_async_engine("sqlite+aiosqlite:///:memory:", echo=False)
    async with engine.begin() as conn:
        # Simulate pre-upgrade tables missing the new columns
        await conn.execute(
            text(
                "CREATE TABLE ai_providers ("
                "id TEXT PRIMARY KEY, name TEXT, provider_type TEXT, "
                "base_url TEXT, api_key TEXT, default_model TEXT, is_active BOOLEAN)"
            )
        )
        await conn.execute(
            text(
                "CREATE TABLE workspace_documents ("
                "id TEXT PRIMARY KEY, project_id TEXT, relative_path TEXT, "
                "filename TEXT, format_ext TEXT, content_hash TEXT)"
            )
        )
        await conn.execute(
            text(
                "CREATE TABLE project_memories ("
                "id TEXT PRIMARY KEY, project_id TEXT, category TEXT, "
                "subject TEXT, content TEXT, authority TEXT, status TEXT)"
            )
        )
        await conn.execute(
            text(
                "INSERT INTO project_memories (id, project_id, category, subject, content, authority, status) "
                "VALUES ('m1', 'p1', 'character', 'Kael', 'Kael wears an iron gauntlet.', 'user_confirmed', 'active')"
            )
        )

        await _apply_column_migrations(conn)
        await conn.run_sync(Base.metadata.create_all)
        for stmt in FTS5_INITIALIZATION_STATEMENTS:
            clean = stmt.strip()
            if clean:
                await conn.execute(text(clean))
        await _backfill_memories_fts(conn)

        cols_res = await conn.execute(text("PRAGMA table_info(ai_providers)"))
        provider_cols = {row[1] for row in cols_res.fetchall()}
        assert {"context_window", "utility_model", "is_utility"}.issubset(provider_cols)

        doc_cols_res = await conn.execute(text("PRAGMA table_info(workspace_documents)"))
        doc_cols = {row[1] for row in doc_cols_res.fetchall()}
        assert {"summary_text", "summary_hash"}.issubset(doc_cols)

        fts_res = await conn.execute(
            text("SELECT COUNT(*) FROM memories_fts WHERE memories_fts MATCH 'gauntlet'")
        )
        assert int(fts_res.scalar() or 0) == 1

    await engine.dispose()


def test_prompt_budgeter_calibrator_and_tool_loop_compaction():
    cal = TokenCalibrator(ema_alpha=0.5)
    key = ("MockProvider", "mock-8b")
    assert cal.get_multiplier(key) == 1.0
    updated = cal.record_actual(key, estimated_tokens=1000, actual_prompt_tokens=1200)
    assert updated > 1.0

    chat_alloc = PromptBudgeter.allocate_chat_budgets(
        context_window=16384, has_attachments=True, tool_schema_tokens=400
    )
    assert chat_alloc.static_prefix_budget + chat_alloc.history_budget + chat_alloc.rag_and_attachments_budget <= chat_alloc.max_input_tokens

    # Compact oversized older tool observations while keeping system (idx 0) and tail intact
    big_tool_output = "X" * 2400
    msgs = [
        {"role": "system", "content": "Static system prompt"},
        {"role": "user", "content": "Inspect chapter 1 and chapter 2"},
        {"role": "tool", "name": "read_indexed_document", "content": big_tool_output},
        {"role": "assistant", "content": "Checking next section."},
        {"role": "user", "content": "Proceed"},
        {"role": "assistant", "content": "Final check"},
    ]
    compacted = PromptBudgeter.compact_tool_loop_messages(
        msgs, max_input_tokens=900, tool_schema_tokens=100
    )
    assert compacted[0]["content"] == "Static system prompt"
    assert compacted[2]["content"].startswith("[Earlier read_indexed_document output compacted")
    assert len(compacted[2]["content"]) < len(big_tool_output)
    assert compacted[-1]["content"] == "Final check"


@pytest.mark.asyncio
async def test_prefix_stability_zone1_identical_across_queries(arch_env):
    client, sessionmaker = arch_env
    proj_resp = await client.post(
        "/api/projects/resolve",
        json={"name": "Prefix Novel", "root_folder_name": "prefix_novel"},
    )
    project_id = proj_resp.json()["id"]

    await client.post(
        f"/api/projects/{project_id}/memories",
        json={
            "category": "character",
            "subject": "Lyra",
            "content": "Lyra is allergic to moonstone.",
            "priority": "always_on",
        },
    )
    await client.post(
        f"/api/projects/{project_id}/index/sync-document",
        json={
            "relative_path": "chapters/ch1.md",
            "filename": "ch1.md",
            "format_ext": ".md",
            "content": "# Arrival\nLyra stepped off the airship at dawn.",
            "last_modified_ms": 1000,
        },
    )
    await client.post(
        f"/api/projects/{project_id}/pins",
        json={"relative_path": "chapters/ch1.md", "is_external": False},
    )

    async with sessionmaker() as db:
        asm_a = await context_assembler.assemble(
            session=db,
            query="Where is the airship dock?",
            project_id=project_id,
            max_token_budget=4000,
        )
        asm_b = await context_assembler.assemble(
            session=db,
            query="Tell me about moonstone allergies and storm clouds.",
            project_id=project_id,
            max_token_budget=4000,
        )

    assert asm_a.static_prefix_context
    assert asm_a.static_prefix_context == asm_b.static_prefix_context
    assert "Lyra is allergic to moonstone." in asm_a.static_prefix_context
    assert "WORKSPACE DOCUMENT INVENTORY" in asm_a.static_prefix_context
    assert "chapters/ch1.md" in asm_a.static_prefix_context


@pytest.mark.asyncio
async def test_hash_gated_sync_manifest_cap_and_abstract_worker(arch_env):
    client, sessionmaker = arch_env
    proj_resp = await client.post(
        "/api/projects/resolve",
        json={"name": "Hash Gate Project", "root_folder_name": "hash_gate_project"},
    )
    project_id = proj_resp.json()["id"]

    sync_payload = {
        "relative_path": "chapters/01.md",
        "filename": "01.md",
        "format_ext": ".md",
        "content": "# Prologue\nThe clocktower struck thirteen as the fog rolled in.",
        "last_modified_ms": 1000,
    }
    first = await client.post(f"/api/projects/{project_id}/index/sync-document", json=sync_payload)
    assert first.status_code == 200
    first_data = first.json()
    assert first_data["changed"] is True
    assert first_data["chunk_count"] >= 1

    # Second identical sync must short-circuit without re-chunking
    second = await client.post(f"/api/projects/{project_id}/index/sync-document", json=sync_payload)
    assert second.status_code == 200
    assert second.json()["changed"] is False

    # Add multiple docs and verify Tier 0 manifest stays capped within max_tokens
    for idx in range(2, 10):
        await client.post(
            f"/api/projects/{project_id}/index/sync-document",
            json={
                "relative_path": f"notes/doc_{idx:02d}.md",
                "filename": f"doc_{idx:02d}.md",
                "format_ext": ".md",
                "content": f"# Note {idx}\n" + ("Detailed lore about kingdoms. " * 25),
                "last_modified_ms": 2000 + idx,
            },
        )

    async with sessionmaker() as db:
        manifest = await project_service.build_project_manifest(db, project_id, max_tokens=220)
        assert "chapters/01.md" in manifest
        assert "more workspace files" in manifest
        assert len(manifest) < 1100

        doc_res = await db.execute(
            select(WorkspaceDocument).where(
                WorkspaceDocument.project_id == project_id,
                WorkspaceDocument.relative_path == "chapters/01.md",
            )
        )
        doc = doc_res.scalars().first()
        assert doc is not None
        doc_id = doc.id

    worker = BackgroundAbstractWorker(debounce_seconds=0.01)

    class AbstractMockProvider:
        def __init__(self):
            self.calls = 0

        async def chat(self, messages, options=None):
            self.calls += 1
            return "Prologue introducing the clocktower striking thirteen in fog."

    mock_util = AbstractMockProvider()
    abs1 = await worker.generate_abstract_for_document(
        project_id, doc_id, session_factory=sessionmaker, utility_provider=mock_util
    )
    assert abs1 and "clocktower" in abs1
    assert mock_util.calls == 1

    # Calling again with unchanged content_hash skips LLM abstract regeneration
    abs2 = await worker.generate_abstract_for_document(
        project_id, doc_id, session_factory=sessionmaker, utility_provider=mock_util
    )
    assert abs2 == abs1
    assert mock_util.calls == 1


@pytest.mark.asyncio
async def test_chat_server_side_memory_read_tool_loop(arch_env):
    client, sessionmaker = arch_env
    proj_resp = await client.post(
        "/api/projects/resolve",
        json={"name": "Tool Loop Project", "root_folder_name": "tool_loop_project"},
    )
    project_id = proj_resp.json()["id"]

    # Seed another conversation thread containing an answerable fact
    async with sessionmaker() as db:
        other_conv = await conversation_service.get_or_create_conversation(
            db, conversation_id="conv-past-1", project_id=project_id, title="Old Thread"
        )
        await conversation_service.append_message(
            db,
            conversation_id=other_conv.id,
            project_id=project_id,
            role="user",
            content="What is the Emerald cipher password?",
        )
        await conversation_service.append_message(
            db,
            conversation_id=other_conv.id,
            project_id=project_id,
            role="assistant",
            content="The Emerald cipher password is SOLSTICE-99.",
        )

    fake_provider = FakeMemoryToolChatProvider()

    class MockToolAIService:
        def __init__(self):
            self.prompt_builder = PromptBuilder()

        async def get_active_provider(self):
            return fake_provider

        async def get_active_provider_config(self):
            return None

        def resolve_context_window(self, cfg=None, prov=None):
            return 16384

        async def get_utility_provider(self):
            return fake_provider

    app.dependency_overrides[get_ai_service] = lambda: MockToolAIService()
    resp = await client.post(
        "/api/ai/chat",
        json={
            "project_id": project_id,
            "conversation_id": "conv-current-2",
            "messages": [{"role": "user", "content": "Look up the Emerald cipher from our old chats."}],
        },
    )
    assert resp.status_code == 200
    events = parse_sse_events(resp.text)
    status_events = [e for e in events if e.get("type") == "status"]
    tokens = "".join(e.get("content", "") for e in events if e.get("type") == "token")
    assert any("search past chats" in s.get("message", "").lower() for s in status_events)
    assert "SOLSTICE-99" in tokens
    assert len(fake_provider.calls) == 2


@pytest.mark.asyncio
async def test_thread_isolation_compaction_temp_chat_and_crud_endpoints(arch_env):
    client, sessionmaker = arch_env
    proj_resp = await client.post(
        "/api/projects/resolve",
        json={"name": "Isolation Project", "root_folder_name": "isolation_project"},
    )
    project_id = proj_resp.json()["id"]

    # Seed Thread A and confirm strict_conversation=True prevents leaking into Thread B
    async with sessionmaker() as db:
        await conversation_service.get_or_create_conversation(
            db, conversation_id="thread-a", project_id=project_id, title="Thread A"
        )
        await conversation_service.append_message(
            db,
            conversation_id="thread-a",
            project_id=project_id,
            role="user",
            content="Thread A secret plot line.",
        )
        conv_b, msgs_b = await conversation_service.get_recent_project_messages(
            db, project_id=project_id, conversation_id="thread-b-new", strict_conversation=True
        )
        assert conv_b is None
        assert msgs_b == []

    # Test PATCH rename and DELETE /messages
    patch_resp = await client.patch(
        "/api/conversations/thread-a",
        json={"title": "Renamed Thread Alpha", "project_id": project_id},
    )
    assert patch_resp.status_code == 200
    assert patch_resp.json()["title"] == "Renamed Thread Alpha"

    del_msgs_resp = await client.delete(f"/api/conversations/thread-a/messages?project_id={project_id}")
    assert del_msgs_resp.status_code == 200
    assert del_msgs_resp.json()["success"] is True

    plain_provider = CapturingPlainChatProvider()

    class MockCompactAIService:
        def __init__(self):
            self.prompt_builder = PromptBuilder()

        async def get_active_provider(self):
            return plain_provider

        async def get_active_provider_config(self):
            return None

        def resolve_context_window(self, cfg=None, prov=None):
            return 4096

        async def get_utility_provider(self):
            return plain_provider

    app.dependency_overrides[get_ai_service] = lambda: MockCompactAIService()

    # 1. Temporary Chat must NOT persist conversation or messages to SQLite
    temp_resp = await client.post(
        "/api/ai/chat",
        json={
            "project_id": project_id,
            "conversation_id": "temp-thread-x",
            "is_temporary": True,
            "messages": [{"role": "user", "content": "Private temporary thought"}],
        },
    )
    assert temp_resp.status_code == 200
    temp_events = parse_sse_events(temp_resp.text)
    temp_done = [e for e in temp_events if e.get("type") == "done"][-1]
    assert "conversation_id" not in temp_done

    async with sessionmaker() as db:
        temp_conv = await conversation_service.get_conversation(db, "temp-thread-x", project_id=project_id)
        assert temp_conv is None

    # 2. High-history thread triggers >= 70% compaction and emits live status SSE
    heavy_messages = []
    for i in range(8):
        heavy_messages.append(
            {
                "role": "user" if i % 2 == 0 else "assistant",
                "content": (f"Turn {i}: " + ("Long dramatic scene dialogue and canon analysis. " * 22)),
            }
        )
    heavy_messages.append({"role": "user", "content": "Summarize our latest direction."})

    compact_resp = await client.post(
        "/api/ai/chat",
        json={
            "project_id": project_id,
            "conversation_id": "thread-heavy",
            "messages": heavy_messages,
        },
    )
    assert compact_resp.status_code == 200
    compact_events = parse_sse_events(compact_resp.text)
    assert any(
        e.get("type") == "status" and e.get("phase") == "compacting"
        for e in compact_events
    )
    # Verify Zone 2 rolling summary injected cleanly into the final chat call
    final_sys_prompt = plain_provider.chat_calls[-1]["messages"][0]["content"]
    assert "=== EARLIER THREAD SUMMARY ===" in final_sys_prompt


@pytest.mark.asyncio
async def test_chat_modes_and_utility_provider_resolution(arch_env):
    _client, sessionmaker = arch_env

    assert resolve_chat_mode("brainstorm", "hello").default_temperature == 0.8
    research = resolve_chat_mode("research", "check facts")
    assert research.name == "research"
    assert research.force_web_search is True
    assert resolve_chat_mode("plan", "scene layout").name == "plan"
    assert resolve_chat_mode("auto", "Can you brainstorm 3 twists?").name == "brainstorm"

    async with sessionmaker() as db:
        repo = ProviderRepository(db)
        p_main = await repo.create(
            name="Main Provider",
            provider_type="ollama",
            base_url="http://localhost:11434",
            default_model="qwen3:14b",
            context_window=32768,
        )
        p_util = await repo.create(
            name="Fast Utility",
            provider_type="openai_compatible",
            base_url="https://api.openai.com/v1",
            api_key="sk-test-utility",
            default_model="gpt-4o",
            utility_model="gpt-4o-mini",
            is_utility=True,
            context_window=128000,
        )
        await repo.set_active(p_main.id)

        ai_svc = AIService(repo)
        active_cfg = await ai_svc.get_active_provider_config()
        assert ai_svc.resolve_context_window(active_cfg) == 32768

        util_prov = await ai_svc.get_utility_provider()
        assert util_prov.model == "gpt-4o-mini"
        assert p_util.is_utility is True
