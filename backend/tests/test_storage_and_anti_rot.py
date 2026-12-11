import math
import time
import uuid

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy import event, select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

import models  # noqa: F401
from api.dependencies import get_db
from app.main import app
from database.database import Base, FTS5_INITIALIZATION_STATEMENTS
from models.conversation import Conversation, Message
from models.document import DocumentChunk, WorkspaceDocument
from models.memory import ProjectContextPin, ProjectMemory
from models.usage import AIUsageLog
from retrieval.fts5_service import fts5_search_service
from retrieval.hybrid_retriever import hybrid_retrieval_service
from retrieval.vector_service import cosine_similarity, pack_f32_vector, vector_search_service
from services.conversation_service import _trim_structured_summary
from services.project_service import project_service
from services.runtime_settings_service import (
    RuntimeSettingsModel,
    set_cached_runtime_settings_for_test,
)
from services.storage_service import compact_database


@pytest_asyncio.fixture
async def storage_env():
    set_cached_runtime_settings_for_test(RuntimeSettingsModel())
    vector_search_service.invalidate_project_cache()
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
    vector_search_service.invalidate_project_cache()
    await test_engine.dispose()
    set_cached_runtime_settings_for_test(RuntimeSettingsModel())


@pytest.mark.asyncio
async def test_storage_overview_project_breakdown_and_selective_clear(storage_env):
    client, sessionmaker = storage_env

    async with sessionmaker() as db:
        proj = await project_service.resolve_or_create_project(
            db, name="Chronicles", root_folder_name="chronicles", workspace_path="/tmp/chronicles"
        )
        await project_service.sync_document(
            db,
            project_id=proj.id,
            relative_path="chapters/ch1.md",
            filename="ch1.md",
            format_ext=".md",
            content="# Chapter 1\n\nElena stepped into the obsidian citadel carrying the starlight lantern.",
        )
        # Embed chunk manually
        chunk = (
            await db.execute(select(DocumentChunk).where(DocumentChunk.project_id == proj.id))
        ).scalars().first()
        assert chunk is not None
        chunk.embedding_blob = pack_f32_vector([1.0, 0.0, 0.0, 0.0])
        chunk.embedding_model = "nomic-embed-text"

        # Add active + superseded + conflicting memories
        m1 = await project_service.upsert_memory(
            db, proj.id, "character", "Elena", "Elena has silver eyes."
        )
        await project_service.upsert_memory(
            db, proj.id, "CHARACTER", "elena", "Elena has emerald eyes."
        )
        # Add another active memory with overlapping subject token to trigger conflict warning
        await project_service.upsert_memory(
            db, proj.id, "character", "Elena Vance", "Elena Vance wears crimson cloak."
        )

        # Add valid pin and orphaned pin
        await project_service.upsert_pin(db, proj.id, "chapters/ch1.md")
        await project_service.upsert_pin(db, proj.id, "missing/deleted_notes.md")

        # Add old conversation (>40 days) and recent conversation with rolling summary
        now_ms = int(time.time() * 1000)
        old_conv = Conversation(
            id=str(uuid.uuid4()),
            project_id=proj.id,
            title="Old Brainstorm",
            rolling_summary="### Timeline Summary\n- Old rejected idea",
            created_at=now_ms - 45 * 86_400_000,
            updated_at=now_ms - 45 * 86_400_000,
        )
        new_conv = Conversation(
            id=str(uuid.uuid4()),
            project_id=proj.id,
            title="Recent Draft",
            rolling_summary="### Key Decisions\n- Keep lantern canon",
            created_at=now_ms,
            updated_at=now_ms,
        )
        db.add_all([old_conv, new_conv])
        await db.flush()
        db.add_all(
            [
                Message(
                    id=str(uuid.uuid4()),
                    conversation_id=old_conv.id,
                    project_id=proj.id,
                    seq_num=1,
                    role="user",
                    content="Old brainstorm about obsidian citadel",
                    created_at=now_ms - 45 * 86_400_000,
                ),
                Message(
                    id=str(uuid.uuid4()),
                    conversation_id=new_conv.id,
                    project_id=proj.id,
                    seq_num=1,
                    role="user",
                    content="Recent question about starlight lantern",
                    created_at=now_ms,
                ),
            ]
        )
        db.add(
            AIUsageLog(
                provider_id="prov-1",
                model="qwen3:8b",
                prompt_tokens=100,
                completion_tokens=50,
                estimated_cost_usd=0.0,
            )
        )
        await db.commit()
        pid = proj.id
        m1_id = m1.id

    # Verify overview
    ov_res = await client.get("/api/storage/overview")
    assert ov_res.status_code == 200
    ov = ov_res.json()
    assert ov["global_counts"]["projects"] == 1
    assert ov["global_counts"]["usage_logs"] == 1
    assert ov["projects"][0]["id"] == pid

    # Verify project breakdown & context health warnings
    proj_res = await client.get(f"/api/projects/{pid}/storage")
    assert proj_res.status_code == 200
    ps = proj_res.json()
    assert ps["summary"]["memories_active_count"] == 2
    assert ps["summary"]["memories_archived_count"] == 1
    assert ps["summary"]["pins_orphaned_count"] == 1
    assert ps["summary"]["old_conversations_count"] == 1
    warning_codes = {w["code"] for w in ps["summary"]["context_health"]["warnings"]}
    assert "pins_orphaned" in warning_codes
    assert "old_conversations" in warning_codes
    assert "memory_conflicts" in warning_codes

    # Verify case-insensitive superseding cleared old embedding_blob
    superseded_row = next(m for m in ps["memories"] if m["id"] == m1_id)
    assert superseded_row["status"] == "superseded"
    assert superseded_row["has_embedding"] is False

    # Selective clear: orphaned pins + superseded memories + old conversations + embeddings_only
    clear_res = await client.post(
        f"/api/projects/{pid}/storage/clear",
        json={
            "targets": [
                "pins_orphaned",
                "memories_superseded",
                "old_conversations",
                "embeddings_only",
            ]
        },
    )
    assert clear_res.status_code == 200
    body = clear_res.json()
    assert body["counts"]["pins_deleted"] == 1
    assert body["counts"]["memories_deleted"] == 1
    assert body["counts"]["conversations_deleted"] == 1
    assert body["counts"]["chunk_embeddings_cleared"] == 1

    # Verify remaining state
    ps_after = (await client.get(f"/api/projects/{pid}/storage")).json()
    assert ps_after["summary"]["pins_count"] == 1
    assert ps_after["summary"]["pins_orphaned_count"] == 0
    assert ps_after["summary"]["memories_archived_count"] == 0
    assert ps_after["summary"]["conversations_count"] == 1
    assert ps_after["summary"]["embedded_chunks_count"] == 0

    # Refresh AI brain clears remaining conversations, memories, and pins while keeping documents
    brain_res = await client.post(
        f"/api/projects/{pid}/storage/clear",
        json={"targets": ["refresh_ai_brain"]},
    )
    assert brain_res.status_code == 200
    ps_brain = (await client.get(f"/api/projects/{pid}/storage")).json()
    assert ps_brain["summary"]["conversations_count"] == 0
    assert ps_brain["summary"]["memories_active_count"] == 0
    assert ps_brain["summary"]["pins_count"] == 0
    assert ps_brain["summary"]["documents_count"] == 1

    # Prune usage logs
    del_logs = await client.delete("/api/storage/usage-logs")
    assert del_logs.status_code == 200
    assert del_logs.json()["deleted_count"] == 1


