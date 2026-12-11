import asyncio
import uuid

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy import event, select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

import models  # noqa: F401
from ai.providers.ollama_provider import OllamaProvider
from api.dependencies import get_db
from app.main import app
from database.database import AIProvider, Base, FTS5_INITIALIZATION_STATEMENTS
from models.document import WorkspaceDocument
from retrieval.abstract_worker import BackgroundAbstractWorker
from retrieval.chunker import StructuralChunker
from retrieval.embedding_worker import BackgroundEmbeddingWorker
from retrieval.fts5_service import fts5_search_service, sanitize_fts5_query
from retrieval.hybrid_retriever import hybrid_retrieval_service
from retrieval.vector_service import vector_search_service
from services.conversation_service import conversation_service
from services.project_service import project_service
from services.prompt_budgeter import (
    ActiveStreamTracker,
    PromptBudgeter,
    TokenCalibrator,
    estimate_messages_tokens,
)
from services.runtime_settings_service import (
    RuntimeSettingsModel,
    set_cached_runtime_settings_for_test,
)
from services.server_tool_executor import MAX_TOOL_OUTPUT_CHARS, ServerToolExecutor


@pytest_asyncio.fixture
async def rag_env():
    set_cached_runtime_settings_for_test(RuntimeSettingsModel())
    vector_search_service.invalidate_project_cache()

    test_engine = create_async_engine("sqlite+aiosqlite:///:memory:", echo=False)

    @event.listens_for(test_engine.sync_engine, "connect")
    def _set_pragma(dbapi_conn, _):
        cursor = dbapi_conn.cursor()
        cursor.execute("PRAGMA foreign_keys=ON;")
        cursor.close()

    sessionmaker = async_sessionmaker(
        test_engine, class_=AsyncSession, expire_on_commit=False
    )

    async with test_engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        for stmt in FTS5_INITIALIZATION_STATEMENTS:
            clean = stmt.strip()
            if clean:
                await conn.execute(text(clean))

    yield sessionmaker

    vector_search_service.invalidate_project_cache()
    await test_engine.dispose()
    set_cached_runtime_settings_for_test(RuntimeSettingsModel())


def test_structural_chunker_hierarchy_oversized_and_empty():
    chunker = StructuralChunker(target_tokens=40, max_tokens=60)

    empty_res = chunker.chunk_document("   \n\n  ")
    assert empty_res.word_count == 0
    assert empty_res.chunks == []
    assert empty_res.outline == []

    long_para_1 = " ".join(["obsidian"] * 45) + "."
    long_para_2 = " ".join(["starlight"] * 45) + "."
    md = (
        "Intro preamble text.\n\n"
        "# Act One\n"
        "Opening scene.\n\n"
        "## Chapter 1\n"
        f"{long_para_1}\n\n"
        f"{long_para_2}\n\n"
        "### Scene B\n"
        "Final beat."
    )
    res = chunker.chunk_document(md, filename="novel.md", relative_path="chapters/novel.md")
    assert res.word_count > 90
    assert [o.level for o in res.outline] == [1, 2, 3]
    assert any("Act One > Chapter 1" in c.heading_breadcrumb for c in res.chunks)
    assert any("Act One > Chapter 1 > Scene B" in c.heading_breadcrumb for c in res.chunks)
    assert len(res.chunks) >= 4
    for c in res.chunks:
        assert 0 <= c.start_char_offset <= c.end_char_offset <= len(md)
        assert c.content.strip()


