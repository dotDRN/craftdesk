import json
import pytest
import pytest_asyncio
from httpx import AsyncClient, ASGITransport
from sqlalchemy import event, select, text
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker, AsyncSession

from app.main import app
from database.database import Base, FTS5_INITIALIZATION_STATEMENTS
from api.dependencies import get_db, get_ai_service
from ai.prompt_builder import PromptBuilder
from models.conversation import Message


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


class MatrixCapturingProvider:
    """Captures chat_stream and generate_stream calls including AIRequestOptions."""

    def __init__(self, tokens=None):
        self.tokens = tokens or ["Verified", " ", "response."]
        self.chat_calls = []
        self.generate_calls = []

    async def chat_stream(self, messages, options=None):
        self.chat_calls.append({"messages": messages, "options": options})
        for tok in self.tokens:
            yield tok

    async def generate_stream(self, prompt, system_prompt=None, options=None):
        self.generate_calls.append(
            {"prompt": prompt, "system_prompt": system_prompt, "options": options}
        )
        for tok in self.tokens:
            yield tok


@pytest_asyncio.fixture
async def matrix_client():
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
        yield ac, test_sessionmaker

    app.dependency_overrides.clear()
    await test_engine.dispose()


@pytest.mark.asyncio
async def test_chat_attached_docx_without_project_id_has_universal_framing_and_num_ctx(
    matrix_client,
):
    ac, _ = matrix_client
    provider = MatrixCapturingProvider(tokens=["The", " ", "watch", " ", "is", " ", "brass."])

    class MockAIService:
        def __init__(self):
            self.prompt_builder = PromptBuilder()

        async def get_active_provider(self):
            return provider

    app.dependency_overrides[get_ai_service] = lambda: MockAIService()

    resp = await ac.post(
        "/api/ai/chat",
        json={
            "messages": [
                {"role": "user", "content": "Summarize the attached docx file."}
            ],
            "context": "=== FILE: Chronometer.docx ===\nThe pocket watch is made of tarnished brass and stops at 3:14.",
            "active_doc_path": "Draft.md",
            "active_document_excerpt": "Opening paragraph of Draft markdown.",
        },
    )
    assert resp.status_code == 200
    events = parse_sse_events(resp.text)
    assert not any(e["type"] == "context_manifest" for e in events)
    assert events[-1]["type"] == "done"

    assert len(provider.chat_calls) == 1
    call = provider.chat_calls[0]
    assert call["options"].num_ctx == 12288
    assert call["options"].temperature == 0.25
    sys_content = call["messages"][0]["content"]
    user_content = call["messages"][-1]["content"]
    assert "NEVER claim you cannot access, open, or read attached files" in sys_content
    assert "=== ATTACHED & PINNED CONTEXT FILES (PROVIDED IN USER MESSAGE) ===" in sys_content
    assert "Chronometer.docx" in sys_content
    # Attached file body is sent ONCE in user_content (not duplicated in sys_content)
    assert "tarnished brass" not in sys_content
    assert "Opening paragraph of Draft markdown." in sys_content
    assert "<attached_context_files" in user_content
    assert "Chronometer.docx" in user_content
    assert "tarnished brass" in user_content
    assert (sys_content + user_content).count("tarnished brass") == 1


