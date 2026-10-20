from dataclasses import asdict, dataclass, field
from typing import Any, Dict, List, Optional
from sqlalchemy.ext.asyncio import AsyncSession

from retrieval.chunker import estimate_token_count
from retrieval.hybrid_retriever import HybridRetrievalService, hybrid_retrieval_service
from retrieval.vector_service import EmbedCallback


@dataclass
class ContextSourceCitation:
    source_type: str  # "chunk" | "memory" | "explicit"
    label: str
    relative_path: Optional[str] = None
    heading_breadcrumb: Optional[str] = None
    score: float = 0.0
    token_count: int = 0
    preview: str = ""

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


@dataclass
class AssembledContext:
    formatted_context: str
    sources: List[ContextSourceCitation] = field(default_factory=list)
    total_tokens: int = 0
    retrieval_mode: str = "explicit_only"


class ContextAssembler:
    """Assembles multi-tier RAG context within a deterministic token budget.

    Tier 1: Explicit Context (Editor selection surrounding text / manually attached files)
    Tier 2: Governed Project Memories / Story Canon
    Tier 3: Hybrid RRF Retrieved Workspace Chunks (FTS5 BM25 + Vector Similarity)
    """

    def __init__(
        self,
        retriever: Optional[HybridRetrievalService] = None,
        default_token_budget: int = 6000,
    ):
        self.retriever = retriever or hybrid_retrieval_service
        self.default_token_budget = default_token_budget

    async def assemble(
        self,
        session: Optional[AsyncSession],
        query: str,
        project_id: Optional[str] = None,
        explicit_context: Optional[str] = None,
        active_doc_path: Optional[str] = None,
        active_range: Optional[tuple[int, int]] = None,
        top_k: int = 6,
        max_token_budget: Optional[int] = None,
        embed_fn: Optional[EmbedCallback] = None,
    ) -> AssembledContext:
        budget = max_token_budget or self.default_token_budget
        used_tokens = 0
        sections: List[str] = []
        sources: List[ContextSourceCitation] = []
        retrieval_mode = "explicit_only"

        # Tier 1: Explicit Context (surrounding text or manually attached files)
        if explicit_context and explicit_context.strip():
            cleaned_explicit = explicit_context.strip()
            exp_tokens = estimate_token_count(cleaned_explicit)
            if exp_tokens > int(budget * 0.6):
                # Cap explicit context to 60% of budget so RAG still has room
                max_chars = int(budget * 0.6) * 4
                cleaned_explicit = (
                    cleaned_explicit[:max_chars] + "\n[... explicit context truncated]"
                )
                exp_tokens = estimate_token_count(cleaned_explicit)

            sections.append(cleaned_explicit)
            used_tokens += exp_tokens
            sources.append(
                ContextSourceCitation(
                    source_type="explicit",
                    label="Active Selection / Attached Context",
                    relative_path=active_doc_path,
                    token_count=exp_tokens,
                    preview=cleaned_explicit[:140],
                )
            )

        # Tier 2 & 3: Project-wide RAG Retrieval (Memories + Document Chunks)
        if session is not None and project_id and project_id.strip() and query.strip():
            search_res = await self.retriever.retrieve(
                session=session,
                project_id=project_id.strip(),
                query=query,
                top_k=top_k,
                active_doc_path=active_doc_path,
                active_range=active_range,
                embed_fn=embed_fn,
            )
            retrieval_mode = search_res.retrieval_mode

            # Pack Tier 2: Project Memories (Canon)
            memory_lines: List[str] = []
            for mem in search_res.memories:
                mem_block = f"- [{mem.category.upper()}: {mem.subject}] ({mem.authority}): {mem.content}"
                mem_tokens = estimate_token_count(mem_block)
                if used_tokens + mem_tokens > budget:
                    break
                memory_lines.append(mem_block)
                used_tokens += mem_tokens
                sources.append(
                    ContextSourceCitation(
                        source_type="memory",
                        label=f"{mem.category}: {mem.subject}",
                        score=1.0 if mem.authority == "user_confirmed" else 0.5,
                        token_count=mem_tokens,
                        preview=mem.content[:140],
                    )
                )

            if memory_lines:
                sections.append(
                    "=== PROJECT CANON & MEMORIES ===\n" + "\n".join(memory_lines)
                )

            # Pack Tier 3: Hybrid Retrieved Document Chunks
            chunk_blocks: List[str] = []
            for chunk in search_res.chunks:
                # Skip if exact content is already inside explicit_context
                if (
                    explicit_context
                    and chunk.content.strip()
                    and chunk.content.strip() in explicit_context
                ):
                    continue

                block = f"--- {chunk.context_citation} ---\n{chunk.content.strip()}"
                chunk_tokens = estimate_token_count(block)
                if used_tokens + chunk_tokens > budget:
                    remaining_tokens = budget - used_tokens
                    if remaining_tokens > 80:
                        rem_chars = remaining_tokens * 4
                        truncated_block = (
                            f"--- {chunk.context_citation} ---\n"
                            + chunk.content.strip()[:rem_chars]
                            + "\n[... truncated]"
                        )
                        t_tokens = estimate_token_count(truncated_block)
                        chunk_blocks.append(truncated_block)
                        used_tokens += t_tokens
                        sources.append(
                            ContextSourceCitation(
                                source_type="chunk",
                                label=chunk.context_citation,
                                relative_path=chunk.relative_path,
                                heading_breadcrumb=chunk.heading_breadcrumb,
                                score=chunk.bm25_score,
                                token_count=t_tokens,
                                preview=chunk.content.strip()[:140],
                            )
                        )
                    break

                chunk_blocks.append(block)
                used_tokens += chunk_tokens
                sources.append(
                    ContextSourceCitation(
                        source_type="chunk",
                        label=chunk.context_citation,
                        relative_path=chunk.relative_path,
                        heading_breadcrumb=chunk.heading_breadcrumb,
                        score=chunk.bm25_score,
                        token_count=chunk_tokens,
                        preview=chunk.content.strip()[:140],
                    )
                )

            if chunk_blocks:
                sections.append(
                    "=== RETRIEVED WORKSPACE PASSAGES ===\n"
                    + "\n\n".join(chunk_blocks)
                )

        formatted = "\n\n".join(sections)
        return AssembledContext(
            formatted_context=formatted,
            sources=sources,
            total_tokens=used_tokens,
            retrieval_mode=retrieval_mode,
        )


context_assembler = ContextAssembler()