@pytest.mark.asyncio
async def test_patch_memory_and_reset_summary_endpoints(storage_env):
    client, sessionmaker = storage_env
    async with sessionmaker() as db:
        proj = await project_service.resolve_or_create_project(
            db, name="TestProj", root_folder_name="testproj"
        )
        mem = await project_service.upsert_memory(
            db, proj.id, "worldbuilding", "Magic Rule", "Mana drains at dusk."
        )
        conv = Conversation(
            id=str(uuid.uuid4()),
            project_id=proj.id,
            title="Thread A",
            rolling_summary="### Key Decisions\n- Old decision",
            summarized_up_to_seq=4,
        )
        db.add(conv)
        await db.commit()
        pid, mid, cid = proj.id, mem.id, conv.id

    patch_res = await client.patch(
        f"/api/projects/{pid}/memories/{mid}",
        json={"priority": "always_on", "content": "Mana drains at midnight."},
    )
    assert patch_res.status_code == 200
    assert patch_res.json()["priority"] == "always_on"
    assert patch_res.json()["content"] == "Mana drains at midnight."

    reset_res = await client.delete(f"/api/conversations/{cid}/summary?project_id={pid}")
    assert reset_res.status_code == 200
    async with sessionmaker() as db:
        refreshed = (
            await db.execute(select(Conversation).where(Conversation.id == cid))
        ).scalars().first()
        assert refreshed is not None
        assert refreshed.rolling_summary == ""
        assert refreshed.summarized_up_to_seq == 0