@pytest.mark.asyncio
async def test_pins_external_and_workspace_chunks_and_deduplication(matrix_client):
    ac, _ = matrix_client
    provider = MatrixCapturingProvider()

    class MockAIService:
        def __init__(self):
            self.prompt_builder = PromptBuilder()

        async def get_active_provider(self):
            return provider

    app.dependency_overrides[get_ai_service] = lambda: MockAIService()

    proj_resp = await ac.post(
        "/api/projects/resolve",
        json={"name": "PinMatrix", "root_folder_name": "PinMatrix"},
    )
    project_id = proj_resp.json()["id"]

    # Index a multi-chunk workspace .docx document
    long_p1 = "# Part One\n" + ("Alpha lighthouse secret. " * 220)
    long_p2 = "\n\n# Part Two\nBeta submarine tunnel secret."
    await ac.post(
        f"/api/projects/{project_id}/index/sync-document",
        json={
            "relative_path": "Lore/Atlas.docx",
            "filename": "Atlas.docx",
            "format_ext": ".docx",
            "content": long_p1 + long_p2,
            "last_modified_ms": 1000,
        },
    )

    # Pin workspace file WITHOUT external_content (Tier 1C should load its DocumentChunks)
    await ac.post(
        f"/api/projects/{project_id}/pins",
        json={
            "relative_path": "Lore/Atlas.docx",
            "is_external": False,
            "external_content": None,
        },
    )

    # Pin external uploaded file WITH external_content
    await ac.post(
        f"/api/projects/{project_id}/pins",
        json={
            "relative_path": "external://Brief.docx",
            "is_external": True,
            "external_content": "External brief: Admiral Thorne carries a cipher ring.",
        },
    )

    # Also pass Brief.docx in explicit_context to test deduplication by basename
    resp = await ac.post(
        "/api/ai/chat",
        json={
            "project_id": project_id,
            "messages": [{"role": "user", "content": "What is in Atlas.docx and Brief.docx?"}],
            "context": "=== FILE: Brief.docx ===\nExternal brief: Admiral Thorne carries a cipher ring.",
        },
    )
    assert resp.status_code == 200
    assert len(provider.chat_calls) == 1
    sys_content = provider.chat_calls[0]["messages"][0]["content"]
    user_content = provider.chat_calls[0]["messages"][-1]["content"]
    combined_sent = sys_content + "\n" + user_content

    # Workspace pin loaded from chunks in ascending order in user_content (not duplicated in sys_content)
    assert "=== ATTACHED & PINNED CONTEXT FILES (PROVIDED IN USER MESSAGE) ===" in sys_content
    assert "=== PINNED FILE: Lore/Atlas.docx ===" in user_content
    assert "Alpha lighthouse secret." in user_content
    assert "Beta submarine tunnel secret." in user_content
    assert user_content.index("Alpha lighthouse secret.") < user_content.index(
        "Beta submarine tunnel secret."
    )

    # External pin deduplicated (appears only once via explicit_context, not duplicated as PINNED FILE or in sys_content)
    assert combined_sent.count("Admiral Thorne carries a cipher ring.") == 1


@pytest.mark.asyncio
async def test_remember_in_chat_and_universal_memory_across_all_surfaces(matrix_client):
    ac, sessionmaker = matrix_client
    provider = MatrixCapturingProvider(tokens=["Silver", " ", "compass", " ", "reply."])

    class MockAIService:
        def __init__(self):
            self.prompt_builder = PromptBuilder()

        async def get_active_provider(self):
            return provider

    app.dependency_overrides[get_ai_service] = lambda: MockAIService()

    proj_resp = await ac.post(
        "/api/projects/resolve",
        json={"name": "UniversalMemory", "root_folder_name": "UniversalMemory"},
    )
    project_id = proj_resp.json()["id"]

    # 1. Remember in AI Chat (/api/ai/chat)
    rem_resp = await ac.post(
        "/api/ai/chat",
        json={
            "project_id": project_id,
            "messages": [
                {
                    "role": "user",
                    "content": "Remember: Captain Mora: Mora refuses to sail during a blood moon.",
                }
            ],
        },
    )
    assert rem_resp.status_code == 200
    rem_events = parse_sse_events(rem_resp.text)
    assert any(e["type"] == "memory_saved" for e in rem_events)
    conv_id = rem_events[-1]["conversation_id"]

    # 2. Discuss a unique secret in AI Chat (/api/ai/chat)
    provider.tokens = ["We", " ", "named", " ", "the", " ", "cipher", " ", "Orion-9."]
    chat_resp = await ac.post(
        "/api/ai/chat",
        json={
            "project_id": project_id,
            "conversation_id": conv_id,
            "messages": [
                {
                    "role": "user",
                    "content": "Let's establish a secret code word for Chapter 4: Velvet Meridian.",
                }
            ],
        },
    )
    assert chat_resp.status_code == 200

    # 3. Query from Bottom Interaction Bar (/api/ai/interact) with prior messages + new prompt
    provider.chat_calls.clear()
    provider.tokens = ["Using", " ", "Velvet", " ", "Meridian."]
    interact_resp = await ac.post(
        "/api/ai/interact",
        json={
            "project_id": project_id,
            "prompt": "What was the secret code word from AI chat?",
            "mode": "ask",
            "messages": [{"role": "user", "content": "Earlier unrelated note."}],
        },
    )
    assert interact_resp.status_code == 200
    assert len(provider.chat_calls) == 1
    interact_msgs = provider.chat_calls[0]["messages"]
    assert interact_msgs[-1]["content"] == "What was the secret code word from AI chat?"
    interact_sys = interact_msgs[0]["content"]
    assert "Mora refuses to sail during a blood moon." in interact_sys
    assert "Velvet Meridian" in interact_sys
    assert "Orion-9" in interact_sys

    # 4. Inline Rewrite (/api/ai/rewrite) receives canon + episodic memory + num_ctx=12288 + persists receipt
    provider.generate_calls.clear()
    provider.tokens = ["Mora", " ", "anchored", " ", "the", " ", "ship."]
    rewrite_resp = await ac.post(
        "/api/ai/rewrite",
        json={
            "project_id": project_id,
            "conversation_id": conv_id,
            "selection": "Mora set sail under the crimson moon.",
            "instruction": "Align with Story Canon and secret code.",
        },
    )
    assert rewrite_resp.status_code == 200
    assert len(provider.generate_calls) == 1
    rw_call = provider.generate_calls[0]
    assert rw_call["options"].num_ctx == 12288
    assert "Mora refuses to sail during a blood moon." in rw_call["prompt"]
    assert "Velvet Meridian" in rw_call["prompt"]

    # Verify context_receipt was persisted in SQLite for both chat & rewrite assistant turns
    async with sessionmaker() as s:
        res = await s.execute(
            select(Message).where(
                Message.project_id == project_id, Message.role == "assistant"
            )
        )
        asst_msgs = list(res.scalars().all())
        receipts = [
            json.loads(m.context_receipt_json or "{}")
            for m in asst_msgs
            if m.task_type in ("answer", "edit")
        ]
        assert len(receipts) >= 2
        assert all("sources" in r and len(r["sources"]) > 0 for r in receipts)