@pytest.mark.asyncio
async def test_fts5_adversarial_queries_overlap_and_cross_thread_gating(rag_env):
    sessionmaker = rag_env

    async with sessionmaker() as db:
        proj = await project_service.resolve_or_create_project(
            db, name="RAG Edge", root_folder_name="rag-edge", workspace_path="/tmp/rag-edge"
        )
        await project_service.sync_document(
            db,
            project_id=proj.id,
            relative_path="ch1.md",
            filename="ch1.md",
            format_ext=".md",
            content="# Harbor\n\nElena waited by the obsidian pier with Captain Vance.",
        )

        # Adversarial/malformed queries must never raise sqlite3.OperationalError
        adversarial = [
            "",
            "   ",
            "***",
            "---",
            "AND OR NOT NEAR",
            '"unclosed quote here',
            "(broken) [brackets] foo:bar c++",
            "don't stop-motion",
            '"obsidian pier"',
        ]
        for q in adversarial:
            sanitized = sanitize_fts5_query(q)
            assert isinstance(sanitized, str)
            hits = await fts5_search_service.search_chunks(
                db, project_id=proj.id, query=q, limit=5
            )
            assert isinstance(hits, list)

        # Exact phrase query hits
        phrase_hits = await fts5_search_service.search_chunks(
            db, project_id=proj.id, query='"obsidian pier"', limit=5
        )
        assert len(phrase_hits) == 1

        # Overlap suppression when active selection spans the chunk range
        suppressed = await hybrid_retrieval_service.retrieve(
            db,
            project_id=proj.id,
            query="obsidian pier Elena",
            active_doc_path="ch1.md",
            active_range=(0, 500),
        )
        assert suppressed.chunks == []

        # Cross-thread memory gating + exclude_conversation_id
        c1 = await conversation_service.get_or_create_conversation(
            db, conversation_id=str(uuid.uuid4()), project_id=proj.id, title="Thread 1"
        )
        await conversation_service.append_message(
            db, c1.id, "user", "Remember the silver astrolabe secret.", project_id=proj.id
        )
        c2 = await conversation_service.get_or_create_conversation(
            db, conversation_id=str(uuid.uuid4()), project_id=proj.id, title="Thread 2"
        )
        await conversation_service.append_message(
            db, c2.id, "user", "Active thread message.", project_id=proj.id
        )

        with_cross = await hybrid_retrieval_service.retrieve(
            db,
            project_id=proj.id,
            query="silver astrolabe",
            exclude_conversation_id=c2.id,
        )
        assert any("astrolabe" in m.content for m in with_cross.messages)
        assert all(m.conversation_id != c2.id for m in with_cross.messages)

        set_cached_runtime_settings_for_test(
            RuntimeSettingsModel(cross_thread_memory_enabled=False)
        )
        without_cross = await hybrid_retrieval_service.retrieve(
            db,
            project_id=proj.id,
            query="silver astrolabe",
            exclude_conversation_id=c2.id,
        )
        assert without_cross.messages == []


