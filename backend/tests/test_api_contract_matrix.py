import base64
import io
import time
import uuid
import zipfile

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy import event, select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

import models  # noqa: F401
from ai.providers.ollama_provider import OllamaProvider
from api.dependencies import get_db
from app.main import app
from config.credential_vault import decrypt_api_key, encrypt_api_key
from database.database import AIProvider, Base, FTS5_INITIALIZATION_STATEMENTS
from models.usage import AIUsageLog
from retrieval.abstract_worker import abstract_worker
from retrieval.embedding_worker import embedding_worker
from retrieval.vector_service import vector_search_service
from services.quota_service import quota_service
from services.runtime_settings_service import (
    RuntimeSettingsModel,
    set_cached_runtime_settings_for_test,
)


@pytest_asyncio.fixture
async def api_env(monkeypatch):
    set_cached_runtime_settings_for_test(RuntimeSettingsModel())
    vector_search_service.invalidate_project_cache()
    monkeypatch.setattr(embedding_worker, "enqueue_project", lambda *_a, **_kw: None)
    monkeypatch.setattr(abstract_worker, "enqueue_document", lambda *_a, **_kw: None)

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


def _build_test_docx_bytes() -> bytes:
    ns = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
    header_xml = f"""<?xml version="1.0" encoding="UTF-8"?>
<w:hdr xmlns:w="{ns}">
  <w:p><w:r><w:t>Chronicles Header</w:t></w:r></w:p>
</w:hdr>"""
    doc_xml = f"""<?xml version="1.0" encoding="UTF-8"?>
<w:document xmlns:w="{ns}">
  <w:body>
    <w:p>
      <w:r><w:t>Opening line.</w:t></w:r>
      <w:hyperlink><w:r><w:t> Visit Archive</w:t></w:r></w:hyperlink>
      <w:del><w:r><w:t> Deleted Draft</w:t></w:r></w:del>
    </w:p>
    <w:p>
      <w:r><w:drawing><w:txbxContent><w:p><w:r><w:t>Sidebar Note</w:t></w:r></w:p></w:txbxContent></w:drawing></w:r>
    </w:p>
    <w:tbl>
      <w:tr>
        <w:tc><w:p><w:r><w:t>Character</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>Role</w:t></w:r></w:p></w:tc>
      </w:tr>
      <w:tr>
        <w:tc><w:p><w:r><w:t>Elena</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>Archivist</w:t></w:r></w:p></w:tc>
      </w:tr>
    </w:tbl>
  </w:body>
</w:document>"""
    footnotes_xml = f"""<?xml version="1.0" encoding="UTF-8"?>
<w:footnotes xmlns:w="{ns}">
  <w:footnote w:id="1"><w:p><w:r><w:t>Footnote Canon Detail</w:t></w:r></w:p></w:footnote>
</w:footnotes>"""
    footer_xml = f"""<?xml version="1.0" encoding="UTF-8"?>
<w:ftr xmlns:w="{ns}">
  <w:p><w:r><w:t>Page Footer</w:t></w:r></w:p>
</w:ftr>"""

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("word/header1.xml", header_xml)
        zf.writestr("word/document.xml", doc_xml)
        zf.writestr("word/footnotes.xml", footnotes_xml)
        zf.writestr("word/footer1.xml", footer_xml)
    return buf.getvalue()


