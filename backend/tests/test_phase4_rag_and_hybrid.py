import json
from typing import List
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select

from app.main import app
from api.dependencies import get_ai_service
from ai.prompt_builder import PromptBuilder
from config.credential_vault import decrypt_api_key, encrypt_api_key
from database.database import async_session, init_db
from models.document import DocumentChunk
from retrieval.fts5_service import RetrievedChunk
from retrieval.hybrid_retriever import HybridRetrievalService, reciprocal_rank_fusion
from retrieval.vector_service import (
    VectorSearchService,
    cosine_similarity,
    format_document_for_embedding,
    format_query_for_embedding,
    pack_f32_vector,
    unpack_f32_vector,
)
from services.context_assembler import ContextAssembler
from services.project_service import project_service


def test_vector_packing_and_cosine_similarity():
    vec_a = [0.6, 0.8, 0.0, -0.5]
    blob = pack_f32_vector(vec_a)
    assert isinstance(blob, bytes)
    assert len(blob) == 16  # 4 floats * 4 bytes

    unpacked = unpack_f32_vector(blob)
    assert len(unpacked) == 4
    for orig, rec in zip(vec_a, unpacked):
        assert abs(orig - rec) < 1e-6

    # Identical vectors -> similarity 1.0
    assert abs(cosine_similarity(vec_a, vec_a) - 1.0) < 1e-5
    # Orthogonal vectors -> similarity 0.0
    assert abs(cosine_similarity([1.0, 0.0], [0.0, 1.0])) < 1e-6
    # Opposite vectors -> similarity -1.0
    assert abs(cosine_similarity([1.0, 0.0], [-1.0, 0.0]) + 1.0) < 1e-5


def test_credential_vault_encryption_roundtrip():
    raw_key = "sk-proj-secret-key-987654321"
    encrypted = encrypt_api_key(raw_key)
    assert encrypted is not None
    assert encrypted != raw_key
    assert encrypted.startswith("enc:v1:")

    decrypted = decrypt_api_key(encrypted)
    assert decrypted == raw_key

    # Legacy plaintext keys pass through transparently
    assert decrypt_api_key("sk-legacy-plain") == "sk-legacy-plain"


def test_reciprocal_rank_fusion_ordering():
    chunk_1 = RetrievedChunk(
        chunk_id=101,
        project_id="p1",
        document_id="d1",
        relative_path="Ch1.md",
        filename="Ch1.md",
        chunk_index=0,
        heading_breadcrumb="Scene 1",
        content="Exact keyword match passage.",
        start_char_offset=0,
        end_char_offset=28,
        token_count=7,
        bm25_score=-2.5,
        context_citation="[Ch1.md | Scene 1]",
    )
    chunk_2 = RetrievedChunk(
        chunk_id=102,
        project_id="p1",
        document_id="d1",
        relative_path="Ch2.md",
        filename="Ch2.md",
        chunk_index=0,
        heading_breadcrumb="Scene 2",
        content="Both lexical and semantic match passage.",
        start_char_offset=0,
        end_char_offset=40,
        token_count=10,
        bm25_score=-1.8,
        context_citation="[Ch2.md | Scene 2]",
    )
    chunk_3 = RetrievedChunk(
        chunk_id=103,
        project_id="p1",
        document_id="d2",
        relative_path="Ch3.md",
        filename="Ch3.md",
        chunk_index=0,
        heading_breadcrumb="Scene 3",
        content="Thematic semantic match passage.",
        start_char_offset=0,
        end_char_offset=32,
        token_count=8,
        bm25_score=0.92,
        context_citation="[Ch3.md | Scene 3]",
    )

    # chunk_2 is #2 in lexical and #1 in semantic -> highest combined RRF score
    fused = reciprocal_rank_fusion(
        lexical_chunks=[chunk_1, chunk_2],
        semantic_chunks=[chunk_2, chunk_3],
        k=60,
    )
    assert len(fused) == 3
    assert fused[0].chunk_id == 102
    assert {c.chunk_id for c in fused} == {101, 102, 103}


