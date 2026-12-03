import re
from dataclasses import asdict, dataclass, field
from typing import Any, Dict, List, Optional
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from models.document import DocumentChunk, WorkspaceDocument
from retrieval.chunker import estimate_token_count
from retrieval.fts5_service import RetrievedChunk
from retrieval.hybrid_retriever import HybridRetrievalService, hybrid_retrieval_service
from retrieval.vector_service import EmbedCallback
from services.conversation_service import conversation_service
from services.project_service import project_service, sanitize_indexable_content
from services.web_search_service import WebSearchResultItem


STALE_FILE_REFUSAL_REGEX = re.compile(
    r"(?:"
    r"(?:unable to|cannot|can't|do not have access to|don't have the ability to|not able to)\s+"
    r"(?:directly\s+)?"
    r"(?:access|read|open|view|see|retrieve|inspect)"
    r"(?:\s*(?:,|or|and)\s*(?:access|read|open|view|see|retrieve|inspect))*\s+"
    r"(?:external\s+|attached\s+|uploaded\s+|pinned\s+|local\s+|the\s+|your\s+|any\s+|this\s+){0,3}"
    r"(?:files?|documents?|context(?:\s+file)?|attachments?)"
    r"|"
    r"(?:do not|don't)\s+have\s+(?:the\s+)?(?:capability|ability|access)\s+to\s+"
    r"(?:directly\s+)?"
    r"(?:access|read|open|view|inspect)"
    r"(?:\s*(?:,|or|and)\s*(?:access|read|open|view|inspect))*\s+"
    r"(?:files?|documents?|attachments?)"
    r")",
    re.IGNORECASE,
)

ATTACHED_FILE_HEADER_REGEX = re.compile(
    r"^=== (?:FILE|PINNED FILE|OPEN WORKSPACE TAB): (.+?) ===$",
    re.MULTILINE,
)

FILE_SECTION_START_REGEX = re.compile(
    r"=== (?:ATTACHED & PINNED CONTEXT FILES|FILE:|PINNED FILE:|OPEN WORKSPACE TAB:)"
)


def is_stale_file_refusal(text: Optional[str]) -> bool:
    """Returns True if an assistant message contains boilerplate refusing to read attached/context files."""
    if not text or not text.strip():
        return False
    return bool(STALE_FILE_REFUSAL_REGEX.search(text))


def sanitize_chat_history_for_attachments(
    messages: List[Dict[str, str]],
    has_attachments: bool,
) -> List[Dict[str, str]]:
    """Neutralizes stale assistant file-refusal turns so the LLM does not mirror prior refusals."""
    if not has_attachments:
        return [dict(m) for m in messages]

    sanitized: List[Dict[str, str]] = []
    for msg in messages:
        role = msg.get("role", "user")
        content = msg.get("content", "")
        if role == "assistant" and is_stale_file_refusal(content):
            sanitized.append(
                {
                    "role": "assistant",
                    "content": (
                        "[Earlier assistant reply omitted because the requested files "
                        "are now directly attached in the current turn.]"
                    ),
                }
            )
        else:
            sanitized.append({"role": role, "content": content})
    return sanitized


def format_user_message_with_attachments(
    user_text: str,
    attached_files_block: str,
    attached_filenames: Optional[List[str]] = None,
) -> str:
    """Wraps attached/pinned context files directly into the final user turn for maximum LLM salience."""
    block = (attached_files_block or "").strip()
    if not block:
        return user_text

    names = [n.strip() for n in (attached_filenames or []) if n and n.strip()]
    names_attr = f' names="{", ".join(names)}"' if names else ""
    return (
        f"<attached_context_files{names_attr}>\n"
        f"{block}\n"
        "</attached_context_files>\n\n"
        "[Instruction: The files above are the user's currently attached, uploaded, or pinned context files, "
        "already extracted to plain text. Answer the user's request below directly from these files first.]\n\n"
        f"{user_text}"
    )


