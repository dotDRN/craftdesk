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
from ai.providers.ollama_provider import OllamaProvider
from ai.providers.options import AIRequestOptions
from services.orchestrator_service import orchestrator_service
from services.web_search_service import web_search_service, WebSearchResultItem
from api.schemas.ai import InteractRequest, EditorScopePayload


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


class UniversalCapturingProvider:
    """Mock provider supporting both chat_stream and generate_stream while capturing calls."""

    def __init__(self, response_tokens=None):
        self.response_tokens = response_tokens or ["Revised", " ", "aristocratic", " ", "line."]
        self.chat_calls = []
        self.generate_calls = []

    async def chat_stream(self, messages, options=None):
        self.chat_calls.append({"messages": messages, "options": options})
        for tok in self.response_tokens:
            yield tok

    async def generate_stream(self, prompt, system_prompt=None, options=None):
        self.generate_calls.append(
            {"prompt": prompt, "system_prompt": system_prompt, "options": options}
        )
        for tok in self.response_tokens:
            yield tok


@pytest_asyncio.fixture
async def fts_client():
    """In-memory SQLite test client with FTS5 virtual tables and triggers enabled."""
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
async def test_orchestrator_intent_classification():
    """Verify fast deterministic intent routing across all universal capabilities."""
    # 1. Remember intent
    req_rem = InteractRequest(
        prompt="Remember: Captain Vance has a mechanical left hand."
    )
    res_rem = orchestrator_service.classify(req_rem)
    assert res_rem.capability_id == "remember"
    assert "canon_memory" in res_rem.tools_used

    # 2. Edit selection intent
    req_edit = InteractRequest(
        prompt="Rewrite this to sound more menacing",
        editor_scope=EditorScopePayload(
            selected_text="You should not be here.",
            selection_start=10,
            selection_end=34,
        ),
    )
    res_edit = orchestrator_service.classify(req_edit)
    assert res_edit.capability_id == "edit"
    assert res_edit.emits_proposal is True
    assert "proposal_engine" in res_edit.tools_used

    # 3. Create scene intent
    req_create = InteractRequest(
        prompt="Insert a paragraph describing the rain-soaked cobblestones",
        editor_scope=EditorScopePayload(selection_start=120, selection_end=120),
    )
    res_create = orchestrator_service.classify(req_create)
    assert res_create.capability_id == "create"
    assert res_create.proposal_operation == "insert_at_cursor"

    # 4. Online research intent
    req_web = InteractRequest(
        prompt="Search online for 18th century tall ship rigging terminology",
        allow_web_search=True,
    )
    res_web = orchestrator_service.classify(req_web)
    assert res_web.capability_id == "research"
    assert res_web.needs_web_search is True
    assert "web_search" in res_web.tools_used

    # 5. Retrieve workspace lore intent
    req_ret = InteractRequest(
        prompt="Find where the obsidian key was mentioned in earlier chapters?"
    )
    res_ret = orchestrator_service.classify(req_ret)
    assert res_ret.capability_id == "retrieve"


@pytest.mark.asyncio
async def test_capabilities_endpoint(fts_client: AsyncClient):
    """Verify GET /api/ai/capabilities lists all registered pluggable handlers."""
    resp = await fts_client.get("/api/ai/capabilities")
    assert resp.status_code == 200
    caps = resp.json()["capabilities"]
    cap_ids = {c["id"] for c in caps}
    assert {
        "remember",
        "edit",
        "create",
        "research",
        "answer",
    }.issubset(cap_ids)