@pytest.mark.asyncio
async def test_thematic_vector_search_and_hybrid_rrf_retrieval():
    await init_db()

    # Deterministic mock embedding function that maps thematic concepts to a 4D semantic space:
    # dim 0: guilt / betrayal / remorse ("trembling hands", "guilty", "betrayal")
    # dim 1: naval / ship / engine ("galleon", "boiler", "sails")
    # dim 2: academy / departure ("packed bags", "dorms", "leaving academy")
    # dim 3: general baseline
    async def mock_embed_fn(texts: List[str]) -> List[List[float]]:
        out: List[List[float]] = []
        for t in texts:
            lower = t.lower()
            v = [0.05, 0.05, 0.05, 0.1]
            if any(w in lower for w in ("trembling", "gaze", "guilt", "betray", "remorse")):
                v[0] = 0.95
            if any(w in lower for w in ("galleon", "sails", "harbor", "anchor")):
                v[1] = 0.95
            if any(w in lower for w in ("packed", "dorms", "goodbye", "leaving", "academy")):
                v[2] = 0.95
            out.append(v)
        return out

    async with async_session() as session:
        # Ensure clean slate if a prior run left rows in the shared local SQLite DB
        existing_proj = await project_service.resolve_or_create_project(
            session=session,
            name="Thematic RAG Test Project",
            root_folder_name="ThematicNovel",
            workspace_path="D:/TestNovels/ThematicNovel",
        )
        await project_service.delete_project(session, existing_proj.id)

        proj = await project_service.resolve_or_create_project(
            session=session,
            name="Thematic RAG Test Project",
            root_folder_name="ThematicNovel",
            workspace_path="D:/TestNovels/ThematicNovel",
        )

        # Document 1: Contains thematic guilt without using the word "guilt" or "betrayal"
        await project_service.sync_document(
            session=session,
            project_id=proj.id,
            relative_path="Chapters/Chapter_01.md",
            filename="Chapter_01.md",
            format_ext=".md",
            content=(
                "# Chapter 1: Aftermath\n\n"
                "Marcus stared at his trembling hands, unable to meet her gaze as dark smoke drifted from the lower deck."
            ),
        )

        # Document 2: Contains thematic departure from academy without the word "academy"
        await project_service.sync_document(
            session=session,
            project_id=proj.id,
            relative_path="Chapters/Chapter_02.md",
            filename="Chapter_02.md",
            format_ext=".md",
            content=(
                "# Chapter 2: New Horizons\n\n"
                "Elena quietly packed her bags at dawn and whispered goodbye to the empty dorms."
            ),
        )

        # Embed all chunks in the project
        embedded_count = await project_service.embed_project_chunks(
            session=session,
            project_id=proj.id,
            embed_fn=mock_embed_fn,
            model_name="nomic-embed-text",
        )
        assert embedded_count == 2

        # Verify embeddings are persisted in SQLite
        db_chunks = (
            await session.execute(
                select(DocumentChunk).where(DocumentChunk.project_id == proj.id)
            )
        ).scalars().all()
        assert all(c.embedding_blob is not None for c in db_chunks)

        # Query using purely conceptual/paraphrased language ("Where does someone feel remorse and betrayal?")
        # FTS5 alone finds 0 matches because none of those words appear in Chapter 1,
        # but Hybrid RRF retrieves Chapter 1 via semantic vector similarity!
        hybrid_res = await project_service.retrieve_context(
            session=session,
            project_id=proj.id,
            query="Where does the character feel remorse and betrayal?",
            top_k=5,
            embed_fn=mock_embed_fn,
        )
        assert hybrid_res.retrieval_mode == "hybrid"
        assert len(hybrid_res.chunks) >= 1
        assert "trembling hands" in hybrid_res.chunks[0].content
        assert "Chapter_01.md" in hybrid_res.chunks[0].relative_path


