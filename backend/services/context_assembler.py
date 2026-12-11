import re
import time
from dataclasses import asdict, dataclass, field
from typing import Any, Dict, List, Optional, Tuple
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from models.document import DocumentChunk, WorkspaceDocument
from retrieval.chunker import StructuralChunker, estimate_token_count
from retrieval.fts5_service import RetrievedChunk
from retrieval.hybrid_retriever import HybridRetrievalService, hybrid_retrieval_service
from retrieval.vector_service import EmbedCallback
from services.conversation_service import conversation_service
from services.project_service import project_service, sanitize_indexable_content
from services.structured_context import (
    AttachedSourceItem,
    CanonRuleItem,
    RetrievedPassageItem,
    StructuredContextPacket,
    WebEvidenceItem,
)
from services.web_search_service import WebSearchResultItem
from services.runtime_settings_service import get_cached_runtime_settings

DEFAULT_MODEL_CONTEXT_WINDOW = 12288

QUERY_STOPWORDS = {
    "the", "a", "an", "is", "was", "were", "and", "or", "in", "on", "at", "to", "for", "of", "with",
    "what", "who", "where", "when", "why", "how", "which", "whose", "whom",
    "does", "do", "did", "done", "can", "could", "would", "should", "will", "shall", "may", "might",
    "about", "from", "this", "that", "these", "those", "have", "has", "had", "are", "been", "being",
    "there", "their", "they", "them", "then", "than", "into", "onto", "over", "under",
    "your", "yours", "you", "me", "my", "mine", "our", "ours", "we", "us", "it", "its",
    "file", "files", "document", "documents", "doc", "attached", "context",
    "please", "tell", "give", "explain", "describe", "summary", "summarize", "read", "check", "find",
    "according", "based", "say", "says", "said", "mention", "mentions", "mentioned",
}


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
        "already extracted to plain text. Answer strictly from the exact text above: verify every name, number, "
        "date, and quote against the provided text. If a detail is not present or falls in an omitted section, "
        "state clearly that it is not visible in the provided excerpt instead of guessing or inventing details.]\n\n"
        f"{user_text}"
    )


def _extract_meaningful_query_terms(query: str) -> List[str]:
    tokens = re.findall(r"\b[\w'-]+\b", (query or "").lower())
    terms: List[str] = []
    for tok in tokens:
        cleaned = re.sub(r"[^\w]", "", tok)
        if not cleaned:
            continue
        if cleaned.isdigit() or (len(cleaned) >= 2 and cleaned not in QUERY_STOPWORDS):
            if cleaned not in terms:
                terms.append(cleaned)
    return terms


def _split_oversized_text_slices(text: str, slice_chars: int = 1100) -> List[str]:
    """Splits text without structural headings/blank lines into paragraph- or window-sized slices."""
    paragraphs = [p.strip() for p in re.split(r"\n{2,}", text) if p.strip()]
    if len(paragraphs) > 1:
        slices: List[str] = []
        buf: List[str] = []
        buf_len = 0
        for p in paragraphs:
            if len(p) > slice_chars:
                if buf:
                    slices.append("\n\n".join(buf))
                    buf = []
                    buf_len = 0
                for start in range(0, len(p), slice_chars):
                    slices.append(p[start : start + slice_chars].strip())
            elif buf_len + len(p) > slice_chars and buf:
                slices.append("\n\n".join(buf))
                buf = [p]
                buf_len = len(p)
            else:
                buf.append(p)
                buf_len += len(p) + 2
        if buf:
            slices.append("\n\n".join(buf))
        return slices

    return [text[i : i + slice_chars].strip() for i in range(0, len(text), slice_chars) if text[i : i + slice_chars].strip()]