@pytest.mark.asyncio
async def test_universal_memory_canon_superseding_and_cross_flow_context(
    fts_client: AsyncClient,
):
    """
    End-to-end test proving Universal 5-Tier Memory across:
    1. Story Canon creation & conflict superseding
    2. Persistent SQLite Context Pins
    3. Workspace Document FTS5 indexing
    4. Episodic Conversation Memory (Chat -> Inline Edit Proposal)
    5. Online Web Search grounding
    """
    capturing_provider = UniversalCapturingProvider(
        response_tokens=['"Stand', " aside,", ' peasant,"']
    )

    class MockAIService:
        def __init__(self):
            self.prompt_builder = PromptBuilder()

        async def get_active_provider(self):
            return capturing_provider

    app.dependency_overrides[get_ai_service] = lambda: MockAIService()

    # 1. Create a project
    proj_resp = await fts_client.post(
        "/api/projects/resolve",
        json={
            "name": "Chronicles of Oakhaven",
            "root_folder_name": "oakhaven",
            "workspace_path": "/workspace/oakhaven",
        },
    )
    assert proj_resp.status_code == 200
    project_id = proj_resp.json()["id"]

    # 2. Index a manuscript document
    sync_resp = await fts_client.post(
        f"/api/projects/{project_id}/index/sync-document",
        json={
            "relative_path": "Chapters/Chapter1.md",
            "filename": "Chapter1.md",
            "format_ext": ".md",
            "content": "# Chapter 1\nLady Elara entered the Grand Vault of Oakhaven holding the Sapphire Signet.",
            "last_modified_ms": 1000,
        },
    )
    assert sync_resp.status_code == 200

    # 3. Pin a lore document in SQLite (Tier 1 Persistent Pin)
    pin_resp = await fts_client.post(
        f"/api/projects/{project_id}/pins",
        json={
            "relative_path": "Lore/Nobility.md",
            "is_external": True,
            "external_content": "House Valen nobles never use contractions in formal speech.",
        },
    )
    assert pin_resp.status_code == 200

    # 4. Save an initial canon fact via Universal Interact (Remember intent)
    rem1_resp = await fts_client.post(
        "/api/ai/interact",
        json={
            "project_id": project_id,
            "prompt": "Remember: Currency: Oakhaven uses silver talons.",
            "mode": "remember",
        },
    )
    assert rem1_resp.status_code == 200
    rem1_events = parse_sse_events(rem1_resp.text)
    saved_evt_1 = next(e for e in rem1_events if e["type"] == "memory_saved")
    first_mem_id = saved_evt_1["memory"]["id"]

    # 5. Supersede that canon fact with an updated rule on the same subject ("Currency")
    rem2_resp = await fts_client.post(
        "/api/ai/interact",
        json={
            "project_id": project_id,
            "prompt": "Remember: Currency: Oakhaven now uses golden crowns after the royal decree.",
            "mode": "remember",
        },
    )
    assert rem2_resp.status_code == 200
    rem2_events = parse_sse_events(rem2_resp.text)
    saved_evt_2 = next(e for e in rem2_events if e["type"] == "memory_saved")
    assert saved_evt_2["memory"]["supersedes_id"] == first_mem_id

    # Verify only confirmed canon is active and old canon is superseded
    memories_resp = await fts_client.get(
        f"/api/projects/{project_id}/memories?status=confirmed"
    )
    confirmed_memories = memories_resp.json()["memories"]
    assert len(confirmed_memories) == 1
    assert "golden crowns" in confirmed_memories[0]["content"]

    # 6. Have a chat discussion in `/api/ai/interact` to establish Episodic Memory
    chat_resp = await fts_client.post(
        "/api/ai/interact",
        json={
            "project_id": project_id,
            "prompt": "In this scene, make sure Lady Elara references the Sapphire Signet and speaks coldly.",
            "mode": "ask",
        },
    )
    assert chat_resp.status_code == 200

    # 7. Now perform an inline selection edit in a completely separate request
    # and verify that Tier 1 (Pin), Tier 2 (Canon), Tier 3 (RAG), and Tier 5 (Recent Chat)
    # are ALL assembled into the prompt AND a Proposal event is emitted!
    capturing_provider.chat_calls.clear()
    capturing_provider.generate_calls.clear()

    edit_resp = await fts_client.post(
        "/api/ai/interact",
        json={
            "project_id": project_id,
            "prompt": "Rewrite Lady Elara's dialogue at the vault gate",
            "editor_scope": {
                "document_path": "Chapters/Chapter2.md",
                "selected_text": '"Let me in right now," Elara said.',
                "selection_start": 42,
                "selection_end": 76,
            },
        },
    )
    assert edit_resp.status_code == 200
    edit_events = parse_sse_events(edit_resp.text)

    event_types = [e["type"] for e in edit_events]
    assert "intent" in event_types
    assert "context_manifest" in event_types
    assert "proposal" in event_types
    assert edit_events[-1]["type"] == "done"

    proposal_evt = next(e for e in edit_events if e["type"] == "proposal")
    assert proposal_evt["operation_type"] == "replace_selection"
    assert proposal_evt["document_path"] == "Chapters/Chapter2.md"
    assert proposal_evt["proposed_text"] == '"Stand aside, peasant,"'

    # Inspect the prompt sent to the LLM to verify Universal 5-Tier Memory assembly
    assert len(capturing_provider.generate_calls) == 1
    built_prompt = capturing_provider.generate_calls[0]["prompt"]
    # Tier 1 Pin:
    assert "House Valen nobles never use contractions" in built_prompt
    # Tier 2 Confirmed Canon (and NOT the superseded silver talons):
    assert "golden crowns" in built_prompt
    assert "silver talons" not in built_prompt
    # Tier 3 Manuscript RAG chunk:
    assert "Sapphire Signet" in built_prompt
    # Tier 5 Episodic Conversation Memory from prior chat turn:
    assert "speaks coldly" in built_prompt