@pytest.mark.asyncio
async def test_route_inventory_and_cors_headers(api_env):
    client, _ = api_env

    mounted = set()
    openapi_paths = app.openapi().get("paths", {})
    for path, path_item in openapi_paths.items():
        for method in path_item.keys():
            upper = method.upper()
            if upper in {"GET", "POST", "PUT", "PATCH", "DELETE"}:
                mounted.add((upper, path))

    expected_routes = {
        ("GET", "/health"),
        ("GET", "/api/health"),
        ("GET", "/api/hello"),
        ("GET", "/api/ai/capabilities"),
        ("GET", "/api/ai/tools"),
        ("POST", "/api/ai/interact"),
        ("POST", "/api/ai/interact/continue"),
        ("POST", "/api/ai/rewrite"),
        ("POST", "/api/ai/chat"),
        ("POST", "/api/context/extract"),
        ("GET", "/api/conversations"),
        ("POST", "/api/conversations"),
        ("GET", "/api/conversations/{conversation_id}/messages"),
        ("POST", "/api/conversations/{conversation_id}/messages"),
        ("PATCH", "/api/conversations/{conversation_id}"),
        ("DELETE", "/api/conversations/{conversation_id}/messages"),
        ("DELETE", "/api/conversations/{conversation_id}/summary"),
        ("DELETE", "/api/conversations/{conversation_id}"),
        ("POST", "/api/conversations/import"),
        ("GET", "/api/projects"),
        ("POST", "/api/projects/resolve"),
        ("GET", "/api/projects/{project_id}"),
        ("DELETE", "/api/projects/{project_id}"),
        ("POST", "/api/projects/{project_id}/index/check"),
        ("POST", "/api/projects/{project_id}/index/sync-document"),
        ("DELETE", "/api/projects/{project_id}/index/document"),
        ("POST", "/api/projects/{project_id}/memories"),
        ("GET", "/api/projects/{project_id}/memories"),
        ("PATCH", "/api/projects/{project_id}/memories/{memory_id}"),
        ("DELETE", "/api/projects/{project_id}/memories/{memory_id}"),
        ("GET", "/api/projects/{project_id}/pins"),
        ("POST", "/api/projects/{project_id}/pins"),
        ("DELETE", "/api/projects/{project_id}/pins"),
        ("POST", "/api/projects/{project_id}/index/embed"),
        ("POST", "/api/projects/{project_id}/retrieve"),
        ("GET", "/api/providers"),
        ("GET", "/api/providers/catalog"),
        ("GET", "/api/providers/quota-status"),
        ("PUT", "/api/providers/routing-preferences"),
        ("POST", "/api/providers"),
        ("PATCH", "/api/providers/{provider_id}"),
        ("PUT", "/api/providers/{provider_id}/active"),
        ("PUT", "/api/providers/{provider_id}/utility"),
        ("POST", "/api/providers/{provider_id}/test"),
        ("GET", "/api/providers/{provider_id}/models"),
        ("GET", "/api/providers/{provider_id}/loaded"),
        ("POST", "/api/providers/{provider_id}/reset-quota-status"),
        ("DELETE", "/api/providers/{provider_id}"),
        ("GET", "/api/settings"),
        ("PUT", "/api/settings"),
        ("POST", "/api/settings/reset"),
        ("GET", "/api/storage/overview"),
        ("POST", "/api/storage/compact"),
        ("DELETE", "/api/storage/usage-logs"),
        ("GET", "/api/projects/{project_id}/storage"),
        ("POST", "/api/projects/{project_id}/storage/clear"),
    }
    missing = expected_routes - mounted
    assert not missing, f"Missing expected routes: {sorted(missing)}"

    for origin in ("http://localhost:5173", "tauri://localhost"):
        preflight = await client.options(
            "/api/projects",
            headers={
                "Origin": origin,
                "Access-Control-Request-Method": "POST",
            },
        )
        assert preflight.status_code == 200
        assert preflight.headers.get("access-control-allow-origin") == origin


