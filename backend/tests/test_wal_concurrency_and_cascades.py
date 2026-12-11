import asyncio
import uuid

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy import event, func, select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

import models  # noqa: F401
from api.dependencies import get_db
from app.main import app
from database.database import Base, FTS5_INITIALIZATION_STATEMENTS, set_sqlite_pragma
from models.conversation import Conversation, Message
from models.document import DocumentChunk, WorkspaceDocument
from models.memory import ProjectContextPin, ProjectMemory
from retrieval.abstract_worker import abstract_worker
from retrieval.embedding_worker import embedding_worker
from retrieval.fts5_service import fts5_search_service
from retrieval.vector_service import vector_search_service
from services.conversation_service import conversation_service
from services.project_service import project_service
from services.runtime_settings_service import (
    RuntimeSettingsModel,
    set_cached_runtime_settings_for_test,
)


@pytest_asyncio.fixture
async def file_wal_env(tmp_path, monkeypatch):
    set_cached_runtime_settings_for_test(RuntimeSettingsModel())
    vector_search_service.invalidate_project_cache()
    monkeypatch.setattr(embedding_worker, "enqueue_project", lambda *_a, **_kw: None)
    monkeypatch.setattr(abstract_worker, "enqueue_document", lambda *_a, **_kw: None)

    db_file = tmp_path / "wal_integration.db"
    db_url = f"sqlite+aiosqlite:///{db_file.as_posix()}"
    test_engine = create_async_engine(db_url, echo=False)
    event.listen(test_engine.sync_engine, "connect", set_sqlite_pragma)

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
        yield client, test_sessionmaker, db_file

    app.dependency_overrides.clear()
    vector_search_service.invalidate_project_cache()
    await test_engine.dispose()
    set_cached_runtime_settings_for_test(RuntimeSettingsModel())


@pytest.mark.asyncio
async def test_sqlite_wal_pragmas_and_concurrent_reads_writes(file_wal_env):
    _, sessionmaker, _ = file_wal_env

    async with sessionmaker() as db:
        journal_mode = (await db.execute(text("PRAGMA journal_mode"))).scalar()
        fk_enabled = (await db.execute(text("PRAGMA foreign_keys"))).scalar()
        assert str(journal_mode).lower() == "wal"
        assert int(fk_enabled) == 1

        proj = await project_service.resolve_or_create_project(
            db,
            name="Concurrent Saga",
            root_folder_name="concurrent-saga",
            workspace_path="/tmp/concurrent-saga",
        )

    async def write_doc(i: int):
        async with sessionmaker() as s:
            await project_service.sync_document(
                s,
                project_id=proj.id,
                relative_path=f"chapters/ch{i}.md",
                filename=f"ch{i}.md",
                format_ext=".md",
                content=f"# Chapter {i}\n\nValeria crossed bridge {i} carrying beacon_{i}.",
            )

    async def write_mem(i: int):
        async with sessionmaker() as s:
            await project_service.upsert_memory(
                s,
                project_id=proj.id,
                category="lore",
                subject=f"Beacon_{i}",
                content=f"Beacon_{i} burns with pale sapphire fire.",
            )

    async def read_fts(i: int):
        async with sessionmaker() as s:
            return await fts5_search_service.search_chunks(
                s, project_id=proj.id, query="Valeria bridge", limit=5
            )

    tasks = (
        [write_doc(i) for i in range(6)]
        + [write_mem(i) for i in range(6)]
        + [read_fts(i) for i in range(6)]
    )
    await asyncio.gather(*tasks)

    async with sessionmaker() as db:
        doc_count = (
            await db.execute(
                select(func.count(WorkspaceDocument.id)).where(
                    WorkspaceDocument.project_id == proj.id
                )
            )
        ).scalar()
        mem_count = (
            await db.execute(
                select(func.count(ProjectMemory.id)).where(
                    ProjectMemory.project_id == proj.id
                )
            )
        ).scalar()
        assert doc_count == 6
        assert mem_count == 6

        hits = await fts5_search_service.search_chunks(
            db, project_id=proj.id, query="beacon_3", limit=5
        )
        assert len(hits) >= 1
        assert "beacon_3" in hits[0].content