@pytest.mark.asyncio
async def test_stale_refusal_filtering_and_attachment_injection_clean_persistence(
    matrix_client,
):
    ac, sessionmaker = matrix_client
    provider = MatrixCapturingProvider(tokens=["Operation", " ", "Cobalt", " ", "Horizon."])

    class MockAIService:
        def __init__(self):
            self.prompt_builder = PromptBuilder()

        async def get_active_provider(self):
            return provider

    app.dependency_overrides[get_ai_service] = lambda: MockAIService()

    proj_resp = await ac.post(
        "/api/projects/resolve",
        json={"name": "RefusalGuard", "root_folder_name": "RefusalGuard"},
    )
    project_id = proj_resp.json()["id"]

    # Seed an old thread containing stale refusal boilerplate in SQLite
    c_resp = await ac.post(
        "/api/conversations",
        json={"project_id": project_id, "title": "Old Poisoned Thread"},
    )
    poisoned_conv_id = c_resp.json()["id"]
    await ac.post(
        f"/api/conversations/{poisoned_conv_id}/messages",
        json={
            "project_id": project_id,
            "role": "user",
            "content": "Read the context file and give a summary.",
        },
    )
    await ac.post(
        f"/api/conversations/{poisoned_conv_id}/messages",
        json={
            "project_id": project_id,
            "role": "assistant",
            "content": "I am unable to directly access or read external files, including the context file you mentioned.",
        },
    )

    # 1. Send /api/ai/chat in a NEW thread with an attached file; stale refusal must NOT leak into Tier 3B or Tier 5
    provider.chat_calls.clear()
    chat_resp = await ac.post(
        "/api/ai/chat",
        json={
            "project_id": project_id,
            "conversation_id": "fresh-thread-001",
            "messages": [
                {
                    "role": "assistant",
                    "content": "I'm unable to access or read files that are attached to this conversation.",
                },
                {"role": "user", "content": "Read the attached file and give a summary."},
            ],
            "context": "=== FILE: Brief.docx ===\nOperation Cobalt Horizon launches from Reykjavik.",
        },
    )
    assert chat_resp.status_code == 200
    assert len(provider.chat_calls) == 1
    sent_msgs = provider.chat_calls[0]["messages"]
    assert "unable to directly access or read external files" not in sent_msgs[0]["content"]
    assert "Earlier assistant reply omitted" in sent_msgs[1]["content"]
    assert "<attached_context_files" in sent_msgs[-1]["content"]
    assert "Operation Cobalt Horizon launches from Reykjavik." in sent_msgs[-1]["content"]

    # Verify DB persisted ONLY the clean user prompt, NOT the <attached_context_files> wrapper
    async with sessionmaker() as s:
        res = await s.execute(
            select(Message).where(
                Message.conversation_id == "fresh-thread-001", Message.role == "user"
            )
        )
        saved_user = res.scalars().first()
        assert saved_user is not None
        assert saved_user.content == "Read the attached file and give a summary."

    # 2. Send /api/ai/interact with poisoned prior messages + explicit_context
    provider.chat_calls.clear()
    interact_resp = await ac.post(
        "/api/ai/interact",
        json={
            "project_id": project_id,
            "prompt": "Summarize the attached brief.",
            "mode": "ask",
            "explicit_context": "=== FILE: Brief.docx ===\nOperation Cobalt Horizon launches from Reykjavik.",
            "messages": [
                {
                    "role": "assistant",
                    "content": "I cannot read attached files directly.",
                },
            ],
        },
    )
    assert interact_resp.status_code == 200
    assert len(provider.chat_calls) == 1
    int_msgs = provider.chat_calls[0]["messages"]
    assert "Earlier assistant reply omitted" in int_msgs[1]["content"]
    assert "<attached_context_files" in int_msgs[-1]["content"]
    assert "Operation Cobalt Horizon" in int_msgs[-1]["content"]