@pytest.mark.asyncio
async def test_end_to_end_rag_chat_and_rewrite_sse():
    await init_db()

    captured_prompts: List[str] = []
    captured_systems: List[str] = []

    class RagCapturingProvider:
        async def generate_stream(self, prompt, system_prompt=None, options=None):
            captured_prompts.append(prompt)
            captured_systems.append(system_prompt or "")
            yield "Here "
            yield "is "
            yield "the RAG-grounded response."

    class MockAIService:
        def __init__(self):
            self.prompt_builder = PromptBuilder()

        async def get_active_provider(self):
            return RagCapturingProvider()

    app.dependency_overrides[get_ai_service] = lambda: MockAIService()

    try:
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            # 1. Create project
            res = await client.post(
                "/api/projects/resolve",
                json={
                    "name": "Aether Chronicles",
                    "root_folder_name": "Aether",
                    "workspace_path": "D:/Novels/Aether",
                },
            )
            assert res.status_code == 200
            project_id = res.json()["id"]

            # 2. Index a chapter
            await client.post(
                f"/api/projects/{project_id}/index/sync-document",
                json={
                    "relative_path": "Lore/AetherEngine.md",
                    "filename": "AetherEngine.md",
                    "format_ext": ".md",
                    "content": (
                        "# The Aether Engine\n\n"
                        "The Aether Engine runs on crystallized starlight harvested from the Obsidian Spire. "
                        "If overheated past 900 Kelvin, its containment rings fracture."
                    ),
                },
            )

            # 3. Add a governed Project Memory (Canon)
            mem_res = await client.post(
                f"/api/projects/{project_id}/memories",
                json={
                    "category": "character",
                    "subject": "Chief Engineer Kael",
                    "content": "Kael wears brass goggles and lost his left arm in the Spire incident.",
                    "authority": "user_confirmed",
                },
            )
            assert mem_res.status_code == 200

            # 4. Call /api/ai/chat with project_id -> verify RAG retrieves both chunk and memory
            chat_resp = await client.post(
                "/api/ai/chat",
                json={
                    "project_id": project_id,
                    "messages": [
                        {
                            "role": "user",
                            "content": "What happens if Kael overheats the Aether Engine?",
                        }
                    ],
                },
            )
            assert chat_resp.status_code == 200

            events = [
                json.loads(line[5:].strip())
                for line in chat_resp.text.splitlines()
                if line.strip().startswith("data:")
            ]
            event_types = [e["type"] for e in events]
            assert "start" in event_types
            assert "context_manifest" in event_types
            assert "done" in event_types

            manifest_evt = next(e for e in events if e["type"] == "context_manifest")
            assert len(manifest_evt["sources"]) >= 2

            # Verify the LLM system prompt actually received both the Canon Memory and the Workspace Chunk!
            assert len(captured_systems) == 1
            sys_text = captured_systems[0]
            assert "crystallized starlight" in sys_text
            assert "900 Kelvin" in sys_text
            assert "brass goggles" in sys_text

            # 5. Call /api/ai/rewrite with project_id -> verify RAG grounds rewrite prompt
            rewrite_resp = await client.post(
                "/api/ai/rewrite",
                json={
                    "project_id": project_id,
                    "selection": "Kael adjusted the Aether Engine dial.",
                    "instruction": "Mention the danger of overheating the Aether Engine.",
                },
            )
            assert rewrite_resp.status_code == 200
            rw_events = [
                json.loads(line[5:].strip())
                for line in rewrite_resp.text.splitlines()
                if line.strip().startswith("data:")
            ]
            assert any(e["type"] == "context_manifest" for e in rw_events)
            assert "900 Kelvin" in captured_prompts[-1]
    finally:
        app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_hybrid_retriever_graceful_fallback_when_embedding_fails():
    await init_db()

    async def failing_embed_fn(texts: List[str]) -> List[List[float]]:
        raise ConnectionError("Ollama embedding service offline")

    async with async_session() as session:
        proj = await project_service.resolve_or_create_project(
            session=session,
            name="Fallback Test Project",
            root_folder_name="FallbackNovel",
        )
        await project_service.sync_document(
            session=session,
            project_id=proj.id,
            relative_path="Chapters/01.md",
            filename="01.md",
            format_ext=".md",
            content="# Chapter 1\n\nVesper discovered the silver compass buried beneath the floorboards.",
        )

        # Even though embed_fn raises ConnectionError, retrieve_context gracefully falls back to FTS5
        res = await project_service.retrieve_context(
            session=session,
            project_id=proj.id,
            query="silver compass",
            top_k=5,
            embed_fn=failing_embed_fn,
        )
        assert res.retrieval_mode == "fts5"
        assert len(res.chunks) == 1
        assert "silver compass" in res.chunks[0].content