@pytest.mark.asyncio
async def test_online_web_search_integration(fts_client: AsyncClient):
    """Verify online research capability distills query, fetches web results, and injects Tier 4 citations."""
    capturing_provider = UniversalCapturingProvider(
        response_tokens=["Victorian", " gas", " lamps", " operated", " at", " low", " pressure."]
    )

    class MockAIService:
        def __init__(self):
            self.prompt_builder = PromptBuilder()

        async def get_active_provider(self):
            return capturing_provider

    app.dependency_overrides[get_ai_service] = lambda: MockAIService()

    async def mock_search_fn(query: str, max_results: int):
        return [
            WebSearchResultItem(
                title="Victorian Gas Lighting History",
                url="https://example.org/victorian-gas-lamps",
                snippet="Coal gas street lamps in 1880 London operated at 2 to 3 inches of water column pressure.",
                source="mock_search",
            )
        ]

    web_search_service.set_mock_search_fn(mock_search_fn)
    try:
        proj_resp = await fts_client.post(
            "/api/projects/resolve",
            json={
                "name": "Gaslight Mystery",
                "root_folder_name": "gaslight",
                "workspace_path": "/workspace/gaslight",
            },
        )
        project_id = proj_resp.json()["id"]

        resp = await fts_client.post(
            "/api/ai/interact",
            json={
                "project_id": project_id,
                "prompt": "Search online for 1880 London coal gas street lamp pressure",
                "allow_web_search": True,
            },
        )
        assert resp.status_code == 200
        events = parse_sse_events(resp.text)

        web_evt = next(e for e in events if e["type"] == "web_sources")
        assert len(web_evt["results"]) == 1
        assert web_evt["results"][0]["url"] == "https://example.org/victorian-gas-lamps"

        # Verify Tier 4 web evidence was injected into the LLM system prompt
        assert len(capturing_provider.chat_calls) == 1
        sys_msg = capturing_provider.chat_calls[0]["messages"][0]["content"]
        assert "Victorian Gas Lighting History" in sys_msg
        assert "water column pressure" in sys_msg
    finally:
        web_search_service.set_mock_search_fn(None)


@pytest.mark.asyncio
async def test_ollama_provider_chat_payload_and_num_ctx():
    """Verify OllamaProvider._build_chat_payload includes multi-turn messages and num_ctx."""
    provider = OllamaProvider(base_url="http://localhost:11434", model="llama3.2")
    messages = [
        {"role": "system", "content": "You are an editor."},
        {"role": "user", "content": "Hello"},
    ]
    payload = provider._build_chat_payload(
        messages,
        stream=True,
        options=AIRequestOptions(temperature=0.4, num_ctx=16384, think=False),
    )
    assert payload["model"] == "llama3.2"
    assert payload["messages"] == messages
    assert payload["stream"] is True
    assert payload["options"]["temperature"] == 0.4
    assert payload["options"]["num_ctx"] == 16384
    assert payload["think"] is False