@pytest.mark.asyncio
async def test_context_extract_formats_and_errors(api_env):
    client, _ = api_env

    # 1. Markdown
    md_bytes = b"# Title\n\nSilver light on the harbor."
    res_md = await client.post(
        "/api/context/extract",
        json={
            "filename": "notes.md",
            "content_base64": base64.b64encode(md_bytes).decode("ascii"),
        },
    )
    assert res_md.status_code == 200
    assert res_md.json()["text"] == "# Title\n\nSilver light on the harbor."
    assert res_md.json()["char_count"] == len(md_bytes)

    # 2. HTML (strips script & style)
    html_bytes = (
        b"<html><head><style>body{color:red}</style></head>"
        b"<body><h1>Lore</h1><script>alert(1)</script><p>The Spire.</p></body></html>"
    )
    res_html = await client.post(
        "/api/context/extract",
        json={
            "filename": "lore.html",
            "content_base64": base64.b64encode(html_bytes).decode("ascii"),
        },
    )
    assert res_html.status_code == 200
    html_text = res_html.json()["text"]
    assert "Lore" in html_text
    assert "The Spire." in html_text
    assert "alert(1)" not in html_text
    assert "color:red" not in html_text

    # 3. RTF
    rtf_bytes = (
        rb"{\rtf1\ansi{\fonttbl{\f0 Arial;}}First line.\par Second line.}"
    )
    res_rtf = await client.post(
        "/api/context/extract",
        json={
            "filename": "draft.rtf",
            "content_base64": base64.b64encode(rtf_bytes).decode("ascii"),
        },
    )
    assert res_rtf.status_code == 200
    rtf_text = res_rtf.json()["text"]
    assert "First line." in rtf_text
    assert "Second line." in rtf_text
    assert "Arial" not in rtf_text

    # 4. DOCX archive (header, body, hyperlink, textbox, table, footnotes, footer; skips <w:del>)
    docx_bytes = _build_test_docx_bytes()
    res_docx = await client.post(
        "/api/context/extract",
        json={
            "filename": "chapter.docx",
            "content_base64": base64.b64encode(docx_bytes).decode("ascii"),
        },
    )
    assert res_docx.status_code == 200
    docx_text = res_docx.json()["text"]
    for expected in (
        "Chronicles Header",
        "Opening line. Visit Archive",
        "Sidebar Note",
        "Character | Role",
        "Elena | Archivist",
        "Footnote Canon Detail",
        "Page Footer",
    ):
        assert expected in docx_text
    assert "Deleted Draft" not in docx_text

    # 5. Error paths: invalid base64, invalid docx zip, oversized payload, invalid empty fields
    bad_b64 = await client.post(
        "/api/context/extract",
        json={"filename": "a.txt", "content_base64": "!!!not-base64!!!"},
    )
    assert bad_b64.status_code == 400

    bad_zip = await client.post(
        "/api/context/extract",
        json={
            "filename": "corrupt.docx",
            "content_base64": base64.b64encode(b"not-a-zip").decode("ascii"),
        },
    )
    assert bad_zip.status_code == 400

    oversized = base64.b64encode(b"a" * (10 * 1024 * 1024 + 1)).decode("ascii")
    too_big = await client.post(
        "/api/context/extract",
        json={"filename": "huge.txt", "content_base64": oversized},
    )
    assert too_big.status_code == 413

    empty_fields = await client.post(
        "/api/context/extract",
        json={"filename": "", "content_base64": ""},
    )
    assert empty_fields.status_code == 422