def test_prompt_budgeter_calibrator_and_stream_tracker():
    # 1. TokenCalibrator EMA + bounds + no-op guards
    cal = TokenCalibrator(ema_alpha=0.5)
    key_a = ("OllamaProvider", "qwen3:8b")
    key_b = ("OpenAIProvider", "gpt-4o-mini")
    assert cal.get_multiplier(key_a) == 1.0
    assert cal.record_actual(key_a, estimated_tokens=20, actual_prompt_tokens=100) == 1.0
    assert cal.record_actual(key_a, estimated_tokens=200, actual_prompt_tokens=0) == 1.0

    m1 = cal.record_actual(key_a, estimated_tokens=100, actual_prompt_tokens=200)
    assert 1.0 < m1 <= 1.50
    assert cal.get_multiplier(key_b) == 1.0  # per-model isolation

    for _ in range(10):
        m_high = cal.record_actual(key_a, estimated_tokens=100, actual_prompt_tokens=1000)
    assert m_high <= 1.50

    cal_low = TokenCalibrator(ema_alpha=1.0)
    assert cal_low.record_actual(key_a, estimated_tokens=1000, actual_prompt_tokens=10) == 0.75

    # 2. Agent & Chat budget allocation invariants across window sizes
    for ctx_win in (4096, 12288, 128000):
        for is_fm in (False, True):
            alloc = PromptBudgeter.allocate_agent_budgets(
                context_window=ctx_win,
                tool_schema_tokens=600,
                static_prefix_tokens=400,
                is_file_manage=is_fm,
            )
            assert alloc.context_window == ctx_win
            assert alloc.max_input_tokens == ctx_win - alloc.response_reserve
            assert alloc.active_doc_blocks_budget > 0
            assert alloc.temp_attachments_budget > 0
            assert alloc.retrieved_rag_budget > 0
            assert alloc.bar_receipts_budget > 0
            assert alloc.workspace_tree_budget > 0

        for has_att in (False, True):
            chat_alloc = PromptBudgeter.allocate_chat_budgets(
                context_window=ctx_win,
                has_attachments=has_att,
                tool_schema_tokens=200,
            )
            assert chat_alloc.history_budget > 0
            assert chat_alloc.rag_and_attachments_budget > 0
            assert chat_alloc.static_prefix_budget > 0

    # 3. compact_tool_loop_messages preserves head + tail and shrinks bloated middle tool outputs
    messages = [
        {"role": "system", "content": "System rules."},
        {"role": "user", "content": "Edit chapter 1."},
        {"role": "tool", "name": "read_file", "content": "X" * 1600},
        {"role": "user", "content": "TOOL OBSERVATIONS: " + ("Y" * 1600)},
        {"role": "assistant", "content": "Z" * 1600},
        {"role": "assistant", "content": "Latest reasoning."},
        {"role": "tool", "name": "get_outline", "content": "Latest outline."},
        {"role": "user", "content": "Latest follow-up."},
    ]
    before_toks = estimate_messages_tokens(messages)
    compacted = PromptBudgeter.compact_tool_loop_messages(
        messages, max_input_tokens=1200, tool_schema_tokens=100
    )
    after_toks = estimate_messages_tokens(compacted)
    assert after_toks < before_toks
    assert compacted[0]["content"] == "System rules."
    assert compacted[1]["content"] == "Edit chapter 1."
    assert compacted[-3:] == messages[-3:]
    assert "[Earlier read_file output compacted" in compacted[2]["content"]
    assert "[Earlier tool observations compacted:" in compacted[3]["content"]


@pytest.mark.asyncio
async def test_active_stream_tracker_concurrency_and_timeout():
    tracker = ActiveStreamTracker()
    assert tracker.is_busy() is False
    assert await tracker.wait_until_idle(timeout=0.05) is True

    async def hold_stream():
        async with tracker.track():
            assert tracker.is_busy() is True
            await asyncio.sleep(0.08)

    task = asyncio.create_task(hold_stream())
    await asyncio.sleep(0.01)
    assert tracker.is_busy() is True
    assert await tracker.wait_until_idle(timeout=0.02) is False
    assert await tracker.wait_until_idle(timeout=0.5) is True
    assert tracker.is_busy() is False
    await task