def _select_relevant_excerpts(
    text: str,
    query: str,
    max_tokens: int,
    filename: str = "document",
) -> Tuple[str, int, int, bool]:
    """Selects opening + query-relevant sections of an oversized document within max_tokens.

    Returns (selected_text, included_chars, total_chars, truncated).
    """
    cleaned = (text or "").strip()
    total_chars = len(cleaned)
    if not cleaned:
        return "", 0, 0, False

    if max_tokens <= 0 or estimate_token_count(cleaned) <= max_tokens:
        return cleaned, total_chars, total_chars, False

    # Reserve tokens for the truncation/coverage note
    note_reserve = 45
    effective_budget = max(80, max_tokens - note_reserve)

    if effective_budget <= 140:
        head = cleaned[: max(120, effective_budget * 4)]
        pct = max(1, min(99, round((len(head) / max(1, total_chars)) * 100)))
        out = (
            f"{head}\n\n"
            f'[Note: Showing ~{pct}% of "{filename}" (opening excerpt). Do not guess facts from omitted sections.]'
        )
        return out, len(head), total_chars, True

    chunker = StructuralChunker(target_tokens=280, max_tokens=420)
    chunk_res = chunker.chunk_document(cleaned, filename=filename)
    raw_chunks = [c.content.strip() for c in chunk_res.chunks if c.content.strip()]

    # Fallback slicing when document lacks headings/blank lines or has giant single blocks
    if len(raw_chunks) <= 1 or any(estimate_token_count(c) > max(450, effective_budget // 2) for c in raw_chunks):
        expanded: List[str] = []
        if raw_chunks:
            for rc in raw_chunks:
                if estimate_token_count(rc) > max(420, effective_budget // 2):
                    expanded.extend(_split_oversized_text_slices(rc, slice_chars=1100))
                else:
                    expanded.append(rc)
        else:
            expanded = _split_oversized_text_slices(cleaned, slice_chars=1100)
        raw_chunks = [c for c in expanded if c]

    if len(raw_chunks) <= 1:
        head = cleaned[: effective_budget * 4]
        pct = max(1, min(99, round((len(head) / max(1, total_chars)) * 100)))
        out = (
            f"{head}\n\n"
            f'[Note: Showing ~{pct}% of "{filename}" (opening excerpt). Do not guess facts from omitted sections.]'
        )
        return out, len(head), total_chars, True

    terms = _extract_meaningful_query_terms(query)
    # Also extract 2-word phrases and capitalized/numeric entities from original query
    phrases: List[str] = []
    if len(terms) >= 2:
        for i in range(len(terms) - 1):
            phrases.append(f"{terms[i]} {terms[i + 1]}")
    proper_entities = [
        w.lower()
        for w in re.findall(r"\b[A-Z][a-zA-Z0-9_-]{2,}\b|\b\d{2,}\b", query or "")
        if w.lower() not in QUERY_STOPWORDS
    ]

    scored: List[Tuple[int, float, str]] = []
    for idx, chunk_text in enumerate(raw_chunks):
        lower_chunk = chunk_text.lower()
        score = 0.0
        for term in terms:
            count = lower_chunk.count(term)
            if count > 0:
                # Term presence + capped frequency boost
                score += 3.0 + min(3, count) * 1.0
        for phrase in phrases:
            if phrase in lower_chunk:
                score += 6.0
        for ent in proper_entities:
            if ent in lower_chunk:
                score += 4.5
        scored.append((idx, score, chunk_text))

    selected_indices: List[int] = []
    used = 0

    # Always include opening chunk (index 0) first if it fits comfortably
    first_tokens = estimate_token_count(raw_chunks[0])
    if first_tokens <= effective_budget:
        selected_indices.append(0)
        used += first_tokens

    # Rank remaining chunks by relevance score descending, then index ascending
    remaining_ranked = sorted(
        [item for item in scored if item[0] not in selected_indices],
        key=lambda item: (-item[1], item[0]),
    )
    for idx, _score, chunk_text in remaining_ranked:
        c_tokens = estimate_token_count(chunk_text)
        if used + c_tokens <= effective_budget:
            selected_indices.append(idx)
            used += c_tokens

    # If nothing else fit alongside chunk 0 (unlikely), ensure at least top-scoring chunk is present
    if not selected_indices:
        best_idx = remaining_ranked[0][0] if remaining_ranked else 0
        clipped = raw_chunks[best_idx][: effective_budget * 4]
        pct = max(1, min(99, round((len(clipped) / max(1, total_chars)) * 100)))
        out = (
            f"{clipped}\n\n"
            f'[Note: Showing ~{pct}% of "{filename}" (most relevant excerpt). Do not guess facts from omitted sections.]'
        )
        return out, len(clipped), total_chars, True

    selected_indices.sort()
    parts: List[str] = []
    included_chars = 0
    prev_idx: Optional[int] = None
    for idx in selected_indices:
        if prev_idx is not None and idx > prev_idx + 1:
            parts.append("[... omitted section ...]")
        chunk_body = raw_chunks[idx]
        parts.append(chunk_body)
        included_chars += len(chunk_body)
        prev_idx = idx

    if selected_indices[-1] < len(raw_chunks) - 1:
        parts.append("[... omitted trailing section ...]")

    pct = max(1, min(99, round((included_chars / max(1, total_chars)) * 100)))
    parts.append(
        f'[Note: Showing ~{pct}% of "{filename}" (opening + sections most relevant to your question). Do not guess facts from omitted sections.]'
    )
    return "\n\n".join(parts), min(total_chars, included_chars), total_chars, True


def _split_explicit_context_blocks(cleaned_explicit: str) -> List[Tuple[str, str, str, bool]]:
    """Splits explicit_context into [(header_line, body, display_name, is_file_block)]."""
    # Strip wrapper banner if already present so we split clean individual blocks
    working = re.sub(
        r"^=== ATTACHED & PINNED CONTEXT FILES \(EXTRACTED FULL TEXT\) ===\s*",
        "",
        cleaned_explicit.strip(),
    ).strip()
    if not working:
        return []

    matches = list(ATTACHED_FILE_HEADER_REGEX.finditer(working))
    if not matches:
        is_surrounding = working.startswith("[Surrounding")
        return [("", working, "Attached Context", not is_surrounding)]

    blocks: List[Tuple[str, str, str, bool]] = []
    if matches[0].start() > 0:
        preamble = working[: matches[0].start()].strip()
        if preamble:
            is_surrounding = preamble.startswith("[Surrounding")
            blocks.append(("", preamble, "Surrounding Editor Context", not is_surrounding))

    for i, m in enumerate(matches):
        header_line = m.group(0).strip()
        raw_name = m.group(1).strip()
        short_name = raw_name.replace("external://", "").rsplit("/", 1)[-1] or raw_name
        body_start = m.end()
        body_end = matches[i + 1].start() if i + 1 < len(matches) else len(working)
        body = working[body_start:body_end].strip()
        if body:
            blocks.append((header_line, body, short_name, True))

    return blocks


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
    system_context: str = ""
    static_prefix_context: str = ""
    volatile_context: str = ""
    context_window: int = DEFAULT_MODEL_CONTEXT_WINDOW
    coverage_percent: float = 100.0
    truncated: bool = False
    file_coverage: List[Dict[str, Any]] = field(default_factory=list)
    structured: Optional[StructuredContextPacket] = None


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
        temporary_context: Optional[str] = None,
        active_doc_path: Optional[str] = None,
        active_range: Optional[tuple[int, int]] = None,
        active_document_excerpt: Optional[str] = None,
        include_recent_chat: bool = True,
        include_project_manifest: bool = True,
        skip_active_doc_excerpt: bool = False,
        web_results: Optional[List[WebSearchResultItem]] = None,
        top_k: Optional[int] = None,
        max_token_budget: Optional[int] = None,
        embed_fn: Optional[EmbedCallback] = None,
        existing_message_contents: Optional[List[str]] = None,
        context_window: Optional[int] = None,
    ) -> AssembledContext:
        runtime_cfg = get_cached_runtime_settings()
        if top_k is None:
            top_k = runtime_cfg.retrieval_default_top_k
        if context_window is None:
            context_window = runtime_cfg.default_model_context_window
        budget = max_token_budget or self.default_token_budget
        used_tokens = 0
        sections: List[str] = []
        system_sections: List[str] = []
        static_prefix_sections: List[str] = []
        volatile_sections: List[str] = []
        sources: List[ContextSourceCitation] = []
        retrieval_mode = "explicit_only"
        resolved_conv_id = conversation_id
        attached_parts: List[str] = []
        attached_filenames: List[str] = []
        file_coverage: List[Dict[str, Any]] = []
        structured_packet = StructuredContextPacket()
        existing_msg_set = {
            m.strip() for m in (existing_message_contents or []) if m and m.strip()
        }

        def _append_attached_names(text: str) -> None:
            for fname in _extract_attached_filenames(text):
                if fname not in attached_filenames:
                    attached_filenames.append(fname)

        # Tier 0 & Project Rules (Zone 1 Static Prefix — deterministic, cacheable across turns)
        workspace_docs: List[WorkspaceDocument] = []
        if session is not None and project_id and project_id.strip():
            clean_pid = project_id.strip()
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
                        system_sections.append(inst_block)
                        static_prefix_sections.append(inst_block)
                        used_tokens += inst_tokens
                        structured_packet.project_rules = proj_obj.system_instructions.strip()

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
                    structured_packet.workspace_inventory = inv_lines
                    if include_project_manifest and hasattr(project_service, "build_project_manifest"):
                        manifest_text = await project_service.build_project_manifest(
                            session, clean_pid, max_tokens=min(1200, max(300, int(budget * 0.14)))
                        )
                    else:
                        manifest_text = "\n".join(inv_lines)
                    if manifest_text:
                        inv_block = (
                            f"=== WORKSPACE DOCUMENT INVENTORY ({len(workspace_docs)} files indexed) ===\n"
                            + manifest_text
                        )
                        inv_tokens = estimate_token_count(inv_block)
                        if used_tokens + inv_tokens <= budget:
                            sections.append(inv_block)
                            system_sections.append(inv_block)
                            static_prefix_sections.append(inv_block)
                            used_tokens += inv_tokens
                            structured_packet.tier0_manifest = manifest_text
            except Exception:
                pass

        # Tier 1C: Persistent SQLite Project Context Pins (Zone 1 Static Prefix — deterministic slicing, NEVER query-ranked!)
        if session is not None and project_id and project_id.strip():
            clean_pin_pid = project_id.strip()
            try:
                pins = await project_service.list_pins(session, clean_pin_pid)
                pin_blocks: List[str] = []
                static_pin_cap = max(400, int(budget * 0.35))
                pin_used_tokens = 0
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

                    remaining_for_pin = min(budget - used_tokens, static_pin_cap - pin_used_tokens)
                    if remaining_for_pin <= 120:
                        break
                    pin_tok_total = estimate_token_count(pin_content)
                    if pin_tok_total <= remaining_for_pin - 20:
                        selected_pin = pin_content
                        inc_chars = len(pin_content)
                        tot_chars = inc_chars
                        pin_truncated = False
                    else:
                        # Deterministic prefix slice for KV/BYOK cache stability (never query-dependent in Zone 1)
                        char_cap = max(240, (remaining_for_pin - 45) * 3)
                        selected_pin = (
                            pin_content[:char_cap].rstrip()
                            + f'\n\n[... truncated deterministic prefix of "{pin_basename}"; query or read_file for later sections ...]'
                        )
                        inc_chars = min(len(pin_content), char_cap)
                        tot_chars = len(pin_content)
                        pin_truncated = True

                    cov_pct = (
                        100.0
                        if not pin_truncated
                        else round(min(99.9, (inc_chars / max(1, tot_chars)) * 100.0), 1)
                    )
                    file_coverage.append(
                        {
                            "name": pin_basename,
                            "included_chars": inc_chars,
                            "total_chars": tot_chars,
                            "coverage_percent": cov_pct,
                            "truncated": pin_truncated,
                        }
                    )
                    p_text = f"=== PINNED FILE: {p.relative_path} ===\n{selected_pin}"
                    p_tokens = estimate_token_count(p_text)

                    pin_blocks.append(p_text)
                    used_tokens += p_tokens
                    pin_used_tokens += p_tokens
                    structured_packet.static_pinned_sources.append(
                        AttachedSourceItem(
                            name=pin_basename,
                            content=selected_pin,
                            truncated=pin_truncated,
                            coverage_percent=cov_pct,
                        )
                    )
                    sources.append(
                        ContextSourceCitation(
                            source_type="pin",
                            label=f"Pinned: {p.relative_path}",
                            relative_path=p.relative_path,
                            token_count=p_tokens,
                            preview=selected_pin[:140],
                        )
                    )
                if pin_blocks:
                    joined_pins = "\n\n".join(pin_blocks)
                    sections.append(joined_pins)
                    static_prefix_sections.append(joined_pins)
                    attached_parts.append(joined_pins)
                    _append_attached_names(joined_pins)
            except Exception:
                pass

        # Tier 1A: Explicit & Temporary Context (surrounding text or manually attached files -> Zone 3 Volatile)
        combined_temp_explicit = "\n\n".join(
            part.strip()
            for part in (explicit_context, temporary_context)
            if part and part.strip()
        )
        if combined_temp_explicit:
            cleaned_explicit = sanitize_indexable_content(combined_temp_explicit).strip()
            blocks = _split_explicit_context_blocks(cleaned_explicit)
            explicit_cap = max(300, min(budget - used_tokens, int(budget * 0.75)))

            file_blocks = [b for b in blocks if b[3]]
            non_file_blocks = [b for b in blocks if not b[3]]

            remaining_explicit = explicit_cap
            kept_non_file: List[str] = []
            for _hdr, body, _name, _is_file in non_file_blocks:
                b_tok = estimate_token_count(body)
                if b_tok > remaining_explicit and remaining_explicit > 100:
                    body = body[: remaining_explicit * 3] + "\n[... truncated]"
                    b_tok = estimate_token_count(body)
                if b_tok <= remaining_explicit:
                    kept_non_file.append(body)
                    remaining_explicit -= b_tok
                    used_tokens += b_tok

            if kept_non_file:
                non_file_joined = "\n\n".join(kept_non_file)
                sections.append(non_file_joined)
                system_sections.append(non_file_joined)
                volatile_sections.append(non_file_joined)
                structured_packet.surrounding_context = non_file_joined

            kept_file_sections: List[str] = []
            total_file_tokens = sum(
                estimate_token_count(f"{hdr}\n{body}" if hdr else body)
                for hdr, body, _name, _is_file in file_blocks
            )

            for hdr, body, short_name, _is_file in file_blocks:
                raw_block = f"{hdr}\n{body}" if hdr else body
                raw_tok = estimate_token_count(raw_block)
                if total_file_tokens <= remaining_explicit or total_file_tokens == 0:
                    alloc_tok = raw_tok
                else:
                    # Proportional allocation based on file size, reserving minimum usable slice
                    alloc_tok = max(
                        200,
                        int(remaining_explicit * (raw_tok / max(1, total_file_tokens))),
                    )

                hdr_tok = estimate_token_count(hdr) + 2 if hdr else 0
                body_budget = max(120, alloc_tok - hdr_tok)
                selected_body, inc_chars, tot_chars, was_truncated = _select_relevant_excerpts(
                    body, query, body_budget, filename=short_name
                )
                cov_pct = (
                    100.0
                    if not was_truncated
                    else round(min(99.9, (inc_chars / max(1, tot_chars)) * 100.0), 1)
                )
                file_coverage.append(
                    {
                        "name": short_name,
                        "included_chars": inc_chars,
                        "total_chars": tot_chars,
                        "coverage_percent": cov_pct,
                        "truncated": was_truncated,
                    }
                )
                final_block = f"{hdr}\n{selected_body}" if hdr else selected_body
                final_tok = estimate_token_count(final_block)
                kept_file_sections.append(final_block)
                used_tokens += final_tok
                if short_name and short_name not in attached_filenames:
                    attached_filenames.append(short_name)
                item = AttachedSourceItem(
                    name=short_name,
                    content=selected_body,
                    truncated=was_truncated,
                    coverage_percent=cov_pct,
                )
                structured_packet.attached_sources.append(item)

            if kept_file_sections:
                joined_files = "\n\n".join(kept_file_sections)
                attached_parts.append(joined_files)
                _append_attached_names(joined_files)
                full_explicit_section = (
                    "=== ATTACHED & PINNED CONTEXT FILES (EXTRACTED FULL TEXT) ===\n"
                    + joined_files
                )
                sections.append(full_explicit_section)

                exp_total_tokens = sum(
                    estimate_token_count(s) for s in kept_file_sections
                )
                sources.append(
                    ContextSourceCitation(
                        source_type="explicit",
                        label="Active Selection / Attached Context",
                        relative_path=active_doc_path,
                        token_count=exp_total_tokens,
                        preview=joined_files[:140],
                    )
                )
            elif kept_non_file:
                sources.append(
                    ContextSourceCitation(
                        source_type="explicit",
                        label="Surrounding Editor Context",
                        relative_path=active_doc_path,
                        token_count=sum(estimate_token_count(s) for s in kept_non_file),
                        preview=kept_non_file[0][:140],
                    )
                )

        # Tier 1B: Active Document Excerpt (skipped when structured document_blocks already present)
        if not skip_active_doc_excerpt and active_document_excerpt and active_document_excerpt.strip():
            cleaned_excerpt = sanitize_indexable_content(active_document_excerpt).strip()
            if cleaned_excerpt and (
                not explicit_context or cleaned_excerpt[:400] not in explicit_context
            ):
                max_exc_tokens = min(int(budget * 0.3), max(200, budget - used_tokens - 100))
                doc_name = (active_doc_path or "Active Document").rsplit("/", 1)[-1]
                selected_exc, inc_chars, tot_chars, exc_truncated = _select_relevant_excerpts(
                    cleaned_excerpt, query, max_exc_tokens, filename=doc_name
                )
                exc_tokens = estimate_token_count(selected_exc)
                if exc_tokens > 0 and used_tokens + exc_tokens <= budget:
                    if exc_truncated:
                        file_coverage.append(
                            {
                                "name": doc_name,
                                "included_chars": inc_chars,
                                "total_chars": tot_chars,
                                "coverage_percent": round(
                                    min(99.9, (inc_chars / max(1, tot_chars)) * 100.0), 1
                                ),
                                "truncated": True,
                            }
                        )
                    doc_header = (
                        f"=== ACTIVE EDITOR DOCUMENT ({active_doc_path or 'Untitled'}) ===\n"
                        f"{selected_exc}"
                    )
                    sections.append(doc_header)
                    system_sections.append(doc_header)
                    volatile_sections.append(doc_header)
                    used_tokens += exc_tokens
                    sources.append(
                        ContextSourceCitation(
                            source_type="explicit",
                            label=f"Active Document: {active_doc_path or 'Current Tab'}",
                            relative_path=active_doc_path,
                            token_count=exc_tokens,
                            preview=selected_exc[:140],
                        )
                    )

        # Tier 2 & 3: Project-wide RAG Retrieval (Memories + Document Chunks + Past Chats)
        if session is not None and project_id and project_id.strip() and query.strip():
            clean_pid = project_id.strip()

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
            # ONLY when no files are explicitly attached OR the query mentions another workspace filename
            candidate_chunks: List[RetrievedChunk] = list(search_res.chunks)
            represented_paths = {c.relative_path for c in candidate_chunks}
            query_lower = query.lower()
            query_mentions_other_doc = any(
                (d.filename.lower() in query_lower)
                or (d.relative_path.lower() in query_lower)
                for d in workspace_docs
                if d.relative_path != active_doc_path
            )
            allow_cross_file_supplement = (not attached_parts) or query_mentions_other_doc
            if (
                allow_cross_file_supplement
                and workspace_docs
                and len(candidate_chunks) < max(top_k, len(workspace_docs) + 2)
            ):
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

            # Pack Tier 2: Project Memories (Always-On in Static Prefix; Retrievable in Volatile Tail)
            # Enforce bounded sub-budgets so bloated canon never crowds out manuscript context.
            always_on_cap = max(400, int(budget * 0.15))
            retrievable_cap = max(300, int(budget * 0.12))
            always_on_used = 0
            retrievable_used = 0
            always_on_lines: List[str] = []
            memory_lines: List[str] = []
            for mem in search_res.memories:
                mem_block = f"- [{mem.category.upper()}: {mem.subject}] ({mem.authority}): {mem.content}"
                mem_tokens = estimate_token_count(mem_block)
                if used_tokens + mem_tokens > budget:
                    break
                is_always_on = getattr(mem, "priority", "retrievable") == "always_on"
                if is_always_on:
                    if always_on_used + mem_tokens > always_on_cap:
                        continue
                    always_on_used += mem_tokens
                    always_on_lines.append(mem_block)
                    structured_packet.always_on_canon.append(
                        CanonRuleItem(
                            category=mem.category,
                            subject=mem.subject,
                            authority=mem.authority,
                            content=mem.content,
                        )
                    )
                else:
                    if retrievable_used + mem_tokens > retrievable_cap:
                        continue
                    retrievable_used += mem_tokens
                    memory_lines.append(mem_block)
                    structured_packet.canon_rules.append(
                        CanonRuleItem(
                            category=mem.category,
                            subject=mem.subject,
                            authority=mem.authority,
                            content=mem.content,
                        )
                    )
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

            if always_on_lines:
                always_section = "=== CORE PROJECT CANON (ALWAYS ON) ===\n" + "\n".join(always_on_lines)
                sections.append(always_section)
                system_sections.append(always_section)
                static_prefix_sections.append(always_section)

            if memory_lines:
                mem_section = "=== PROJECT CANON & MEMORIES ===\n" + "\n".join(memory_lines)
                sections.append(mem_section)
                system_sections.append(mem_section)
                volatile_sections.append(mem_section)

            # Pack Tier 3A: Hybrid Retrieved Document Chunks
            chunk_blocks: List[str] = []
            for chunk in candidate_chunks:
                clean_chunk_text = sanitize_indexable_content(chunk.content).strip()
                if not clean_chunk_text:
                    continue
                # Skip if exact content is already inside explicit_context or attached_parts
                if (
                    (explicit_context and clean_chunk_text in explicit_context)
                    or any(clean_chunk_text in ap for ap in attached_parts)
                ):
                    continue

                block = f"--- {chunk.context_citation} ---\n{clean_chunk_text}"
                chunk_tokens = estimate_token_count(block)
                if used_tokens + chunk_tokens > budget:
                    remaining_tokens = budget - used_tokens
                    header_text = f"--- {chunk.context_citation} ---\n"
                    suffix_text = "\n[... truncated]"
                    overhead_tokens = estimate_token_count(header_text + suffix_text)
                    avail_body_tokens = remaining_tokens - overhead_tokens
                    if remaining_tokens > 80 and avail_body_tokens > 20:
                        rem_chars = max(40, int(avail_body_tokens * 2.6))
                        truncated_body = clean_chunk_text[:rem_chars].rstrip() + suffix_text
                        truncated_block = header_text + truncated_body
                        t_tokens = estimate_token_count(truncated_block)
                        if t_tokens > remaining_tokens:
                            excess_chars = int((t_tokens - remaining_tokens) * 3.0) + 16
                            rem_chars = max(24, rem_chars - excess_chars)
                            truncated_body = clean_chunk_text[:rem_chars].rstrip() + suffix_text
                            truncated_block = header_text + truncated_body
                            t_tokens = estimate_token_count(truncated_block)
                        if t_tokens <= remaining_tokens:
                            chunk_blocks.append(truncated_block)
                            used_tokens += t_tokens
                            structured_packet.retrieved_passages.append(
                                RetrievedPassageItem(
                                    citation=chunk.context_citation,
                                    relative_path=chunk.relative_path,
                                    heading_breadcrumb=chunk.heading_breadcrumb,
                                    content=truncated_body,
                                    score=chunk.bm25_score,
                                )
                            )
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
                structured_packet.retrieved_passages.append(
                    RetrievedPassageItem(
                        citation=chunk.context_citation,
                        relative_path=chunk.relative_path,
                        heading_breadcrumb=chunk.heading_breadcrumb,
                        content=clean_chunk_text,
                        score=chunk.bm25_score,
                    )
                )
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
                chunks_section = (
                    "=== RETRIEVED WORKSPACE PASSAGES ===\n"
                    + "\n\n".join(chunk_blocks)
                )
                sections.append(chunks_section)
                system_sections.append(chunks_section)
                volatile_sections.append(chunks_section)

            # Pack Tier 3B: Relevant Past Conversation Messages (from messages_fts)
            past_msg_lines: List[str] = []
            now_ms = int(time.time() * 1000)
            for pm in getattr(search_res, "messages", []) or []:
                if pm.role == "assistant" and is_stale_file_refusal(pm.content):
                    continue
                age_label = ""
                if getattr(pm, "created_at", 0):
                    age_days = max(0, int((now_ms - int(pm.created_at)) // 86_400_000))
                    age_label = ", today" if age_days == 0 else f", {age_days}d ago"
                pm_line = f"- [{pm.role.capitalize()} in prior thread{age_label}]: {pm.content.strip()[:800]}"
                pm_tokens = estimate_token_count(pm_line)
                if used_tokens + pm_tokens > budget:
                    break
                past_msg_lines.append(pm_line)
                used_tokens += pm_tokens
                structured_packet.past_discussions.append(pm_line)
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
                past_section = (
                    "=== RELEVANT PAST DISCUSSIONS (HISTORICAL BRAINSTORMS — LOWER AUTHORITY THAN CURRENT MANUSCRIPT & CANON) ===\n"
                    + "\n".join(past_msg_lines)
                )
                sections.append(past_section)
                system_sections.append(past_section)
                volatile_sections.append(past_section)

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
                structured_packet.web_evidence.append(
                    WebEvidenceItem(
                        title=item.title,
                        url=item.url,
                        snippet=item.snippet,
                    )
                )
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
                web_section = "=== ONLINE WEB RESEARCH EVIDENCE ===\n" + "\n".join(web_blocks)
                sections.append(web_section)
                system_sections.append(web_section)
                volatile_sections.append(web_section)

        # Tier 5: Episodic Conversation Memory (Active Project Thread)
        if (
            include_recent_chat
            and session is not None
            and project_id
            and project_id.strip()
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
                    structured_packet.rolling_summary = conv.rolling_summary.strip()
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
                    # Avoid duplicating the exact query or turns already in active req.messages
                    if m.role == "user" and m.content.strip() == query.strip():
                        continue
                    if m.content.strip() in existing_msg_set:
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
                        system_sections.append(chat_block)
                        volatile_sections.append(chat_block)
                        used_tokens += c_tokens
                        structured_packet.recent_history = list(chat_lines)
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
        # Keep system_context strictly prefix-stable: Static Prefix (Zone 1) -> Attachment Manifest -> Volatile Tail (Zone 3)
        ordered_system_parts: List[str] = [s for s in static_prefix_sections if s and s.strip()]
        if attached_files_block:
            manifest_names = ", ".join(attached_filenames) if attached_filenames else "attached documents"
            ordered_system_parts.append(
                f"=== ATTACHED & PINNED CONTEXT FILES (PROVIDED IN USER MESSAGE) ===\n"
                f"Included files: {manifest_names}"
            )
        ordered_system_parts.extend(s for s in volatile_sections if s and s.strip())
        system_context = "\n\n".join(ordered_system_parts)
        static_prefix_context = "\n\n".join(s for s in static_prefix_sections if s and s.strip())
        volatile_context = "\n\n".join(s for s in volatile_sections if s and s.strip())

        if file_coverage:
            total_file_chars = sum(fc["total_chars"] for fc in file_coverage)
            total_included_chars = sum(fc["included_chars"] for fc in file_coverage)
            any_truncated = any(fc["truncated"] for fc in file_coverage)
            if not any_truncated or total_file_chars == 0:
                coverage_percent = 100.0
            else:
                coverage_percent = round(
                    min(99.9, (total_included_chars / total_file_chars) * 100.0), 1
                )
        else:
            any_truncated = False
            coverage_percent = 100.0

        return AssembledContext(
            formatted_context=formatted,
            sources=sources,
            total_tokens=used_tokens,
            retrieval_mode=retrieval_mode,
            conversation_id=resolved_conv_id,
            attached_files_block=attached_files_block,
            attached_filenames=attached_filenames,
            system_context=system_context,
            static_prefix_context=static_prefix_context,
            volatile_context=volatile_context,
            context_window=context_window,
            coverage_percent=coverage_percent,
            truncated=any_truncated,
            file_coverage=file_coverage,
            structured=structured_packet,
        )


context_assembler = ContextAssembler()