@pytest.mark.asyncio
async def test_rewrite_without_project_id_and_context_extract_endpoint(matrix_client):
    import base64
    import io
    import zipfile

    ac, _ = matrix_client
    provider = MatrixCapturingProvider(tokens=["Clean", " ", "rewrite."])

    class MockAIService:
        def __init__(self):
            self.prompt_builder = PromptBuilder()

        async def get_active_provider(self):
            return provider

    app.dependency_overrides[get_ai_service] = lambda: MockAIService()

    # 1. /api/ai/rewrite without project_id still assembles req.context
    rw_resp = await ac.post(
        "/api/ai/rewrite",
        json={
            "selection": "She walked into the room.",
            "instruction": "Mention the cobalt pendant.",
            "context": "=== FILE: Lore.md ===\nMiriam always wears a glowing cobalt pendant.",
        },
    )
    assert rw_resp.status_code == 200
    rw_events = parse_sse_events(rw_resp.text)
    assert rw_events[-1]["type"] == "done"
    assert len(provider.generate_calls) == 1
    assert "glowing cobalt pendant" in provider.generate_calls[0]["prompt"]

    # 2. POST /api/context/extract extracts paragraphs, table cells, and <w:txbxContent> textboxes from .docx
    doc_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        "<w:body>"
        "<w:p><w:r><w:t>Body Paragraph Alpha</w:t></w:r></w:p>"
        "<w:tbl><w:tr>"
        "<w:tc><w:p><w:r><w:t>Cell One</w:t></w:r></w:p></w:tc>"
        "<w:tc><w:p><w:r><w:t>Cell Two</w:t></w:r></w:p></w:tc>"
        "</w:tr></w:tbl>"
        "<w:p><w:r><w:pict><w:txbxContent>"
        "<w:p><w:r><w:t>Textbox Secret 774</w:t></w:r></w:p>"
        "</w:txbxContent></w:pict></w:r></w:p>"
        "</w:body></w:document>"
    )
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("word/document.xml", doc_xml.encode("utf-8"))
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")

    ext_resp = await ac.post(
        "/api/context/extract",
        json={"filename": "ComplexDoc.docx", "content_base64": b64},
    )
    assert ext_resp.status_code == 200
    ext_data = ext_resp.json()
    assert "Body Paragraph Alpha" in ext_data["text"]
    assert "Cell One | Cell Two" in ext_data["text"]
    assert "Textbox Secret 774" in ext_data["text"]


@pytest.mark.asyncio
async def test_large_attached_document_uses_query_aware_excerpts_and_reports_context_usage(
    matrix_client,
):
    ac, _ = matrix_client
    provider = MatrixCapturingProvider(tokens=["October", " ", "19,", " ", "1987."])

    class MockAIService:
        def __init__(self):
            self.prompt_builder = PromptBuilder()

        async def get_active_provider(self):
            return provider

    app.dependency_overrides[get_ai_service] = lambda: MockAIService()

    # Build a >12,000-token attached document where the key fact is near the very end
    filler_sections = [
        f"## Section {i}\n"
        + ("Routine expedition log entry covering weather, rations, and equipment maintenance. " * 24)
        for i in range(1, 35)
    ]
    target_section = (
        "\n\n## Appendix Z: Classified Launch Record\n"
        "Project Silverwing launched on October 19, 1987 from Hangar 4B under Commander Sato."
    )
    huge_doc = "\n\n".join(filler_sections) + target_section

    resp = await ac.post(
        "/api/ai/chat",
        json={
            "messages": [
                {
                    "role": "user",
                    "content": "When did Project Silverwing launch and who commanded it?",
                }
            ],
            "context": f"=== FILE: MissionArchive.docx ===\n{huge_doc}",
            "include_context_usage": True,
        },
    )
    assert resp.status_code == 200
    events = parse_sse_events(resp.text)
    usage_events = [e for e in events if e["type"] == "context_usage"]
    assert len(usage_events) == 1
    usage = usage_events[0]
    assert usage["context_window"] == 12288
    assert usage["prompt_tokens"] < 12288
    assert usage["truncated"] is True
    assert 0 < usage["coverage_percent"] < 100
    assert usage["file_coverage"][0]["name"] == "MissionArchive.docx"

    assert len(provider.chat_calls) == 1
    call = provider.chat_calls[0]
    assert call["options"].temperature == 0.25
    user_content = call["messages"][-1]["content"]
    assert "Project Silverwing launched on October 19, 1987" in user_content
    assert "Commander Sato" in user_content


