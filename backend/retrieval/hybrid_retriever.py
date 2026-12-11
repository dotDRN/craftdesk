from dataclasses import dataclass, field
from typing import Dict, List, Optional, Sequence
from sqlalchemy.ext.asyncio import AsyncSession

from services.runtime_settings_service import get_cached_runtime_settings

from retrieval.fts5_service import (
    FTS5SearchService,
    RetrievedChatMessage,
    RetrievedChunk,
    RetrievedMemory,
    fts5_search_service,
)
from retrieval.vector_service import (
    EmbedCallback,
    VectorSearchService,
    format_query_for_embedding,
    vector_search_service,
)


@dataclass
class HybridSearchResult:
    query: str
    total_matches: int
    retrieval_mode: str = "fts5"
    chunks: List[RetrievedChunk] = field(default_factory=list)
    memories: List[RetrievedMemory] = field(default_factory=list)
    messages: List[RetrievedChatMessage] = field(default_factory=list)


def reciprocal_rank_fusion(
    lexical_chunks: List[RetrievedChunk],
    semantic_chunks: List[RetrievedChunk],
    k: int = 60,
    lexical_weight: float = 1.0,
    semantic_weight: float = 1.0,
) -> List[RetrievedChunk]:
    """Fuses lexical (BM25) and semantic (Cosine) ranked chunk lists using Reciprocal Rank Fusion (RRF).

    RRF_Score(d) = sum_{m in {lex, sem}} weight_m / (k + rank_m(d))
    where rank_m(d) starts at 1 for the top-ranked item.
    """
    rrf_scores: Dict[int, float] = {}
    chunk_map: Dict[int, RetrievedChunk] = {}

    for rank_idx, chunk in enumerate(lexical_chunks, start=1):
        cid = chunk.chunk_id
        chunk_map[cid] = chunk
        rrf_scores[cid] = rrf_scores.get(cid, 0.0) + (
            lexical_weight / (k + rank_idx)
        )

    for rank_idx, chunk in enumerate(semantic_chunks, start=1):
        cid = chunk.chunk_id
        if cid not in chunk_map:
            chunk_map[cid] = chunk
        rrf_scores[cid] = rrf_scores.get(cid, 0.0) + (
            semantic_weight / (k + rank_idx)
        )

    sorted_ids = sorted(
        rrf_scores.keys(),
        key=lambda cid: rrf_scores[cid],
        reverse=True,
    )

    fused: List[RetrievedChunk] = []
    for cid in sorted_ids:
        base = chunk_map[cid]
        fused.append(
            RetrievedChunk(
                chunk_id=base.chunk_id,
                project_id=base.project_id,
                document_id=base.document_id,
                relative_path=base.relative_path,
                filename=base.filename,
                chunk_index=base.chunk_index,
                heading_breadcrumb=base.heading_breadcrumb,
                content=base.content,
                start_char_offset=base.start_char_offset,
                end_char_offset=base.end_char_offset,
                token_count=base.token_count,
                bm25_score=round(rrf_scores[cid], 6),
                context_citation=base.context_citation,
            )
        )
    return fused