@pytest.mark.asyncio
async def test_project_delete_cascades_and_cleans_fts5_without_leaking_other_projects(file_wal_env):
    client, sessionmaker, _ = file_wal_env

    proj_a = (
        await client.post(
            "/api/projects/resolve",
            json={"name": "Project A", "root_folder_name": "proj-a", "workspace_path": "/tmp/proj-a"},
        )
    ).json()["id"]
    proj_b = (
        await client.post(
            "/api/projects/resolve",
            json={"name": "Project B", "root_folder_name": "proj-b", "workspace_path": "/tmp/proj-b"},
        )
    ).json()["id"]

    # Populate both projects with docs, chunks, memories, pins, conversations, and messages
    async with sessionmaker() as db:
        await project_service.sync_document(
            db,
            project_id=proj_a,
            relative_path="a.md",
            filename="a.md",
            format_ext=".md",
            content="# A\n\nUniqueTokenAlphaOnly silver spire.",
        )
        await project_service.sync_document(
            db,
            project_id=proj_b,
            relative_path="b.md",
            filename="b.md",
            format_ext=".md",
            content="# B\n\nUniqueTokenBetaOnly obsidian harbor.",
        )
        await project_service.upsert_memory(
            db, proj_a, "character", "AlphaHero", "UniqueMemoryAlphaOnly trait."
        )
        await project_service.upsert_memory(
            db, proj_b, "character", "BetaHero", "UniqueMemoryBetaOnly trait."
        )
        await project_service.upsert_pin(db, proj_a, "a.md")
        await project_service.upsert_pin(db, proj_b, "b.md")

        conv_a = await conversation_service.get_or_create_conversation(
            db, conversation_id=str(uuid.uuid4()), project_id=proj_a, title="Conv A"
        )
        await conversation_service.append_message(
            db, conv_a.id, "user", "UniqueMessageAlphaOnly brainstorm", project_id=proj_a
        )
        conv_b = await conversation_service.get_or_create_conversation(
            db, conversation_id=str(uuid.uuid4()), project_id=proj_b, title="Conv B"
        )
        await conversation_service.append_message(
            db, conv_b.id, "user", "UniqueMessageBetaOnly brainstorm", project_id=proj_b
        )

    # Delete Project A
    del_res = await client.delete(f"/api/projects/{proj_a}")
    assert del_res.status_code == 200

    async with sessionmaker() as db:
        # 0 relational rows remain for Project A
        for model_cls in (
            WorkspaceDocument,
            DocumentChunk,
            ProjectMemory,
            ProjectContextPin,
            Conversation,
            Message,
        ):
            cnt = (
                await db.execute(
                    select(func.count()).select_from(model_cls).where(
                        model_cls.project_id == proj_a
                    )
                )
            ).scalar()
            assert cnt == 0, f"Orphan rows left in {model_cls.__tablename__}"

        # 0 FTS5 rows remain for Project A tokens
        assert (
            await db.execute(
                text("SELECT COUNT(*) FROM chunks_fts WHERE chunks_fts MATCH 'UniqueTokenAlphaOnly'")
            )
        ).scalar() == 0
        assert (
            await db.execute(
                text("SELECT COUNT(*) FROM memories_fts WHERE memories_fts MATCH 'UniqueMemoryAlphaOnly'")
            )
        ).scalar() == 0
        assert (
            await db.execute(
                text("SELECT COUNT(*) FROM messages_fts WHERE messages_fts MATCH 'UniqueMessageAlphaOnly'")
            )
        ).scalar() == 0

        # Project B relational & FTS5 rows remain intact
        assert (
            await db.execute(
                text("SELECT COUNT(*) FROM chunks_fts WHERE chunks_fts MATCH 'UniqueTokenBetaOnly'")
            )
        ).scalar() == 1
        assert (
            await db.execute(
                text("SELECT COUNT(*) FROM memories_fts WHERE memories_fts MATCH 'UniqueMemoryBetaOnly'")
            )
        ).scalar() == 1
        assert (
            await db.execute(
                text("SELECT COUNT(*) FROM messages_fts WHERE messages_fts MATCH 'UniqueMessageBetaOnly'")
            )
        ).scalar() == 1


@pytest.mark.asyncio
async def test_file_backed_storage_compact_endpoint(file_wal_env):
    client, sessionmaker, db_file = file_wal_env

    pid = (
        await client.post(
            "/api/projects/resolve",
            json={"name": "CompactProj", "root_folder_name": "compact", "workspace_path": "/tmp/compact"},
        )
    ).json()["id"]

    async with sessionmaker() as db:
        big_prose = "\n\n".join(
            [f"Paragraph {i}: The archive stretched beneath the sunken city." for i in range(250)]
        )
        await project_service.sync_document(
            db,
            project_id=pid,
            relative_path="big.md",
            filename="big.md",
            format_ext=".md",
            content=big_prose,
        )

    clr = await client.post(
        f"/api/projects/{pid}/storage/clear",
        json={"targets": ["search_index"], "compact_after": False},
    )
    assert clr.status_code == 200

    compact_res = await client.post("/api/storage/compact")
    assert compact_res.status_code == 200
    cdata = compact_res.json()
    assert cdata["skipped_in_memory"] is False
    assert cdata["bytes_before"] > 0
    assert cdata["bytes_after"] > 0
    assert db_file.exists()

    # DB remains readable after VACUUM + checkpoint
    ov = await client.get("/api/storage/overview")
    assert ov.status_code == 200
    assert ov.json()["database"]["is_in_memory"] is False