@pytest.mark.asyncio
async def test_docx_extractor_handles_tracked_changes_and_table_pipes(matrix_client):
    import base64
    import io
    import zipfile

    ac, _ = matrix_client
    doc_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        "<w:body>"
        "<w:p>"
        "<w:r><w:t>Approved </w:t></w:r>"
        "<w:ins><w:r><w:t>inserted clause</w:t></w:r></w:ins>"
        "<w:del><w:r><w:t>deleted draft</w:t></w:r></w:del>"
        "</w:p>"
        "<w:tbl><w:tr>"
        "<w:tc><w:p><w:r><w:t>Column A</w:t></w:r></w:p></w:tc>"
        "<w:tc><w:p><w:r><w:t>Column B</w:t></w:r></w:p></w:tc>"
        "</w:tr></w:tbl>"
        "</w:body></w:document>"
    )
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("word/document.xml", doc_xml.encode("utf-8"))
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")

    ext_resp = await ac.post(
        "/api/context/extract",
        json={"filename": "TrackChanges.docx", "content_base64": b64},
    )
    assert ext_resp.status_code == 200
    text_out = ext_resp.json()["text"]
    assert "Approved inserted clause" in text_out
    assert "deleted draft" not in text_out
    assert "Column A | Column B" in text_out


@pytest.mark.asyncio
async def test_chat_does_not_duplicate_active_history_in_tier5(matrix_client):
    ac, _ = matrix_client
    provider = MatrixCapturingProvider(tokens=["Noted."])

    class MockAIService:
        def __init__(self):
            self.prompt_builder = PromptBuilder()

        async def get_active_provider(self):
            return provider

    app.dependency_overrides[get_ai_service] = lambda: MockAIService()

    proj_resp = await ac.post(
        "/api/projects/resolve",
        json={"name": "HistoryDedup", "root_folder_name": "HistoryDedup"},
    )
    project_id = proj_resp.json()["id"]

    await ac.post(
        f"/api/projects/{project_id}/memories",
        json={
            "category": "lore",
            "subject": "Beacon",
            "content": "The northern beacon burns blue.",
            "authority": "user_confirmed",
        },
    )

    c_resp = await ac.post(
        "/api/conversations",
        json={"project_id": project_id, "title": "History Thread"},
    )
    conv_id = c_resp.json()["id"]
    prior_user_text = "Unique prior question Zeta-42."
    prior_asst_text = "Unique prior answer Omega-99."
    await ac.post(
        f"/api/conversations/{conv_id}/messages",
        json={"project_id": project_id, "role": "user", "content": prior_user_text},
    )
    await ac.post(
        f"/api/conversations/{conv_id}/messages",
        json={"project_id": project_id, "role": "assistant", "content": prior_asst_text},
    )

    resp = await ac.post(
        "/api/ai/chat",
        json={
            "project_id": project_id,
            "conversation_id": conv_id,
            "messages": [
                {"role": "user", "content": prior_user_text},
                {"role": "assistant", "content": prior_asst_text},
                {"role": "user", "content": "Follow up on Omega-99."},
            ],
        },
    )
    assert resp.status_code == 200
    assert len(provider.chat_calls) == 1
    sent_messages = provider.chat_calls[0]["messages"]
    assert sent_messages[0]["role"] == "system"
    sys_content = sent_messages[0]["content"]
    assert "The northern beacon burns blue." in sys_content
    assert prior_user_text not in sys_content
    assert prior_asst_text not in sys_content
