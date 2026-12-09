import math
import struct
from typing import Awaitable, Callable, List, Optional, Sequence
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from models.document import DocumentChunk, WorkspaceDocument
from models.memory import ProjectMemory
from retrieval.fts5_service import RetrievedChunk, RetrievedMemory

EmbedCallback = Callable[[List[str]], Awaitable[List[List[float]]]]


def pack_f32_vector(vector: Sequence[float]) -> bytes:
    """Packs a sequence of floats into a compact little-endian float32 byte blob."""
    if not vector:
        return b""
    return struct.pack(f"<{len(vector)}f", *vector)


def unpack_f32_vector(blob: bytes) -> Sequence[float]:
    """Unpacks a little-endian float32 byte blob into a sequence of floats."""
    if not blob or len(blob) % 4 != 0:
        return ()
    count = len(blob) // 4
    return struct.unpack(f"<{count}f", blob)


def cosine_similarity(vec_a: Sequence[float], vec_b: Sequence[float]) -> float:
    """Computes exact cosine similarity between two equal-length vectors."""
    if not vec_a or not vec_b or len(vec_a) != len(vec_b):
        return 0.0

    dot = 0.0
    norm_a = 0.0
    norm_b = 0.0
    for a, b in zip(vec_a, vec_b):
        dot += a * b
        norm_a += a * a
        norm_b += b * b

    denom = math.sqrt(norm_a) * math.sqrt(norm_b)
    if denom <= 1e-12:
        return 0.0
    return float(dot / denom)


def format_document_for_embedding(heading_breadcrumb: str, content: str) -> str:
    """Formats a document chunk with nomic-embed-text document prefix and section header."""
    prefix = f"[{heading_breadcrumb}] " if heading_breadcrumb else ""
    return f"search_document: {prefix}{content.strip()}"


def format_query_for_embedding(query: str) -> str:
    """Formats a search query with nomic-embed-text query prefix."""
    return f"search_query: {query.strip()}"


