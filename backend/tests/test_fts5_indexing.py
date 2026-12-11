import pytest
from httpx import ASGITransport, AsyncClient
from app.main import app
from database.database import init_db
from retrieval.chunker import StructuralChunker, compute_sha256
from retrieval.fts5_service import sanitize_fts5_query


@pytest.mark.asyncio
async def test_structural_chunker_hierarchy_and_breadcrumbs():
    chunker = StructuralChunker(target_tokens=50, max_tokens=100)
    text = (
        "# Act I: The Awakening\n\n"
        "Mara stood upon the ancient harbor wall, gazing at the crimson horizon.\n\n"
        "## Scene 1: Arrival of the Vessel\n\n"
        "A black galleon emerged from the morning fog. Julian was at the helm.\n\n"
        "---\n\n"
        "The anchors dropped with a thunderous roar. The crew shouted in dialect."
    )

    result = chunker.chunk_document(text, filename="Chapter_01.md", relative_path="Chapters/01.md")

    assert result.word_count > 30
    assert len(result.outline) == 2
    assert result.outline[0].title == "Act I: The Awakening"
    assert result.outline[1].title == "Scene 1: Arrival of the Vessel"

    assert len(result.chunks) >= 2
    # Verify breadcrumbs
    assert "Act I: The Awakening" in result.chunks[0].heading_breadcrumb
    assert "Scene 1: Arrival of the Vessel" in result.chunks[1].heading_breadcrumb
    # Verify context prefix
    assert "[File: Chapter_01.md" in result.chunks[0].context_prefix
    # Verify content hash
    assert result.chunks[0].content_hash == compute_sha256(result.chunks[0].content)


def test_sanitize_fts5_query():
    # Strips punctuation operators that cause FTS5 syntax errors
    sanitized = sanitize_fts5_query("Did Mara meet Julian?! (yesterday)")
    assert "AND" not in sanitized
    assert "OR" in sanitized
    assert '"Mara"' in sanitized
    assert '"Julian"' in sanitized

    # Preserves quoted phrases
    quoted = sanitize_fts5_query('Find "the ancient harbor" please')
    assert quoted == '"the ancient harbor"'


@pytest.mark.asyncio
async def test_project_lifecycle_and_fts5_retrieval_api():
    await init_db()
    transport = ASGITransport(app=app)

    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # 1. Resolve Project
        res = await client.post(
            "/api/projects/resolve",
            json={
                "name": "Fantasy Epic",
                "root_folder_name": "MyFantasyNovel",
                "workspace_path": "D:/MyFantasyNovel",
                "system_instructions": "Write in third-person limited.",
            },
        )
        assert res.status_code == 200
        proj_data = res.json()
        project_id = proj_data["id"]
        assert proj_data["name"] == "Fantasy Epic"

        # 2. Check empty manifest
        manifest_res = await client.post(
            f"/api/projects/{project_id}/index/check",
            json={
                "files": [
                    {
                        "relative_path": "Chapter_01.md",
                        "last_modified_ms": 1000,
                        "content_hash": "dummy_hash_1",
                    },
                    {
                        "relative_path": "Chapter_02.md",
                        "last_modified_ms": 1000,
                        "content_hash": "dummy_hash_2",
                    },
                ]
            },
        )
        assert manifest_res.status_code == 200
        manifest_data = manifest_res.json()
        assert "Chapter_01.md" in manifest_data["stale_or_missing_paths"]
        assert "Chapter_02.md" in manifest_data["stale_or_missing_paths"]

        # 3. Sync Document 1 (Chapter 1)
        ch1_text = (
            "# Chapter 1: The Harbor\n\n"
            "Mara watched the crimson sails unfurl. Julian had promised to return before winter."
        )
        sync1 = await client.post(
            f"/api/projects/{project_id}/index/sync-document",
            json={
                "relative_path": "Chapter_01.md",
                "filename": "Chapter_01.md",
                "format_ext": ".md",
                "content": ch1_text,
                "last_modified_ms": 1000,
            },
        )
        assert sync1.status_code == 200
        assert sync1.json()["chunk_count"] >= 1

        # 4. Sync Document 2 (Chapter 2)
        ch2_text = (
            "# Chapter 2: The Archives\n\n"
            "Inside the royal library, Eldon searched for the obsidian cylinder."
        )
        sync2 = await client.post(
            f"/api/projects/{project_id}/index/sync-document",
            json={
                "relative_path": "Chapter_02.md",
                "filename": "Chapter_02.md",
                "format_ext": ".md",
                "content": ch2_text,
                "last_modified_ms": 1000,
            },
        )
        assert sync2.status_code == 200

        # 5. Manifest re-check shows up-to-date
        ch1_hash = compute_sha256(ch1_text)
        recheck = await client.post(
            f"/api/projects/{project_id}/index/check",
            json={
                "files": [
                    {
                        "relative_path": "Chapter_01.md",
                        "last_modified_ms": 1000,
                        "content_hash": ch1_hash,
                    }
                ]
            },
        )
        assert recheck.json()["up_to_date_count"] == 1
        assert "Chapter_01.md" not in recheck.json()["stale_or_missing_paths"]

        # 6. FTS5 Search Query for 'crimson sails Mara'
        search_res = await client.post(
            f"/api/projects/{project_id}/retrieve",
            json={"query": "crimson sails Mara", "top_k": 5, "use_semantic": False},
        )
        assert search_res.status_code == 200
        search_data = search_res.json()
        assert search_data["total_matches"] >= 1
        top_match = search_data["chunks"][0]
        assert top_match["relative_path"] == "Chapter_01.md"
        assert "crimson sails" in top_match["content"]

        # 7. FTS5 Search Query for 'obsidian cylinder'
        search_res2 = await client.post(
            f"/api/projects/{project_id}/retrieve",
            json={"query": "obsidian cylinder", "top_k": 5, "use_semantic": False},
        )
        assert search_res2.status_code == 200
        search_data2 = search_res2.json()
        assert search_data2["total_matches"] >= 1
        assert search_data2["chunks"][0]["relative_path"] == "Chapter_02.md"

        # 8. Delete Document and verify FTS5 cleanup
        del_res = await client.delete(
            f"/api/projects/{project_id}/index/document?relative_path=Chapter_02.md"
        )
        assert del_res.status_code == 200

        # Searching for obsidian cylinder now returns 0 matches
        search_after_del = await client.post(
            f"/api/projects/{project_id}/retrieve",
            json={"query": "obsidian cylinder", "top_k": 5, "use_semantic": False},
        )
        assert search_after_del.json()["total_matches"] == 0
