import json
import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy import event, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from ai.prompt_builder import PromptBuilder
from api.dependencies import get_ai_service, get_db
from app.main import app
from database.database import Base, FTS5_INITIALIZATION_STATEMENTS


class IsolationCapturingProvider:
    def __init__(self):
        self.calls = []

    async def chat_stream(self, messages, options=None):
        self.calls.append({"messages": messages, "options": options})
        yield "Isolated reply."

    async def generate_stream(self, prompt, system_prompt=None, options=None):
        self.calls.append({"prompt": prompt, "system_prompt": system_prompt})
        yield "Isolated reply."


@pytest_asyncio.fixture
async def iso_client():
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
async def test_same_folder_basename_different_paths_create_distinct_projects(iso_client: AsyncClient):
    res_a = await iso_client.post(
        "/api/projects/resolve",
        json={
            "name": "Novel",
            "root_folder_name": "Novel",
            "workspace_path": "D:\\Work\\Novel",
        },
    )
    assert res_a.status_code == 200
    proj_a = res_a.json()

    res_b = await iso_client.post(
        "/api/projects/resolve",
        json={
            "name": "Novel",
            "root_folder_name": "Novel",
            "workspace_path": "E:\\Personal\\Novel",
        },
    )
    assert res_b.status_code == 200
    proj_b = res_b.json()

    assert proj_a["id"] != proj_b["id"]

    # Equivalent Windows path casing / trailing slash resolves back to Project A
    res_a_again = await iso_client.post(
        "/api/projects/resolve",
        json={
            "name": "Novel",
            "root_folder_name": "Novel",
            "workspace_path": "d:/Work/Novel/",
        },
    )
    assert res_a_again.status_code == 200
    assert res_a_again.json()["id"] == proj_a["id"]