@pytest.mark.asyncio
async def test_projects_crud_index_memories_pins_embed_and_retrieve(api_env, monkeypatch):
    client, _ = api_env

    # Create project
    res_create = await client.post(
        "/api/projects/resolve",
        json={
            "name": "Nebula Saga",
            "root_folder_name": "nebula-saga",
            "workspace_path": "/tmp/nebula-saga",
            "system_instructions": "Use crisp third-person limited POV.",
        },
    )
    assert res_create.status_code == 200
    pid = res_create.json()["id"]

    # List & Get
    res_list = await client.get("/api/projects")
    assert res_list.status_code == 200
    assert any(p["id"] == pid for p in res_list.json()["projects"])

    assert (await client.get(f"/api/projects/{pid}")).status_code == 200
    assert (await client.get("/api/projects/non-existent-id")).status_code == 404

    # Sync documents
    sync_1 = await client.post(
        f"/api/projects/{pid}/index/sync-document",
        json={
            "relative_path": "chapters/ch1.md",
            "filename": "ch1.md",
            "format_ext": ".md",
            "content": "# Chapter 1\n\nCaptain Lyra calibrated the starlight compass.",
            "last_modified_ms": 1000,
        },
    )
    assert sync_1.status_code == 200
    assert sync_1.json()["changed"] is True

    sync_2 = await client.post(
        f"/api/projects/{pid}/index/sync-document",
        json={
            "relative_path": "notes/old.md",
            "filename": "old.md",
            "format_ext": ".md",
            "content": "Outdated ship log.",
            "last_modified_ms": 1000,
        },
    )
    assert sync_2.status_code == 200

    # Manifest check: ch1 up-to-date, new_ch2 missing, old.md deleted with delete_missing=True
    chk = await client.post(
        f"/api/projects/{pid}/index/check",
        json={
            "files": [
                {"relative_path": "chapters/ch1.md", "last_modified_ms": 1000},
                {"relative_path": "chapters/ch2.md", "last_modified_ms": 2000},
            ],
            "delete_missing": True,
        },
    )
    assert chk.status_code == 200
    chk_data = chk.json()
    assert "chapters/ch2.md" in chk_data["stale_or_missing_paths"]
    assert "chapters/ch1.md" not in chk_data["stale_or_missing_paths"]
    assert "notes/old.md" in chk_data["deleted_paths"]

    # Delete existing & missing document
    del_doc = await client.delete(
        f"/api/projects/{pid}/index/document",
        params={"relative_path": "chapters/ch1.md"},
    )
    assert del_doc.status_code == 200
    del_missing_doc = await client.delete(
        f"/api/projects/{pid}/index/document",
        params={"relative_path": "chapters/ch1.md"},
    )
    assert del_missing_doc.status_code == 404

    # Re-sync ch1 for embed/retrieve tests
    await client.post(
        f"/api/projects/{pid}/index/sync-document",
        json={
            "relative_path": "chapters/ch1.md",
            "filename": "ch1.md",
            "format_ext": ".md",
            "content": "# Chapter 1\n\nCaptain Lyra calibrated the starlight compass.",
            "last_modified_ms": 3000,
        },
    )

    # Memories CRUD + validation
    bad_mem = await client.post(
        f"/api/projects/{pid}/memories",
        json={"category": "character", "subject": "", "content": "x"},
    )
    assert bad_mem.status_code == 422

    mem_res = await client.post(
        f"/api/projects/{pid}/memories",
        json={
            "category": "character",
            "subject": "Lyra",
            "content": "Pilot of the Dawnrunner.",
            "authority": "user_confirmed",
        },
    )
    assert mem_res.status_code == 200
    mid = mem_res.json()["id"]

    mems_list = await client.get(f"/api/projects/{pid}/memories")
    assert mems_list.status_code == 200
    assert any(m["id"] == mid for m in mems_list.json()["memories"])

    patch_mem = await client.patch(
        f"/api/projects/{pid}/memories/{mid}",
        json={"content": "Chief pilot of the Dawnrunner.", "priority": "always_on"},
    )
    assert patch_mem.status_code == 200
    assert patch_mem.json()["priority"] == "always_on"
    assert (
        await client.patch(
            f"/api/projects/{pid}/memories/missing-mem", json={"content": "x"}
        )
    ).status_code == 404

    # Pins CRUD
    pin_res = await client.post(
        f"/api/projects/{pid}/pins",
        json={
            "relative_path": "external/outline.txt",
            "is_external": True,
            "external_content": "Act 1 beats.",
        },
    )
    assert pin_res.status_code == 200
    pins_list = await client.get(f"/api/projects/{pid}/pins")
    assert pins_list.status_code == 200
    assert len(pins_list.json()["pins"]) == 1

    assert (
        await client.delete(
            f"/api/projects/{pid}/pins",
            params={"relative_path": "external/outline.txt"},
        )
    ).status_code == 200
    assert (
        await client.delete(
            f"/api/projects/{pid}/pins",
            params={"relative_path": "external/outline.txt"},
        )
    ).status_code == 404

    # Embed endpoint (mocked success & error)
    async def fake_embed_ok(self, texts, model=None, cpu_only=True):
        return [[0.5, 0.5, 0.0, 0.0] for _ in texts]

    monkeypatch.setattr(OllamaProvider, "embed", fake_embed_ok)
    emb_ok = await client.post(f"/api/projects/{pid}/index/embed", json={})
    assert emb_ok.status_code == 200
    assert emb_ok.json()["success"] is True
    assert emb_ok.json()["embedded_chunks"] >= 1

    async def fake_embed_fail(self, texts, model=None, cpu_only=True):
        raise RuntimeError("Ollama offline")

    # Sync a new unembedded doc so embed_project_chunks invokes _embed_fn
    await client.post(
        f"/api/projects/{pid}/index/sync-document",
        json={
            "relative_path": "chapters/ch_unembedded.md",
            "filename": "ch_unembedded.md",
            "format_ext": ".md",
            "content": "# Chapter 2\n\nUnembedded paragraph for failure path.",
            "last_modified_ms": 4000,
        },
    )
    monkeypatch.setattr(OllamaProvider, "embed", fake_embed_fail)
    emb_err = await client.post(f"/api/projects/{pid}/index/embed", json={})
    assert emb_err.status_code == 200
    assert emb_err.json()["success"] is False
    assert "Ollama offline" in emb_err.json()["error"]
    assert (await client.post("/api/projects/no-such-proj/index/embed", json={})).status_code == 404

    # Retrieve endpoint
    ret_res = await client.post(
        f"/api/projects/{pid}/retrieve",
        json={"query": "starlight compass Lyra", "top_k": 5},
    )
    assert ret_res.status_code == 200
    ret_data = ret_res.json()
    assert ret_data["total_matches"] >= 1
    assert any("starlight compass" in c["content"] for c in ret_data["chunks"])
    assert (
        await client.post("/api/projects/no-such-proj/retrieve", json={"query": "x"})
    ).status_code == 404

    # Delete memory & project
    assert (await client.delete(f"/api/projects/{pid}/memories/{mid}")).status_code == 200
    assert (await client.delete(f"/api/projects/{pid}/memories/{mid}")).status_code == 404
    assert (await client.delete(f"/api/projects/{pid}")).status_code == 200
    assert (await client.delete(f"/api/projects/{pid}")).status_code == 404