@pytest.mark.asyncio
async def test_cross_document_docx_and_cross_conversation_universal_memory(
    fts_client: AsyncClient,
):
    """
    Verifies that:
    1. Syncing a .docx document (even if passed as CanonicalDocument JSON AST) extracts clean prose.
    2. Drafting a scene in AI Chat (/api/ai/chat) is accessible from the Interaction Bar (/api/ai/interact)
       even when the Interaction Bar passes a different/unpersisted conversation_id and cursor-at-zero (0, 0).
    3. Asking about other documents in the workspace includes the Workspace Document Inventory and
       passages from all other indexed files (Ch 1.docx, New Ch.md, Ch 1.md).
    """
    capturing_provider = UniversalCapturingProvider(
        response_tokens=[
            "The",
            " dark",
            " forest",
            " scene",
            " features",
            " a",
            " cloaked",
            " figure",
            " by",
            " the",
            " stream.",
        ]
    )

    class MockAIService:
        def __init__(self):
            self.prompt_builder = PromptBuilder()

        async def get_active_provider(self):
            return capturing_provider

    app.dependency_overrides[get_ai_service] = lambda: MockAIService()

    # 1. Resolve project
    proj_resp = await fts_client.post(
        "/api/projects/resolve",
        json={
            "name": "AI app testing",
            "root_folder_name": "AI app testing",
            "workspace_path": "D:/AI app testing",
        },
    )
    assert proj_resp.status_code == 200
    project_id = proj_resp.json()["id"]

    # 2. Index Ch 1.docx (passing CanonicalDocument JSON to verify automatic plain-text sanitization)
    docx_json = json.dumps(
        {
            "type": "document",
            "children": [
                {
                    "type": "heading",
                    "level": 1,
                    "children": [{"type": "text", "text": "Chapter One"}],
                },
                {
                    "type": "paragraph",
                    "children": [
                        {
                            "type": "text",
                            "text": "Aria stood at the edge of the obsidian cliff in Ch 1 docx.",
                        }
                    ],
                },
            ],
        }
    )
    await fts_client.post(
        f"/api/projects/{project_id}/index/sync-document",
        json={
            "relative_path": "Ch 1.docx",
            "filename": "Ch 1.docx",
            "format_ext": ".docx",
            "content": docx_json,
            "last_modified_ms": 1000,
        },
    )

    # 3. Index New Ch.md and Ch 1.md
    await fts_client.post(
        f"/api/projects/{project_id}/index/sync-document",
        json={
            "relative_path": "New Ch.md",
            "filename": "New Ch.md",
            "format_ext": ".md",
            "content": "The lanterns flickered along the misty canal in New Ch.",
            "last_modified_ms": 1000,
        },
    )
    await fts_client.post(
        f"/api/projects/{project_id}/index/sync-document",
        json={
            "relative_path": "Ch 1.md",
            "filename": "Ch 1.md",
            "format_ext": ".md",
            "content": "Opening notes for Chapter 1 markdown file.",
            "last_modified_ms": 1000,
        },
    )

    # 4. Simulate drafting a scene in AI Chat (/api/ai/chat) without passing conversation_id
    chat_resp = await fts_client.post(
        "/api/ai/chat",
        json={
            "project_id": project_id,
            "messages": [
                {
                    "role": "user",
                    "content": "Write a sample scene for this novel in the dark forest.",
                }
            ],
        },
    )
    assert chat_resp.status_code == 200

    # 5. Now switch to the Interaction Bar (/api/ai/interact) on Ch 1.md with cursor at (0, 0)
    # and an unpersisted frontend conversation_id, and ask about the other files and the AI Chat scene!
    capturing_provider.chat_calls.clear()
    interact_resp = await fts_client.post(
        "/api/ai/interact",
        json={
            "project_id": project_id,
            "conversation_id": "unpersisted-local-conv-id",
            "prompt": "Check the other documents in my workspace and the scene we wrote in the AI chat.",
            "mode": "auto",
            "editor_scope": {
                "document_path": "Ch 1.md",
                "scope_type": "full_document",
                "selection_start": 0,
                "selection_end": 0,
                "surrounding_after": "Opening notes for Chapter 1 markdown file.",
                "active_document_excerpt": "Opening notes for Chapter 1 markdown file. Additional paragraph in active doc.",
            },
        },
    )
    assert interact_resp.status_code == 200
    assert len(capturing_provider.chat_calls) == 1
    sys_prompt = capturing_provider.chat_calls[0]["messages"][0]["content"]

    # Verify Workspace Document Inventory lists all 3 files
    assert "WORKSPACE DOCUMENT INVENTORY (3 files indexed)" in sys_prompt
    assert "Ch 1.docx" in sys_prompt
    assert "New Ch.md" in sys_prompt
    assert "Ch 1.md" in sys_prompt

    # Verify sanitized plain text from Ch 1.docx and New Ch.md are both present (and NOT raw JSON)
    assert "Aria stood at the edge of the obsidian cliff in Ch 1 docx." in sys_prompt
    assert '{"type":"document"' not in sys_prompt
    assert "The lanterns flickered along the misty canal in New Ch." in sys_prompt

    # Verify active_document_excerpt was NOT skipped despite selection_start=0, selection_end=0
    assert "Additional paragraph in active doc." in sys_prompt

    # Verify the scene drafted in AI Chat (/api/ai/chat) is present in the Interaction Bar context!
    assert "cloaked figure by the stream" in sys_prompt


@pytest.mark.asyncio
async def test_stream_interaction_aborts_cleanly_on_disconnect():
    """Verify stream_interaction halts immediately when is_disconnected returns True."""
    capturing_provider = UniversalCapturingProvider(
        response_tokens=["Token1 ", "Token2 ", "Token3 ", "Token4 "]
    )

    class MockAIService:
        def __init__(self):
            self.prompt_builder = PromptBuilder()

        async def get_active_provider(self):
            return capturing_provider

    token_count = 0

    async def disconnect_after_first_token() -> bool:
        return token_count >= 1

    req = InteractRequest(prompt="Write a long story")
    emitted_events = []
    async for chunk in orchestrator_service.stream_interaction(
        session=None,
        req=req,
        ai_service=MockAIService(),
        is_disconnected=disconnect_after_first_token,
    ):
        for evt in parse_sse_events(chunk):
            if evt["type"] == "token":
                token_count += 1
            emitted_events.append(evt)

    token_events = [e for e in emitted_events if e["type"] == "token"]
    assert len(token_events) == 1
    assert not any(e["type"] == "done" for e in emitted_events)