@pytest.mark.asyncio
async def test_strict_memory_chunk_pin_and_conversation_isolation(iso_client: AsyncClient):
    proj_a = (
        await iso_client.post(
            "/api/projects/resolve",
            json={
                "name": "Alpha",
                "root_folder_name": "Alpha",
                "workspace_path": "D:/Projects/Alpha",
            },
        )
    ).json()
    proj_b = (
        await iso_client.post(
            "/api/projects/resolve",
            json={
                "name": "Beta",
                "root_folder_name": "Beta",
                "workspace_path": "D:/Projects/Beta",
            },
        )
    ).json()

    pid_a, pid_b = proj_a["id"], proj_b["id"]

    # Seed Project A with document, memory, pin, and conversation
    await iso_client.post(
        f"/api/projects/{pid_a}/index/sync-document",
        json={
            "relative_path": "Secrets.md",
            "filename": "Secrets.md",
            "format_ext": ".md",
            "content": "The obsidian vault code in Alpha is 9941-ZETA.",
            "auto_embed": False,
        },
    )
    await iso_client.post(
        f"/api/projects/{pid_a}/memories",
        json={
            "category": "character",
            "subject": "Captain Kael",
            "content": "Kael carries the brass astrolabe from Alpha.",
            "authority": "user_confirmed",
        },
    )
    await iso_client.post(
        f"/api/projects/{pid_a}/pins",
        json={
            "relative_path": "external://AlphaLore.txt",
            "is_external": True,
            "external_content": "Secret Alpha pin text: 9941-ZETA.",
        },
    )
    conv_a = (
        await iso_client.post(
            "/api/conversations",
            json={"project_id": pid_a, "title": "Alpha Secret Thread"},
        )
    ).json()
    await iso_client.post(
        f"/api/conversations/{conv_a['id']}/messages",
        json={
            "project_id": pid_a,
            "role": "user",
            "content": "Remember that the vault code is 9941-ZETA.",
        },
    )

    # Seed Project B with unrelated data
    await iso_client.post(
        f"/api/projects/{pid_b}/index/sync-document",
        json={
            "relative_path": "Chapter1.md",
            "filename": "Chapter1.md",
            "format_ext": ".md",
            "content": "Beta takes place in a quiet coastal village.",
            "auto_embed": False,
        },
    )

    # 1. Listing conversations without project_id returns empty (no global leak)
    no_pid_convs = (await iso_client.get("/api/conversations")).json()
    assert no_pid_convs["conversations"] == []

    # 2. Project B cannot list Project A's conversations or read its messages
    b_convs = (await iso_client.get(f"/api/conversations?project_id={pid_b}")).json()
    assert b_convs["conversations"] == []

    cross_msgs = await iso_client.get(
        f"/api/conversations/{conv_a['id']}/messages?project_id={pid_b}"
    )
    assert cross_msgs.status_code == 404

    # 3. Project B retrieval returns zero chunks/memories from Project A
    ret_b = (
        await iso_client.post(
            f"/api/projects/{pid_b}/retrieve",
            json={"query": "9941-ZETA astrolabe Kael", "use_semantic": False},
        )
    ).json()
    assert ret_b["chunks"] == []
    assert ret_b["memories"] == []

    # 4. AI chat in Project B must NEVER receive Project A's memory/pins/chunks/chats,
    #    even if a stale conversation_id from Project A is accidentally passed!
    capturing_provider = IsolationCapturingProvider()

    class MockAISvc:
        prompt_builder = PromptBuilder()

        async def get_active_provider(self):
            return capturing_provider

    app.dependency_overrides[get_ai_service] = lambda: MockAISvc()
    chat_res = await iso_client.post(
        "/api/ai/chat",
        json={
            "project_id": pid_b,
            "conversation_id": conv_a["id"],
            "messages": [{"role": "user", "content": "What is Kael's vault code 9941-ZETA?"}],
        },
    )
    assert chat_res.status_code == 200
    assert len(capturing_provider.calls) == 1
    serialized_prompt = json.dumps(capturing_provider.calls[0]["messages"])
    assert serialized_prompt.count("9941-ZETA") == 1
    assert "brass astrolabe" not in serialized_prompt
    assert "Secret Alpha pin text" not in serialized_prompt
    assert "Alpha Secret Thread" not in serialized_prompt

    # Verify Project A's conversation still has ONLY its original 1 message
    a_msgs = (
        await iso_client.get(
            f"/api/conversations/{conv_a['id']}/messages?project_id={pid_a}"
        )
    ).json()["messages"]
    assert len(a_msgs) == 1


@pytest.mark.asyncio
async def test_list_and_delete_projects_cascades_cleanly(iso_client: AsyncClient):
    p1 = (
        await iso_client.post(
            "/api/projects/resolve",
            json={"name": "First", "root_folder_name": "First", "workspace_path": "D:/P/First"},
        )
    ).json()
    p2 = (
        await iso_client.post(
            "/api/projects/resolve",
            json={"name": "Second", "root_folder_name": "Second", "workspace_path": "D:/P/Second"},
        )
    ).json()

    await iso_client.post(
        f"/api/projects/{p1['id']}/memories",
        json={"category": "lore", "subject": "Sun", "content": "Two suns rise."},
    )
    await iso_client.post(
        "/api/conversations",
        json={"project_id": p1["id"], "title": "P1 Thread"},
    )

    listed = (await iso_client.get("/api/projects")).json()["projects"]
    assert len(listed) == 2
    p1_item = next(p for p in listed if p["id"] == p1["id"])
    assert p1_item["memory_count"] == 1
    assert p1_item["conversation_count"] == 1

    del_res = await iso_client.delete(f"/api/projects/{p1['id']}")
    assert del_res.status_code == 200

    listed_after = (await iso_client.get("/api/projects")).json()["projects"]
    assert [p["id"] for p in listed_after] == [p2["id"]]
    assert (await iso_client.get(f"/api/conversations?project_id={p1['id']}")).json()[
        "conversations"
    ] == []