@pytest.mark.asyncio
async def test_compact_database_on_file_sqlite(tmp_path):
    db_file = tmp_path / "compact_test.db"
    engine = create_async_engine(f"sqlite+aiosqlite:///{db_file.as_posix()}", echo=False)

    @event.listens_for(engine.sync_engine, "connect")
    def _pragma(conn, _):
        cur = conn.cursor()
        cur.execute("PRAGMA journal_mode=WAL")
        cur.execute("PRAGMA foreign_keys=ON")
        cur.close()

    sessionmaker = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        for stmt in FTS5_INITIALIZATION_STATEMENTS:
            clean = stmt.strip()
            if clean:
                await conn.execute(text(clean))

    async with sessionmaker() as db:
        proj = await project_service.resolve_or_create_project(
            db, name="CompactProj", root_folder_name="compactproj"
        )
        big_text = ("Lore paragraph with obsidian citadel and starlight. " * 200).strip()
        await project_service.sync_document(
            db, proj.id, "big.md", "big.md", ".md", big_text
        )
        await project_service.delete_document(db, proj.id, "big.md")
        res = await compact_database(db)
        assert res["skipped_in_memory"] is False
        assert res["bytes_after"] <= res["bytes_before"]

    await engine.dispose()


@pytest.mark.asyncio
async def test_cross_thread_memory_opt_out_and_recency_filtering(storage_env):
    _client, sessionmaker = storage_env
    now_ms = int(time.time() * 1000)

    async with sessionmaker() as db:
        proj = await project_service.resolve_or_create_project(
            db, name="RecencyProj", root_folder_name="recency"
        )
        old_conv = Conversation(
            id="conv-old",
            project_id=proj.id,
            title="Old",
            created_at=now_ms - 60 * 86_400_000,
            updated_at=now_ms - 60 * 86_400_000,
        )
        new_conv = Conversation(
            id="conv-new",
            project_id=proj.id,
            title="Recent",
            created_at=now_ms - 2 * 86_400_000,
            updated_at=now_ms - 2 * 86_400_000,
        )
        db.add_all([old_conv, new_conv])
        await db.flush()
        db.add_all(
            [
                Message(
                    id="m-old",
                    conversation_id="conv-old",
                    project_id=proj.id,
                    seq_num=1,
                    role="user",
                    content="Should the emerald cipher open the vault?",
                    created_at=now_ms - 60 * 86_400_000,
                ),
                Message(
                    id="m-new",
                    conversation_id="conv-new",
                    project_id=proj.id,
                    seq_num=1,
                    role="user",
                    content="The emerald cipher is actually broken now.",
                    created_at=now_ms - 2 * 86_400_000,
                ),
            ]
        )
        await db.commit()

        # Default max_age_days=30 excludes 60-day-old message
        set_cached_runtime_settings_for_test(
            RuntimeSettingsModel(cross_thread_memory_enabled=True, cross_thread_max_age_days=30)
        )
        res_30 = await hybrid_retrieval_service.retrieve(
            db, proj.id, "emerald cipher", exclude_conversation_id="conv-current"
        )
        ids_30 = {m.id for m in res_30.messages}
        assert "m-new" in ids_30
        assert "m-old" not in ids_30

        # Unlimited age includes both, with newer ranked first
        msgs_all = await fts5_search_service.search_messages(
            db, proj.id, "emerald cipher", exclude_conversation_id="conv-current", max_age_days=0
        )
        assert [m.id for m in msgs_all[:2]] == ["m-new", "m-old"]

        # Opting out skips automatic cross-thread retrieval completely
        set_cached_runtime_settings_for_test(
            RuntimeSettingsModel(cross_thread_memory_enabled=False)
        )
        res_off = await hybrid_retrieval_service.retrieve(
            db, proj.id, "emerald cipher", exclude_conversation_id="conv-current"
        )
        assert res_off.messages == []