@pytest.mark.asyncio
async def test_server_tool_executor_all_tools_and_isolation(rag_env):
    sessionmaker = rag_env
    executor = ServerToolExecutor()

    async with sessionmaker() as db:
        p1 = await project_service.resolve_or_create_project(
            db, name="P1", root_folder_name="p1", workspace_path="/tmp/p1"
        )
        p2 = await project_service.resolve_or_create_project(
            db, name="P2", root_folder_name="p2", workspace_path="/tmp/p2"
        )

        await project_service.sync_document(
            db,
            project_id=p1.id,
            relative_path="chapters/ch1.md",
            filename="ch1.md",
            format_ext=".md",
            content=(
                "# Arrival\n\nElena stepped off the airship.\n\n"
                "## Market Square\n\nClockwork lanterns hummed above the cobblestones."
            ),
        )
        await project_service.sync_document(
            db,
            project_id=p2.id,
            relative_path="chapters/secret.md",
            filename="secret.md",
            format_ext=".md",
            content="# Secret\n\nOther project confidential lore.",
        )

        c1 = await conversation_service.get_or_create_conversation(
            db, conversation_id=str(uuid.uuid4()), project_id=p1.id, title="World Notes"
        )
        await conversation_service.append_message(
            db, c1.id, "user", "Clockwork lanterns use amber oil.", project_id=p1.id
        )
        c_cur = await conversation_service.get_or_create_conversation(
            db, conversation_id=str(uuid.uuid4()), project_id=p1.id, title="Current"
        )
        await conversation_service.append_message(
            db, c_cur.id, "user", "Clockwork lanterns in current thread.", project_id=p1.id
        )

        # 1. Error guards
        assert (await executor.execute(session=None, project_id=p1.id, tool_name="search_past_chats", arguments={}))["ok"] is False
        assert (await executor.execute(session=db, project_id="", tool_name="search_past_chats", arguments={}))["ok"] is False
        assert (await executor.execute(session=db, project_id=p1.id, tool_name="bad_tool", arguments={}))["ok"] is False

        # 2. search_past_chats excludes current conversation & enforces project isolation
        chat_res = await executor.execute(
            session=db,
            project_id=p1.id,
            tool_name="search_past_chats",
            arguments={"query": "Clockwork lanterns"},
            exclude_conversation_id=c_cur.id,
        )
        assert chat_res["ok"] is True
        assert len(chat_res["matches"]) == 1
        assert chat_res["matches"][0]["conversation_title"] == "World Notes"

        # 3. get_document_outline (exact path + bare filename fallback + cross-project isolation)
        outline_exact = await executor.execute(
            session=db,
            project_id=p1.id,
            tool_name="get_document_outline",
            arguments={"relative_path": "chapters/ch1.md"},
        )
        assert outline_exact["ok"] is True
        assert outline_exact["total_chunks"] >= 1
        assert any(o["title"] == "Market Square" for o in outline_exact["outline"])

        outline_bare = await executor.execute(
            session=db,
            project_id=p1.id,
            tool_name="get_document_outline",
            arguments={"relative_path": "ch1.md"},
        )
        assert outline_bare["ok"] is True
        assert outline_bare["relative_path"] == "chapters/ch1.md"

        outline_cross = await executor.execute(
            session=db,
            project_id=p1.id,
            tool_name="get_document_outline",
            arguments={"relative_path": "chapters/secret.md"},
        )
        assert outline_cross["ok"] is False

        # 4. read_indexed_document (section filter + character cap)
        read_res = await executor.execute(
            session=db,
            project_id=p1.id,
            tool_name="read_indexed_document",
            arguments={"relative_path": "chapters/ch1.md", "section_query": "Market Square"},
        )
        assert read_res["ok"] is True
        assert read_res["returned_count"] >= 1
        total_chars = sum(len(c["content"]) for c in read_res["chunks"])
        assert total_chars <= MAX_TOOL_OUTPUT_CHARS
        assert any("Clockwork lanterns" in c["content"] for c in read_res["chunks"])


