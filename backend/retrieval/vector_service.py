from collections import OrderedDict
from dataclasses import dataclass
import math
import struct
from typing import Awaitable, Callable, List, Optional, Sequence, Tuple
from sqlalchemy import func, select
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


def normalize_vector(vec: Sequence[float]) -> Tuple[float, ...]:
    """Normalizes a float sequence to unit L2 length for fast sumprod cosine similarity."""
    if not vec:
        return ()
    norm = math.sqrt(math.sumprod(vec, vec))
    if norm <= 1e-12:
        return ()
    return tuple(float(v) / norm for v in vec)


def cosine_similarity(vec_a: Sequence[float], vec_b: Sequence[float]) -> float:
    """Computes exact cosine similarity between two equal-length vectors using math.sumprod."""
    if not vec_a or not vec_b or len(vec_a) != len(vec_b):
        return 0.0

    dot = math.sumprod(vec_a, vec_b)
    norm_a = math.sumprod(vec_a, vec_a)
    norm_b = math.sumprod(vec_b, vec_b)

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


@dataclass(frozen=True)
class _CachedChunkVec:
    chunk_id: int
    document_id: str
    relative_path: str
    start_char_offset: int
    end_char_offset: int
    unit_vec: Tuple[float, ...]


@dataclass
class _ProjectVectorCacheEntry:
    fingerprint: Tuple[int, int]
    items: List[_CachedChunkVec]


class VectorSearchService:
    """Manages local float32 chunk embeddings stored in SQLite and fast cached cosine search."""

    MAX_CACHED_PROJECTS = 4

    def __init__(self) -> None:
        self._chunk_cache: OrderedDict[Tuple[int, str], _ProjectVectorCacheEntry] = OrderedDict()

    @staticmethod
    def _bind_id(session: AsyncSession) -> int:
        try:
            bind = session.get_bind()
        except Exception:
            bind = getattr(session, "bind", None)
        if bind is None:
            return 0
        target = getattr(bind, "sync_engine", None) or getattr(bind, "engine", None) or bind
        return id(target)

    def invalidate_project_cache(self, project_id: Optional[str] = None) -> None:
        """Invalidates cached project vectors (or all projects if project_id is None)."""
        if project_id is None:
            self._chunk_cache.clear()
            return
        clean_pid = project_id.strip()
        keys_to_drop = [k for k in self._chunk_cache.keys() if k[1] == clean_pid]
        for k in keys_to_drop:
            self._chunk_cache.pop(k, None)

    async def _get_cached_chunk_vectors(
        self,
        session: AsyncSession,
        project_id: str,
    ) -> List[_CachedChunkVec]:
        fp_stmt = select(
            func.count(DocumentChunk.id),
            func.coalesce(func.max(DocumentChunk.id), 0),
        ).where(
            DocumentChunk.project_id == project_id,
            DocumentChunk.embedding_blob.is_not(None),
        )
        fp_row = (await session.execute(fp_stmt)).first()
        fingerprint = (int(fp_row[0] or 0), int(fp_row[1] or 0)) if fp_row else (0, 0)
        if fingerprint[0] == 0:
            self.invalidate_project_cache(project_id)
            return []

        cache_key = (self._bind_id(session), project_id)
        cached = self._chunk_cache.get(cache_key)
        if cached is not None and cached.fingerprint == fingerprint:
            self._chunk_cache.move_to_end(cache_key)
            return cached.items

        vec_stmt = (
            select(
                DocumentChunk.id,
                DocumentChunk.document_id,
                WorkspaceDocument.relative_path,
                DocumentChunk.start_char_offset,
                DocumentChunk.end_char_offset,
                DocumentChunk.embedding_blob,
            )
            .join(WorkspaceDocument, DocumentChunk.document_id == WorkspaceDocument.id)
            .where(
                DocumentChunk.project_id == project_id,
                DocumentChunk.embedding_blob.is_not(None),
            )
        )
        rows = (await session.execute(vec_stmt)).all()
        items: List[_CachedChunkVec] = []
        for cid, doc_id, rel_path, start_off, end_off, blob in rows:
            if not blob:
                continue
            unit_v = normalize_vector(unpack_f32_vector(blob))
            if not unit_v:
                continue
            items.append(
                _CachedChunkVec(
                    chunk_id=int(cid),
                    document_id=str(doc_id),
                    relative_path=str(rel_path),
                    start_char_offset=int(start_off or 0),
                    end_char_offset=int(end_off or 0),
                    unit_vec=unit_v,
                )
            )

        self._chunk_cache[cache_key] = _ProjectVectorCacheEntry(
            fingerprint=fingerprint,
            items=items,
        )
        self._chunk_cache.move_to_end(cache_key)
        while len(self._chunk_cache) > self.MAX_CACHED_PROJECTS:
            self._chunk_cache.popitem(last=False)
        return items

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
            for chunk_obj in chunks:
                self.invalidate_project_cache(chunk_obj.project_id)
                break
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
            self.invalidate_project_cache(project_id)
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
        """Performs exact cosine similarity search over cached unit vectors and fetches only top-K chunk texts."""
        if not query_vector or not project_id or not project_id.strip():
            return []
        project_id = project_id.strip()

        q_unit = normalize_vector(query_vector)
        if not q_unit:
            return []
        q_len = len(q_unit)

        cached_vecs = await self._get_cached_chunk_vectors(session, project_id)
        if not cached_vecs:
            return []

        scored_ids: List[tuple[float, int]] = []
        for entry in cached_vecs:
            if len(entry.unit_vec) != q_len:
                continue

            # Overlap suppression with active editor selection
            if (
                active_doc_path
                and active_range
                and active_range[1] > active_range[0]
                and entry.relative_path == active_doc_path
            ):
                sel_start, sel_end = active_range
                if not (
                    entry.end_char_offset < sel_start
                    or entry.start_char_offset > sel_end
                ):
                    continue

            sim = float(math.sumprod(q_unit, entry.unit_vec))
            if sim < min_similarity:
                continue
            scored_ids.append((sim, entry.chunk_id))

        if not scored_ids:
            return []

        scored_ids.sort(key=lambda item: item[0], reverse=True)
        top_hits = scored_ids[:limit]
        score_by_id = {cid: sim for sim, cid in top_hits}
        top_id_list = [cid for _sim, cid in top_hits]

        stmt = (
            select(DocumentChunk, WorkspaceDocument.relative_path, WorkspaceDocument.filename)
            .join(WorkspaceDocument, DocumentChunk.document_id == WorkspaceDocument.id)
            .where(DocumentChunk.id.in_(top_id_list))
        )
        rows = (await session.execute(stmt)).all()
        row_by_id = {int(c_obj.id): (c_obj, rel_path, filename) for c_obj, rel_path, filename in rows}

        results: List[RetrievedChunk] = []
        for sim, cid in top_hits:
            row = row_by_id.get(cid)
            if not row:
                continue
            chunk_obj, rel_path, filename = row
            breadcrumb = chunk_obj.heading_breadcrumb or "Document"
            citation = f"[{rel_path} | {breadcrumb}]"
            results.append(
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
                    bm25_score=round(score_by_id.get(cid, sim), 4),
                    context_citation=citation,
                )
            )

        return results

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
        q_unit = normalize_vector(query_vector)
        if not q_unit:
            return []
        q_len = len(q_unit)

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
            mem_unit = normalize_vector(unpack_f32_vector(m.embedding_blob))
            if not mem_unit or len(mem_unit) != q_len:
                continue
            sim = float(math.sumprod(q_unit, mem_unit))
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