def test_structured_summary_trimmer_preserves_top_canon():
    long_timeline = "\n".join(f"- Event #{i}: traveled through sector {i} with supplies." for i in range(120))
    summary = (
        "### Key Decisions\n- Protagonist spares the warden\n\n"
        "### Canon & Facts\n- Citadel gate requires three keys\n\n"
        "### Open Questions\n- Who forged the third key?\n\n"
        f"### Timeline Summary\n{long_timeline}"
    )
    trimmed = _trim_structured_summary(summary, max_chars=900)
    assert len(trimmed) <= 900
    assert "### Key Decisions" in trimmed
    assert "Protagonist spares the warden" in trimmed
    assert "### Canon & Facts" in trimmed
    assert "Citadel gate requires three keys" in trimmed
    # Ensures no mid-line cut on the remaining timeline bullets
    for line in trimmed.splitlines():
        if line.startswith("- Event #"):
            assert line.endswith("supplies.")


@pytest.mark.asyncio
async def test_vector_cache_sumprod_and_invalidation(storage_env):
    _client, sessionmaker = storage_env
    v_a = [0.8, 0.6, 0.0, 0.0]
    v_b = [0.0, 0.0, 1.0, 0.0]
    q = [0.6, 0.8, 0.0, 0.0]

    assert math.isclose(cosine_similarity(q, v_a), 0.96, rel_tol=1e-5)

    async with sessionmaker() as db:
        proj = await project_service.resolve_or_create_project(
            db, name="VecProj", root_folder_name="vecproj"
        )
        await project_service.sync_document(
            db, proj.id, "doc1.md", "doc1.md", ".md", "First passage\n\nSecond passage"
        )
        chunks = (
            await db.execute(
                select(DocumentChunk)
                .where(DocumentChunk.project_id == proj.id)
                .order_by(DocumentChunk.chunk_index.asc())
            )
        ).scalars().all()
        chunks[0].embedding_blob = pack_f32_vector(v_a)
        if len(chunks) > 1:
            chunks[1].embedding_blob = pack_f32_vector(v_b)
        await db.commit()

        hits = await vector_search_service.search_similar_chunks(
            db, proj.id, query_vector=q, limit=2, min_similarity=0.5
        )
        assert len(hits) == 1
        assert math.isclose(hits[0].bm25_score, 0.96, rel_tol=1e-4)

        # Updating document invalidates cache and clears old embeddings
        await project_service.sync_document(
            db, proj.id, "doc1.md", "doc1.md", ".md", "Completely rewritten text"
        )
        hits_after = await vector_search_service.search_similar_chunks(
            db, proj.id, query_vector=q, limit=2, min_similarity=0.5
        )
        assert hits_after == []