class VectorSearchService:
    """Manages local float32 chunk embeddings stored in SQLite and exact cosine similarity search."""

    async def embed_document_chunks(
        self,
        session: AsyncSession,
        document_id: str,
        embed_fn: EmbedCallback,
        model_name: str = "nomic-embed-text",
        batch_size: int = 16,
    ) -> int:
        """Computes and stores embeddings for all unembedded chunks of a document."""
        res = await session.execute(
            select(DocumentChunk)
            .where(
                DocumentChunk.document_id == document_id,
                DocumentChunk.embedding_blob.is_(None),
            )
            .order_by(DocumentChunk.chunk_index)
        )
        chunks = list(res.scalars().all())
        if not chunks:
            return 0

        embedded_count = 0
        for i in range(0, len(chunks), batch_size):
            batch = chunks[i : i + batch_size]
            texts = [
                format_document_for_embedding(c.heading_breadcrumb, c.content)
                for c in batch
            ]
            vectors = await embed_fn(texts)
            if len(vectors) != len(batch):
                break
            for chunk_obj, vec in zip(batch, vectors):
                if vec:
                    chunk_obj.embedding_blob = pack_f32_vector(vec)
                    chunk_obj.embedding_model = model_name
                    embedded_count += 1

        if embedded_count > 0:
            await session.commit()
        return embedded_count

    async def embed_project_chunks(
        self,
        session: AsyncSession,
        project_id: str,
        embed_fn: EmbedCallback,
        model_name: str = "nomic-embed-text",
        batch_size: int = 16,
    ) -> int:
        """Computes and stores embeddings for all unembedded chunks across a project."""
        res = await session.execute(
            select(DocumentChunk)
            .where(
                DocumentChunk.project_id == project_id,
                DocumentChunk.embedding_blob.is_(None),
            )
            .order_by(DocumentChunk.id)
        )
        chunks = list(res.scalars().all())
        if not chunks:
            return 0

        embedded_count = 0
        for i in range(0, len(chunks), batch_size):
            batch = chunks[i : i + batch_size]
            texts = [
                format_document_for_embedding(c.heading_breadcrumb, c.content)
                for c in batch
            ]
            vectors = await embed_fn(texts)
            if len(vectors) != len(batch):
                break
            for chunk_obj, vec in zip(batch, vectors):
                if vec:
                    chunk_obj.embedding_blob = pack_f32_vector(vec)
                    chunk_obj.embedding_model = model_name
                    embedded_count += 1

        if embedded_count > 0:
            await session.commit()
        return embedded_count

    async def search_similar_chunks(
        self,
        session: AsyncSession,
        project_id: str,
        query_vector: Sequence[float],
        limit: int = 8,
        min_similarity: float = 0.15,
        active_doc_path: Optional[str] = None,
        active_range: Optional[tuple[int, int]] = None,
    ) -> List[RetrievedChunk]:
        """Performs exact cosine similarity search over embedded project chunks."""
        if not query_vector or not project_id or not project_id.strip():
            return []
        project_id = project_id.strip()

        stmt = (
            select(DocumentChunk, WorkspaceDocument.relative_path, WorkspaceDocument.filename)
            .join(WorkspaceDocument, DocumentChunk.document_id == WorkspaceDocument.id)
            .where(
                DocumentChunk.project_id == project_id,
                DocumentChunk.embedding_blob.is_not(None),
            )
        )
        res = await session.execute(stmt)
        rows = res.all()

        scored_candidates: List[tuple[float, RetrievedChunk]] = []
        for chunk_obj, rel_path, filename in rows:
            if not chunk_obj.embedding_blob:
                continue

            # Overlap suppression with active editor selection
            if (
                active_doc_path
                and active_range
                and active_range[1] > active_range[0]
                and rel_path == active_doc_path
            ):
                sel_start, sel_end = active_range
                if not (
                    chunk_obj.end_char_offset < sel_start
                    or chunk_obj.start_char_offset > sel_end
                ):
                    continue

            chunk_vec = unpack_f32_vector(chunk_obj.embedding_blob)
            sim = cosine_similarity(query_vector, chunk_vec)
            if sim < min_similarity:
                continue

            breadcrumb = chunk_obj.heading_breadcrumb or "Document"
            citation = f"[{rel_path} | {breadcrumb}]"
            scored_candidates.append(
                (
                    sim,
                    RetrievedChunk(
                        chunk_id=chunk_obj.id,
                        project_id=chunk_obj.project_id,
                        document_id=chunk_obj.document_id,
                        relative_path=rel_path,
                        filename=filename,
                        chunk_index=chunk_obj.chunk_index,
                        heading_breadcrumb=breadcrumb,
                        content=chunk_obj.content,
                        start_char_offset=chunk_obj.start_char_offset,
                        end_char_offset=chunk_obj.end_char_offset,
                        token_count=chunk_obj.token_count,
                        bm25_score=round(sim, 4),
                        context_citation=citation,
                    ),
                )
            )

        scored_candidates.sort(key=lambda item: item[0], reverse=True)
        return [item[1] for item in scored_candidates[:limit]]

    async def embed_project_memories(
        self,
        session: AsyncSession,
        project_id: str,
        embed_fn: EmbedCallback,
        model_name: str = "nomic-embed-text",
        batch_size: int = 16,
    ) -> int:
        """Computes and stores embeddings for active unembedded project_memories."""
        if not project_id or not project_id.strip():
            return 0
        res = await session.execute(
            select(ProjectMemory).where(
                ProjectMemory.project_id == project_id.strip(),
                ProjectMemory.status == "active",
                ProjectMemory.embedding_blob.is_(None),
            )
        )
        memories = list(res.scalars().all())
        if not memories:
            return 0

        embedded_count = 0
        for i in range(0, len(memories), batch_size):
            batch = memories[i : i + batch_size]
            texts = [
                f"search_document: [{m.category}: {m.subject}] {m.content.strip()}"
                for m in batch
            ]
            vectors = await embed_fn(texts)
            if len(vectors) != len(batch):
                break
            for mem_obj, vec in zip(batch, vectors):
                if vec:
                    mem_obj.embedding_blob = pack_f32_vector(vec)
                    mem_obj.embedding_model = model_name
                    embedded_count += 1

        if embedded_count > 0:
            await session.commit()
        return embedded_count

    async def search_similar_memories(
        self,
        session: AsyncSession,
        project_id: str,
        query_vector: Sequence[float],
        limit: int = 8,
        min_similarity: float = 0.18,
    ) -> List[RetrievedMemory]:
        """Performs exact cosine similarity search over embedded active project memories."""
        if not query_vector or not project_id or not project_id.strip():
            return []
        res = await session.execute(
            select(ProjectMemory).where(
                ProjectMemory.project_id == project_id.strip(),
                ProjectMemory.status == "active",
                ProjectMemory.embedding_blob.is_not(None),
            )
        )
        rows = res.scalars().all()
        scored: List[tuple[float, RetrievedMemory]] = []
        for m in rows:
            if not m.embedding_blob:
                continue
            sim = cosine_similarity(query_vector, unpack_f32_vector(m.embedding_blob))
            if sim < min_similarity:
                continue
            scored.append(
                (
                    sim,
                    RetrievedMemory(
                        id=m.id,
                        category=m.category,
                        subject=m.subject,
                        content=m.content,
                        authority=m.authority,
                        status=m.status,
                        source_type=m.source_type,
                        priority=getattr(m, "priority", "retrievable") or "retrievable",
                    ),
                )
            )
        scored.sort(key=lambda item: item[0], reverse=True)
        return [item[1] for item in scored[:limit]]


vector_search_service = VectorSearchService()