class HybridRetrievalService:
    """Combines SQLite FTS5 BM25 keyword retrieval and local vector similarity via RRF.

    Automatically degrades to FTS5-only if the embedding model is unavailable or
    if chunks do not yet have vector embeddings.
    """

    def __init__(
        self,
        fts_service: Optional[FTS5SearchService] = None,
        vec_service: Optional[VectorSearchService] = None,
    ):
        self.fts_service = fts_service or fts5_search_service
        self.vec_service = vec_service or vector_search_service

    async def retrieve(
        self,
        session: AsyncSession,
        project_id: str,
        query: str,
        top_k: int = 8,
        active_doc_path: Optional[str] = None,
        active_range: Optional[tuple[int, int]] = None,
        embed_fn: Optional[EmbedCallback] = None,
        query_vector: Optional[Sequence[float]] = None,
        rrf_k: int = 60,
        exclude_conversation_id: Optional[str] = None,
        include_confirmed_canon: bool = True,
    ) -> HybridSearchResult:
        # 1. Execute fast FTS5 lexical search
        lexical_chunks = await self.fts_service.search_chunks(
            session=session,
            project_id=project_id,
            query=query,
            limit=top_k * 2,
            active_doc_path=active_doc_path,
            active_range=active_range,
        )

        # 2. Retrieve always-on canon + FTS5 matching project memories + confirmed canon
        always_on = await self.fts_service.get_always_on_canon(
            session=session,
            project_id=project_id,
            limit=25,
        )
        fts_memories = await self.fts_service.search_memories(
            session=session,
            project_id=project_id,
            query=query,
            limit=8,
        )
        memories: List[RetrievedMemory] = []
        seen_mem_ids: set[str] = set()
        for m in always_on:
            if m.id not in seen_mem_ids:
                memories.append(m)
                seen_mem_ids.add(m.id)
        for m in fts_memories:
            if m.id not in seen_mem_ids:
                memories.append(m)
                seen_mem_ids.add(m.id)
        if include_confirmed_canon:
            confirmed = await self.fts_service.get_confirmed_canon(
                session=session,
                project_id=project_id,
                limit=10,
            )
            for c_mem in confirmed:
                if c_mem.id not in seen_mem_ids:
                    memories.append(c_mem)
                    seen_mem_ids.add(c_mem.id)

        # 2b. Search past conversation messages via messages_fts (gated by runtime settings)
        runtime_cfg = get_cached_runtime_settings()
        if runtime_cfg.cross_thread_memory_enabled:
            past_messages = await self.fts_service.search_messages(
                session=session,
                project_id=project_id,
                query=query,
                exclude_conversation_id=exclude_conversation_id,
                limit=4,
                max_age_days=runtime_cfg.cross_thread_max_age_days,
            )
        else:
            past_messages = []

        # 3. Attempt semantic vector search if query_vector or embed_fn is available
        resolved_vector: Optional[Sequence[float]] = query_vector
        if resolved_vector is None and embed_fn is not None and query.strip():
            try:
                formatted_q = format_query_for_embedding(query)
                vecs = await embed_fn([formatted_q])
                if vecs and vecs[0]:
                    resolved_vector = vecs[0]
            except Exception:
                # Graceful degradation to FTS5-only when embedding model is unreachable
                resolved_vector = None

        semantic_chunks: List[RetrievedChunk] = []
        if resolved_vector:
            try:
                semantic_chunks = await self.vec_service.search_similar_chunks(
                    session=session,
                    project_id=project_id,
                    query_vector=resolved_vector,
                    limit=top_k * 2,
                    active_doc_path=active_doc_path,
                    active_range=active_range,
                )
            except Exception:
                semantic_chunks = []
            try:
                semantic_memories = await self.vec_service.search_similar_memories(
                    session=session,
                    project_id=project_id,
                    query_vector=resolved_vector,
                    limit=6,
                )
                for sm in semantic_memories:
                    if sm.id not in seen_mem_ids:
                        memories.append(sm)
                        seen_mem_ids.add(sm.id)
            except Exception:
                pass

        # 4. Fuse or fallback
        if semantic_chunks:
            retrieval_mode = "hybrid"
            fused = reciprocal_rank_fusion(
                lexical_chunks=lexical_chunks,
                semantic_chunks=semantic_chunks,
                k=rrf_k,
            )
            final_chunks = self.fts_service._merge_adjacent_chunks(fused)[:top_k]
        else:
            retrieval_mode = "fts5"
            final_chunks = lexical_chunks[:top_k]

        return HybridSearchResult(
            query=query,
            total_matches=len(final_chunks) + len(memories) + len(past_messages),
            retrieval_mode=retrieval_mode,
            chunks=final_chunks,
            memories=memories,
            messages=past_messages,
        )


hybrid_retrieval_service = HybridRetrievalService()