@pytest.mark.asyncio
async def test_background_abstract_and_embedding_workers(rag_env, monkeypatch):
    sessionmaker = rag_env

    async with sessionmaker() as db:
        proj = await project_service.resolve_or_create_project(
            db, name="WorkerProj", root_folder_name="wp", workspace_path="/tmp/wp"
        )
        sync_res = await project_service.sync_document(
            db,
            project_id=proj.id,
            relative_path="ch1.md",
            filename="ch1.md",
            format_ext=".md",
            content="# Chapter 1\n\nA long exposition in the crystal observatory.",
        )
        doc_id = sync_res["document_id"]

    class FakeUtilityProvider:
        def __init__(self):
            self.calls = 0

        async def chat(self, messages, options=None):
            self.calls += 1
            return "Wordy summary: " + ("A" * 300)

    provider = FakeUtilityProvider()
    worker = BackgroundAbstractWorker(debounce_seconds=0.01)

    # First call generates & truncates abstract and stores summary_hash
    abstract_1 = await worker.generate_abstract_for_document(
        proj.id, doc_id, session_factory=sessionmaker, utility_provider=provider
    )
    assert abstract_1 is not None
    assert len(abstract_1) <= 260
    assert abstract_1.endswith("...")
    assert provider.calls == 1

    # Second call with unchanged content_hash skips provider call
    abstract_2 = await worker.generate_abstract_for_document(
        proj.id, doc_id, session_factory=sessionmaker, utility_provider=provider
    )
    assert abstract_2 == abstract_1
    assert provider.calls == 1

    # Missing document returns None cleanly
    assert (
        await worker.generate_abstract_for_document(
            proj.id, "missing-doc-id", session_factory=sessionmaker, utility_provider=provider
        )
        is None
    )

    # BackgroundEmbeddingWorker deduplicates project queue & handles provider failure gracefully
    monkeypatch.setattr("retrieval.embedding_worker.async_session", sessionmaker)
    embed_calls = 0

    async def fake_embed(self, texts, model=None, cpu_only=True):
        nonlocal embed_calls
        embed_calls += 1
        return [[0.25, 0.25, 0.25, 0.25] for _ in texts]

    monkeypatch.setattr(OllamaProvider, "embed", fake_embed)
    emb_worker = BackgroundEmbeddingWorker(debounce_seconds=0.02)
    emb_worker.enqueue_project(proj.id)
    emb_worker.enqueue_project(proj.id)
    assert emb_worker._task is not None
    await emb_worker._task
    assert embed_calls == 1

    # Confirm doc remains valid & failure path doesn't crash
    async def failing_embed(self, texts, model=None, cpu_only=True):
        raise RuntimeError("Ollama down")

    monkeypatch.setattr(OllamaProvider, "embed", failing_embed)
    emb_worker.enqueue_project("non-existent-project")
    await emb_worker._task

    async with sessionmaker() as db:
        doc = (
            await db.execute(select(WorkspaceDocument).where(WorkspaceDocument.id == doc_id))
        ).scalars().first()
        assert doc is not None
        assert doc.summary_hash == doc.content_hash


@pytest.mark.asyncio
async def test_retrieve_endpoint_respects_use_semantic_flag(rag_env, monkeypatch):
    sessionmaker = rag_env

    async def fake_embed(self, texts, model=None, cpu_only=True):
        return [[1.0, 0.0, 0.0, 0.0] for _ in texts]

    monkeypatch.setattr(OllamaProvider, "embed", fake_embed)

    async def override_get_db():
        async with sessionmaker() as session:
            try:
                yield session
                await session.commit()
            except Exception:
                await session.rollback()
                raise

    app.dependency_overrides[get_db] = override_get_db
    try:
        async with sessionmaker() as db:
            db.add(
                AIProvider(
                    id="ollama-retrieve-test",
                    name="Local Ollama",
                    provider_type="ollama",
                    base_url="http://127.0.0.1:11434",
                    default_model="qwen3:8b",
                    is_active=True,
                )
            )
            await db.commit()

        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://test"
        ) as client:
            pid = (
                await client.post(
                    "/api/projects/resolve",
                    json={"name": "HybridRoute", "root_folder_name": "hr", "workspace_path": "/tmp/hr"},
                )
            ).json()["id"]
            await client.post(
                f"/api/projects/{pid}/index/sync-document",
                json={
                    "relative_path": "ch1.md",
                    "filename": "ch1.md",
                    "format_ext": ".md",
                    "content": "# Chapter 1\n\nCaptain Vance guarded the obsidian lighthouse.",
                    "auto_embed": False,
                },
            )
            emb = await client.post(f"/api/projects/{pid}/index/embed", json={})
            assert emb.status_code == 200
            assert emb.json()["success"] is True

            # Semantic paraphrase with zero keyword overlap must match via hybrid retrieval
            hybrid_res = await client.post(
                f"/api/projects/{pid}/retrieve",
                json={"query": "coastal tower watchman", "top_k": 3, "use_semantic": True},
            )
            assert hybrid_res.status_code == 200
            h_data = hybrid_res.json()
            assert h_data["retrieval_mode"] == "hybrid"
            assert h_data["total_matches"] >= 1

            # use_semantic=False forces lexical FTS5-only mode
            lex_res = await client.post(
                f"/api/projects/{pid}/retrieve",
                json={"query": "coastal tower watchman", "top_k": 3, "use_semantic": False},
            )
            assert lex_res.status_code == 200
            assert lex_res.json()["retrieval_mode"] == "fts5"
    finally:
        app.dependency_overrides.clear()