def _extract_attached_filenames(text: str) -> List[str]:
    names: List[str] = []
    for match in ATTACHED_FILE_HEADER_REGEX.finditer(text):
        raw_name = match.group(1).strip()
        short_name = raw_name.replace("external://", "").rsplit("/", 1)[-1]
        if short_name and short_name not in names:
            names.append(short_name)
    return names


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
    attached_files_block: str = ""
    attached_filenames: List[str] = field(default_factory=list)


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
        default_token_budget: int = 9000,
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
        attached_parts: List[str] = []
        attached_filenames: List[str] = []

        def _append_attached_names(text: str) -> None:
            for fname in _extract_attached_filenames(text):
                if fname not in attached_filenames:
                    attached_filenames.append(fname)

        # Tier 1A: Explicit Context (surrounding text or manually attached files)
        if explicit_context and explicit_context.strip():
            cleaned_explicit = sanitize_indexable_content(explicit_context).strip()
            if (
                "=== FILE:" in cleaned_explicit
                and "=== ATTACHED & PINNED CONTEXT FILES" not in cleaned_explicit
            ):
                cleaned_explicit = (
                    "=== ATTACHED & PINNED CONTEXT FILES (EXTRACTED FULL TEXT) ===\n"
                    + cleaned_explicit
                )
            exp_tokens = estimate_token_count(cleaned_explicit)
            if exp_tokens > int(budget * 0.6):
                # Cap explicit context to 60% of budget so RAG, Canon & Memory have room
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

            # Separate file attachments / open workspace tabs from pure editor surrounding text
            file_match = FILE_SECTION_START_REGEX.search(cleaned_explicit)
            if file_match:
                file_slice = cleaned_explicit[file_match.start() :].strip()
                if file_slice:
                    attached_parts.append(file_slice)
                    _append_attached_names(file_slice)
            elif not cleaned_explicit.startswith("[Surrounding"):
                attached_parts.append(cleaned_explicit)
                _append_attached_names(cleaned_explicit)

        # Tier 1B: Active Document Excerpt (when chatting with an open editor tab)
        if active_document_excerpt and active_document_excerpt.strip():
            cleaned_excerpt = sanitize_indexable_content(active_document_excerpt).strip()
            if cleaned_excerpt and (
                not explicit_context or cleaned_excerpt not in explicit_context
            ):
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
            clean_pin_pid = project_id.strip()
            try:
                pins = await project_service.list_pins(session, clean_pin_pid)
                pin_blocks: List[str] = []
                for p in pins:
                    stripped_rel = p.relative_path.replace("external://", "")
                    pin_basename = stripped_rel.rsplit("/", 1)[-1]
                    if explicit_context and (
                        p.relative_path in explicit_context
                        or f"=== FILE: {pin_basename} ===" in explicit_context
                    ):
                        continue

                    raw_pin_content = (p.external_content or "").strip()
                    if not raw_pin_content and not p.is_external:
                        chunk_stmt = (
                            select(DocumentChunk.content)
                            .join(
                                WorkspaceDocument,
                                DocumentChunk.document_id == WorkspaceDocument.id,
                            )
                            .where(
                                WorkspaceDocument.project_id == clean_pin_pid,
                                WorkspaceDocument.relative_path == p.relative_path,
                            )
                            .order_by(DocumentChunk.chunk_index.asc())
                        )
                        chunk_rows = (await session.execute(chunk_stmt)).scalars().all()
                        raw_pin_content = "\n\n".join(
                            c.strip() for c in chunk_rows if c and c.strip()
                        )

                    pin_content = sanitize_indexable_content(raw_pin_content).strip()
                    if not pin_content:
                        continue

                    p_text = f"=== PINNED FILE: {p.relative_path} ===\n{pin_content}"
                    p_tokens = estimate_token_count(p_text)
                    if used_tokens + p_tokens > budget:
                        remaining_tokens = budget - used_tokens
                        if remaining_tokens <= 80:
                            break
                        rem_chars = max(120, remaining_tokens * 4 - 80)
                        p_text = (
                            f"=== PINNED FILE: {p.relative_path} ===\n"
                            + pin_content[:rem_chars]
                            + "\n[... truncated]"
                        )
                        p_tokens = estimate_token_count(p_text)

                    pin_blocks.append(p_text)
                    used_tokens += p_tokens
                    sources.append(
                        ContextSourceCitation(
                            source_type="pin",
                            label=f"Pinned: {p.relative_path}",
                            relative_path=p.relative_path,
                            token_count=p_tokens,
                            preview=pin_content[:140],
                        )
                    )
                if pin_blocks:
                    joined_pins = "\n\n".join(pin_blocks)
                    sections.append(joined_pins)
                    attached_parts.append(joined_pins)
                    _append_attached_names(joined_pins)
            except Exception:
                pass

        # Tier 2 & 3: Project-wide RAG Retrieval (Memories + Document Chunks + Past Chats)
        if session is not None and project_id and project_id.strip() and query.strip():
            clean_pid = project_id.strip()
            # Check project-level system instructions & workspace document inventory
            workspace_docs: List[WorkspaceDocument] = []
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

                docs_res = await session.execute(
                    select(WorkspaceDocument)
                    .where(WorkspaceDocument.project_id == clean_pid)
                    .order_by(WorkspaceDocument.relative_path.asc())
                )
                workspace_docs = list(docs_res.scalars().all())
                if workspace_docs:
                    inv_lines = [
                        f"- {d.relative_path} (filename: {d.filename}, format: {d.format_ext}, {d.word_count} words)"
                        + (" [CURRENTLY OPEN TAB]" if d.relative_path == active_doc_path else "")
                        for d in workspace_docs
                    ]
                    inv_block = (
                        f"=== WORKSPACE DOCUMENT INVENTORY ({len(workspace_docs)} files indexed) ===\n"
                        + "\n".join(inv_lines)
                    )
                    inv_tokens = estimate_token_count(inv_block)
                    if used_tokens + inv_tokens <= budget:
                        sections.append(inv_block)
                        used_tokens += inv_tokens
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

            # Supplement retrieved chunks with representative passages from other workspace files
            # so cross-document questions ("check other files", "what is in New Ch.md", etc.) always have cross-file context
            candidate_chunks: List[RetrievedChunk] = list(search_res.chunks)
            represented_paths = {c.relative_path for c in candidate_chunks}
            if workspace_docs and len(candidate_chunks) < max(top_k, len(workspace_docs) + 2):
                try:
                    other_doc_ids = [
                        d.id
                        for d in workspace_docs
                        if d.relative_path not in represented_paths
                        and d.relative_path != active_doc_path
                    ]
                    if other_doc_ids:
                        supp_stmt = (
                            select(
                                DocumentChunk,
                                WorkspaceDocument.relative_path,
                                WorkspaceDocument.filename,
                            )
                            .join(
                                WorkspaceDocument,
                                DocumentChunk.document_id == WorkspaceDocument.id,
                            )
                            .where(
                                DocumentChunk.project_id == clean_pid,
                                DocumentChunk.document_id.in_(other_doc_ids),
                                DocumentChunk.chunk_index <= 1,
                            )
                            .order_by(
                                WorkspaceDocument.relative_path.asc(),
                                DocumentChunk.chunk_index.asc(),
                            )
                        )
                        supp_rows = (await session.execute(supp_stmt)).all()
                        for c_obj, rel_p, fname in supp_rows:
                            breadcrumb = c_obj.heading_breadcrumb or fname or "Document"
                            citation = f"[{rel_p} | {breadcrumb}]"
                            candidate_chunks.append(
                                RetrievedChunk(
                                    chunk_id=c_obj.id,
                                    project_id=c_obj.project_id,
                                    document_id=c_obj.document_id,
                                    relative_path=rel_p,
                                    filename=fname,
                                    chunk_index=c_obj.chunk_index,
                                    heading_breadcrumb=breadcrumb,
                                    content=c_obj.content,
                                    start_char_offset=c_obj.start_char_offset,
                                    end_char_offset=c_obj.end_char_offset,
                                    token_count=c_obj.token_count,
                                    bm25_score=0.0,
                                    context_citation=citation,
                                )
                            )
                except Exception:
                    pass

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
            for chunk in candidate_chunks:
                clean_chunk_text = sanitize_indexable_content(chunk.content).strip()
                if not clean_chunk_text:
                    continue
                # Skip if exact content is already inside explicit_context
                if (
                    explicit_context
                    and clean_chunk_text in explicit_context
                ):
                    continue

                block = f"--- {chunk.context_citation} ---\n{clean_chunk_text}"
                chunk_tokens = estimate_token_count(block)
                if used_tokens + chunk_tokens > budget:
                    remaining_tokens = budget - used_tokens
                    if remaining_tokens > 80:
                        rem_chars = remaining_tokens * 4
                        truncated_block = (
                            f"--- {chunk.context_citation} ---\n"
                            + clean_chunk_text[:rem_chars]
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
                                preview=clean_chunk_text[:140],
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
                        preview=clean_chunk_text[:140],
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
                if pm.role == "assistant" and is_stale_file_refusal(pm.content):
                    continue
                pm_line = f"- [{pm.role.capitalize()} in prior thread]: {pm.content.strip()[:1500]}"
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
                    limit=8,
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
                    # Skip stale file-refusal boilerplate so it never poisons future threads
                    if m.role == "assistant" and is_stale_file_refusal(m.content):
                        continue
                    # Avoid duplicating the exact query currently being asked
                    if m.role == "user" and m.content.strip() == query.strip():
                        continue
                    chat_lines.append(
                        f"{m.role.capitalize()}: {m.content.strip()[:1500]}"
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
        attached_files_block = "\n\n".join(p for p in attached_parts if p.strip()).strip()
        return AssembledContext(
            formatted_context=formatted,
            sources=sources,
            total_tokens=used_tokens,
            retrieval_mode=retrieval_mode,
            conversation_id=resolved_conv_id,
            attached_files_block=attached_files_block,
            attached_filenames=attached_filenames,
        )


context_assembler = ContextAssembler()
