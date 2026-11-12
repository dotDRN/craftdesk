from dataclasses import asdict, dataclass, field
from typing import Any, Dict, List, Optional
from sqlalchemy.ext.asyncio import AsyncSession

from retrieval.chunker import estimate_token_count
from retrieval.hybrid_retriever import HybridRetrievalService, hybrid_retrieval_service
from retrieval.vector_service import EmbedCallback
from services.conversation_service import conversation_service
from services.project_service import project_service
from services.web_search_service import WebSearchResultItem


@dataclass
class ContextSourceCitation:
    source_type: str  # "chunk" | "memory" | "explicit" | "conversation" | "web" | "pin"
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
    conversation_id: Optional[str] = None


class ContextAssembler:
    """Assembles multi-tier universal RAG & memory context within a deterministic token budget.

    Tier 1: Explicit Context & Persistent Pins (Selection surrounding text, active doc excerpt, attached files)
    Tier 2: Project Rules & Governed Story Canon (project_memories)
    Tier 3: Hybrid RRF Retrieved Workspace Chunks (FTS5 BM25 + Vector Similarity) & Past Discussions (messages_fts)
    Tier 4: Online Web Research Evidence (WebSearchResultItem)
    Tier 5: Episodic Conversation Memory (Active Conversation rolling summary + recent verbatim turns)
    """

    def __init__(
        self,
        retriever: Optional[HybridRetrievalService] = None,
        default_token_budget: int = 8000,
    ):
        self.retriever = retriever or hybrid_retrieval_service
        self.default_token_budget = default_token_budget

    async def assemble(
        self,
        session: Optional[AsyncSession],
        query: str,
        project_id: Optional[str] = None,
        conversation_id: Optional[str] = None,
        explicit_context: Optional[str] = None,
        active_doc_path: Optional[str] = None,
        active_range: Optional[tuple[int, int]] = None,
        active_document_excerpt: Optional[str] = None,
        include_recent_chat: bool = True,
        web_results: Optional[List[WebSearchResultItem]] = None,
        top_k: int = 6,
        max_token_budget: Optional[int] = None,
        embed_fn: Optional[EmbedCallback] = None,
    ) -> AssembledContext:
        budget = max_token_budget or self.default_token_budget
        used_tokens = 0
        sections: List[str] = []
        sources: List[ContextSourceCitation] = []
        retrieval_mode = "explicit_only"
        resolved_conv_id = conversation_id

        # Tier 1A: Explicit Context (surrounding text or manually attached files)
        if explicit_context and explicit_context.strip():
            cleaned_explicit = explicit_context.strip()
            exp_tokens = estimate_token_count(cleaned_explicit)
            if exp_tokens > int(budget * 0.5):
                # Cap explicit context to 50% of budget so RAG, Canon & Memory have room
                max_chars = int(budget * 0.5) * 4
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

        # Tier 1B: Active Document Excerpt (when chatting with an open editor tab)
        if (
            active_document_excerpt
            and active_document_excerpt.strip()
            and (
                not explicit_context
                or active_document_excerpt.strip()[:120] not in explicit_context
            )
        ):
            cleaned_excerpt = active_document_excerpt.strip()
            exc_tokens = estimate_token_count(cleaned_excerpt)
            max_exc_tokens = int(budget * 0.25)
            if exc_tokens > max_exc_tokens:
                cleaned_excerpt = (
                    cleaned_excerpt[: max_exc_tokens * 4]
                    + "\n[... active document excerpt truncated]"
                )
                exc_tokens = estimate_token_count(cleaned_excerpt)

            if used_tokens + exc_tokens <= budget:
                doc_header = (
                    f"=== ACTIVE EDITOR DOCUMENT ({active_doc_path or 'Untitled'}) ===\n"
                    f"{cleaned_excerpt}"
                )
                sections.append(doc_header)
                used_tokens += exc_tokens
                sources.append(
                    ContextSourceCitation(
                        source_type="explicit",
                        label=f"Active Document: {active_doc_path or 'Current Tab'}",
                        relative_path=active_doc_path,
                        token_count=exc_tokens,
                        preview=cleaned_excerpt[:140],
                    )
                )

        # Tier 1C: Persistent SQLite Project Context Pins
        if session is not None and project_id and project_id.strip():
            try:
                pins = await project_service.list_pins(session, project_id.strip())
                pin_blocks: List[str] = []
                for p in pins:
                    if not p.external_content or not p.external_content.strip():
                        continue
                    if explicit_context and p.relative_path in explicit_context:
                        continue
                    p_text = f"=== PINNED FILE: {p.relative_path} ===\n{p.external_content.strip()}"
                    p_tokens = estimate_token_count(p_text)
                    if used_tokens + p_tokens > budget:
                        break
                    pin_blocks.append(p_text)
                    used_tokens += p_tokens
                    sources.append(
                        ContextSourceCitation(
                            source_type="pin",
                            label=f"Pinned: {p.relative_path}",
                            relative_path=p.relative_path,
                            token_count=p_tokens,
                            preview=p.external_content.strip()[:140],
                        )
                    )
                if pin_blocks:
                    sections.append("\n\n".join(pin_blocks))
            except Exception:
                pass

        # Tier 2 & 3: Project-wide RAG Retrieval (Memories + Document Chunks + Past Chats)
        if session is not None and project_id and project_id.strip() and query.strip():
            clean_pid = project_id.strip()
            # Check project-level system instructions
            try:
                proj_obj = await project_service.get_project(session, clean_pid)
                if (
                    proj_obj
                    and proj_obj.system_instructions
                    and proj_obj.system_instructions.strip()
                ):
                    inst_block = (
                        "=== PROJECT WRITING RULES ===\n"
                        f"{proj_obj.system_instructions.strip()}"
                    )
                    inst_tokens = estimate_token_count(inst_block)
                    if used_tokens + inst_tokens <= budget:
                        sections.append(inst_block)
                        used_tokens += inst_tokens
            except Exception:
                pass

            search_res = await self.retriever.retrieve(
                session=session,
                project_id=clean_pid,
                query=query,
                top_k=top_k,
                active_doc_path=active_doc_path,
                active_range=active_range,
                embed_fn=embed_fn,
                exclude_conversation_id=conversation_id,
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

            # Pack Tier 3A: Hybrid Retrieved Document Chunks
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

            # Pack Tier 3B: Relevant Past Conversation Messages (from messages_fts)
            past_msg_lines: List[str] = []
            for pm in getattr(search_res, "messages", []) or []:
                pm_line = f"- [{pm.role.capitalize()} in prior thread]: {pm.content.strip()[:300]}"
                pm_tokens = estimate_token_count(pm_line)
                if used_tokens + pm_tokens > budget:
                    break
                past_msg_lines.append(pm_line)
                used_tokens += pm_tokens
                sources.append(
                    ContextSourceCitation(
                        source_type="conversation",
                        label=f"Past Discussion ({pm.role})",
                        score=pm.bm25_score,
                        token_count=pm_tokens,
                        preview=pm.content.strip()[:140],
                    )
                )

            if past_msg_lines:
                sections.append(
                    "=== RELEVANT PAST DISCUSSIONS ===\n" + "\n".join(past_msg_lines)
                )

        # Tier 4: Online Web Research Evidence
        if web_results:
            web_blocks: List[str] = []
            for item in web_results:
                w_block = f"- [{item.title}] ({item.url}):\n  {item.snippet}"
                w_tokens = estimate_token_count(w_block)
                if used_tokens + w_tokens > budget:
                    break
                web_blocks.append(w_block)
                used_tokens += w_tokens
                sources.append(
                    ContextSourceCitation(
                        source_type="web",
                        label=item.title,
                        relative_path=item.url,
                        score=1.0,
                        token_count=w_tokens,
                        preview=item.snippet[:140],
                    )
                )
            if web_blocks:
                sections.append(
                    "=== ONLINE WEB RESEARCH EVIDENCE ===\n" + "\n".join(web_blocks)
                )

        # Tier 5: Episodic Conversation Memory (Active Project Thread)
        if (
            include_recent_chat
            and session is not None
            and ((project_id and project_id.strip()) or (conversation_id and conversation_id.strip()))
        ):
            try:
                conv, recent_msgs = await conversation_service.get_recent_project_messages(
                    session=session,
                    project_id=project_id,
                    conversation_id=conversation_id,
                    limit=6,
                )
                if conv:
                    resolved_conv_id = conv.id
                chat_lines: List[str] = []
                if conv and conv.rolling_summary and conv.rolling_summary.strip():
                    chat_lines.append(
                        f"[Earlier Discussion Summary]:\n{conv.rolling_summary.strip()}"
                    )
                for m in recent_msgs:
                    # Skip raw remember commands since active canon is governed in Tier 2
                    if m.task_type == "remember":
                        continue
                    # Avoid duplicating the exact query currently being asked
                    if m.role == "user" and m.content.strip() == query.strip():
                        continue
                    chat_lines.append(
                        f"{m.role.capitalize()}: {m.content.strip()[:500]}"
                    )
                if chat_lines:
                    chat_block = "=== RECENT PROJECT CONVERSATION MEMORY ===\n" + "\n".join(
                        chat_lines
                    )
                    c_tokens = estimate_token_count(chat_block)
                    if used_tokens + c_tokens <= budget:
                        sections.append(chat_block)
                        used_tokens += c_tokens
                        sources.append(
                            ContextSourceCitation(
                                source_type="conversation",
                                label=f"Active Chat Memory ({len(recent_msgs)} recent turns)",
                                token_count=c_tokens,
                                preview=chat_lines[-1][:140],
                            )
                        )
            except Exception:
                pass

        formatted = "\n\n".join(sections)
        return AssembledContext(
            formatted_context=formatted,
            sources=sources,
            total_tokens=used_tokens,
            retrieval_mode=retrieval_mode,
            conversation_id=resolved_conv_id,
        )


context_assembler = ContextAssembler()