@pytest.mark.asyncio
async def test_conversations_crud_validation_and_import(api_env):
    client, _ = api_env

    p1 = (
        await client.post(
            "/api/projects/resolve",
            json={"name": "Alpha", "root_folder_name": "alpha", "workspace_path": "/tmp/alpha"},
        )
    ).json()["id"]
    p2 = (
        await client.post(
            "/api/projects/resolve",
            json={"name": "Beta", "root_folder_name": "beta", "workspace_path": "/tmp/beta"},
        )
    ).json()["id"]

    # Create conversation
    c_res = await client.post(
        "/api/conversations",
        json={"project_id": p1, "title": "Plot Thread"},
    )
    assert c_res.status_code == 200
    cid = c_res.json()["id"]

    # List scoped to project
    list_p1 = await client.get("/api/conversations", params={"project_id": p1})
    list_p2 = await client.get("/api/conversations", params={"project_id": p2})
    assert len(list_p1.json()["conversations"]) == 1
    assert len(list_p2.json()["conversations"]) == 0

    # Append valid & invalid messages
    bad_msg = await client.post(
        f"/api/conversations/{cid}/messages",
        json={"role": "moderator", "content": "invalid role", "project_id": p1},
    )
    assert bad_msg.status_code == 422

    msg_res = await client.post(
        f"/api/conversations/{cid}/messages",
        json={"role": "user", "content": "Outline Act 2.", "project_id": p1},
    )
    assert msg_res.status_code == 200
    assert msg_res.json()["seq_num"] == 1

    # Get messages + isolation + limit bounds
    msgs_ok = await client.get(f"/api/conversations/{cid}/messages", params={"project_id": p1})
    assert msgs_ok.status_code == 200
    assert len(msgs_ok.json()["messages"]) == 1

    msgs_wrong_proj = await client.get(
        f"/api/conversations/{cid}/messages", params={"project_id": p2}
    )
    assert msgs_wrong_proj.status_code == 404

    assert (
        await client.get(f"/api/conversations/{cid}/messages", params={"limit": 0})
    ).status_code == 422
    assert (
        await client.get(f"/api/conversations/{cid}/messages", params={"limit": 501})
    ).status_code == 422

    # Rename + validation
    ren_ok = await client.patch(
        f"/api/conversations/{cid}",
        json={"title": "Revised Plot Thread", "project_id": p1},
    )
    assert ren_ok.status_code == 200
    assert ren_ok.json()["title"] == "Revised Plot Thread"
    assert (
        await client.patch(f"/api/conversations/{cid}", json={"title": ""})
    ).status_code == 422
    assert (
        await client.patch("/api/conversations/missing-conv", json={"title": "X"})
    ).status_code == 404

    # Clear summary & messages + 404s
    assert (
        await client.delete(f"/api/conversations/{cid}/summary", params={"project_id": p1})
    ).status_code == 200
    assert (
        await client.delete("/api/conversations/missing-conv/summary")
    ).status_code == 404

    assert (
        await client.delete(f"/api/conversations/{cid}/messages", params={"project_id": p1})
    ).status_code == 200
    msgs_after_clear = await client.get(
        f"/api/conversations/{cid}/messages", params={"project_id": p1}
    )
    assert msgs_after_clear.json()["messages"] == []
    assert (
        await client.delete("/api/conversations/missing-conv/messages")
    ).status_code == 404

    # Delete conversation + 404
    assert (
        await client.delete(f"/api/conversations/{cid}", params={"project_id": p1})
    ).status_code == 200
    assert (
        await client.delete(f"/api/conversations/{cid}", params={"project_id": p1})
    ).status_code == 404

    # Import conversations
    imp_res = await client.post(
        "/api/conversations/import",
        json={
            "project_id": p2,
            "conversations": [
                {
                    "id": "imported-conv-1",
                    "title": "Imported Notes",
                    "messages": [
                        {"role": "user", "content": "Remember the obsidian key."},
                        {"role": "assistant", "content": "Noted."},
                    ],
                }
            ],
        },
    )
    assert imp_res.status_code == 200
    assert imp_res.json()["imported_count"] == 1
    imp_msgs = await client.get(
        "/api/conversations/imported-conv-1/messages", params={"project_id": p2}
    )
    assert imp_msgs.status_code == 200
    assert len(imp_msgs.json()["messages"]) == 2


@pytest.mark.asyncio
async def test_providers_full_lifecycle_vault_and_error_paths(api_env, monkeypatch):
    client, sessionmaker = api_env

    # 1. Catalog
    cat = await client.get("/api/providers/catalog")
    assert cat.status_code == 200
    assert len(cat.json()["presets"]) >= 1

    # 2. Create provider with API key -> encrypted at rest, masked on read
    secret_key = "sk-live-secret-987654321"
    created = await client.post(
        "/api/providers",
        json={
            "name": "OpenAI Test",
            "provider_type": "openai",
            "default_model": "gpt-4o-mini",
            "api_key": secret_key,
        },
    )
    assert created.status_code == 200
    prov = created.json()
    pid = prov["id"]
    assert prov["has_api_key"] is True
    assert prov["api_key_hint"] == "sk-...4321"
    assert "api_key" not in prov

    async with sessionmaker() as db:
        row = (
            await db.execute(select(AIProvider).where(AIProvider.id == pid))
        ).scalars().first()
        assert row is not None
        assert row.api_key is not None
        assert row.api_key.startswith("enc:v1:")
        assert secret_key not in row.api_key
        assert decrypt_api_key(row.api_key) == secret_key

    # 3. Utility toggle & 404s
    u1 = await client.put(f"/api/providers/{pid}/utility")
    assert u1.status_code == 200
    assert u1.json()["is_utility"] is True
    u2 = await client.put(f"/api/providers/{pid}/utility")
    assert u2.status_code == 200
    assert u2.json()["is_utility"] is False
    assert (await client.put("/api/providers/missing/utility")).status_code == 404
    assert (await client.put("/api/providers/missing/active")).status_code == 404
    assert (await client.patch("/api/providers/missing", json={"name": "X"})).status_code == 404
    assert (await client.post("/api/providers/missing/test")).status_code == 404
    assert (await client.get("/api/providers/missing/models")).status_code == 404
    assert (await client.get("/api/providers/missing/loaded")).status_code == 404
    assert (await client.post("/api/providers/missing/reset-quota-status")).status_code == 404
    assert (await client.delete("/api/providers/missing")).status_code == 404

    # 4. Models & loaded endpoints (mocked)
    models_res = await client.get(f"/api/providers/{pid}/models")
    assert models_res.status_code == 200
    assert len(models_res.json()["models"]) >= 1

    ollama_p = (
        await client.post(
            "/api/providers",
            json={
                "name": "Local Ollama",
                "provider_type": "ollama",
                "base_url": "http://localhost:11434",
                "default_model": "qwen3:8b",
            },
        )
    ).json()["id"]

    async def fake_loaded_models(self):
        return [{"name": "qwen3:8b", "size": 5_000_000_000}]

    monkeypatch.setattr(OllamaProvider, "get_loaded_models", fake_loaded_models)
    loaded_res = await client.get(f"/api/providers/{ollama_p}/loaded")
    assert loaded_res.status_code == 200
    assert loaded_res.json()["loaded"][0]["name"] == "qwen3:8b"

    # 5. Reset quota status
    async with sessionmaker() as db:
        await quota_service.record_rate_limit(
            db, provider_id=pid, model="gpt-4o-mini", retry_after_seconds=60
        )
        await db.commit()
    reset_q = await client.post(
        f"/api/providers/{pid}/reset-quota-status",
        params={"model": "gpt-4o-mini"},
    )
    assert reset_q.status_code == 200
    assert reset_q.json()["status"] == "success"

    # 6. Delete providers
    assert (await client.delete(f"/api/providers/{pid}")).status_code == 200
    assert (await client.delete(f"/api/providers/{ollama_p}")).status_code == 200


def test_credential_vault_encryption_properties(monkeypatch):
    # Round-trip & idempotency
    encrypted = encrypt_api_key("my-secret-api-key")
    assert encrypted is not None and encrypted.startswith("enc:v1:")
    assert encrypt_api_key(encrypted) == encrypted
    assert decrypt_api_key(encrypted) == "my-secret-api-key"

    # Legacy plaintext passthrough
    assert decrypt_api_key("legacy-plaintext-key") == "legacy-plaintext-key"
    assert decrypt_api_key(None) is None

    # Wrong secret key fails HMAC verification (never yields original plaintext)
    monkeypatch.setenv("WRITING_STUDIO_SECRET_KEY", "key-one")
    enc_with_one = encrypt_api_key("top-secret-token")
    monkeypatch.setenv("WRITING_STUDIO_SECRET_KEY", "key-two")
    dec_with_two = decrypt_api_key(enc_with_one)
    assert dec_with_two != "top-secret-token"


@pytest.mark.asyncio
async def test_storage_error_paths_and_selective_usage_log_pruning(api_env):
    client, sessionmaker = api_env

    # 404s for unknown project
    assert (await client.get("/api/projects/unknown-proj/storage")).status_code == 404
    assert (
        await client.post(
            "/api/projects/unknown-proj/storage/clear",
            json={"targets": ["conversations"]},
        )
    ).status_code == 404

    pid = (
        await client.post(
            "/api/projects/resolve",
            json={"name": "StorageErrors", "root_folder_name": "se", "workspace_path": "/tmp/se"},
        )
    ).json()["id"]

    # 400 invalid target, 422 empty targets
    assert (
        await client.post(
            f"/api/projects/{pid}/storage/clear",
            json={"targets": ["invalid_target"]},
        )
    ).status_code == 400
    assert (
        await client.post(
            f"/api/projects/{pid}/storage/clear",
            json={"targets": []},
        )
    ).status_code == 422

    # Selective usage log pruning (keeps recent logs, deletes old logs)
    now = time.time()
    async with sessionmaker() as db:
        db.add(
            AIUsageLog(
                id=str(uuid.uuid4()),
                provider_id="p1",
                model="qwen3:8b",
                surface="chat",
                prompt_tokens=100,
                completion_tokens=50,
                estimated_cost_usd=0.0,
                created_at=now - (45 * 86_400),
            )
        )
        db.add(
            AIUsageLog(
                id=str(uuid.uuid4()),
                provider_id="p1",
                model="qwen3:8b",
                surface="chat",
                prompt_tokens=200,
                completion_tokens=80,
                estimated_cost_usd=0.0,
                created_at=now - 60,
            )
        )
        await db.commit()

    prune_res = await client.delete("/api/storage/usage-logs", params={"older_than_days": 30})
    assert prune_res.status_code == 200
    assert prune_res.json()["deleted_count"] == 1

    async with sessionmaker() as db:
        remaining = (await db.execute(select(AIUsageLog))).scalars().all()
        assert len(remaining) == 1
        assert remaining[0].prompt_tokens == 200
