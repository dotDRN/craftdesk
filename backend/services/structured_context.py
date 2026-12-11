from dataclasses import dataclass, field
from typing import Any, Dict, List, Literal, Optional

ActionKind = Literal[
    "edit_existing",
    "insert_new",
    "replace_all",
    "format_only",
    "file_manage",
    "compound",
    "read_only_qa",
]

TargetScope = Literal[
    "selection",
    "block",
    "section",
    "cursor",
    "end",
    "document",
    "workspace",
    "none",
]

IntentSource = Literal["deterministic", "semantic", "llm_stage2"]


@dataclass
class AttachedSourceItem:
    name: str
    content: str
    truncated: bool = False
    coverage_percent: float = 100.0


@dataclass
class RetrievedPassageItem:
    citation: str
    relative_path: Optional[str] = None
    heading_breadcrumb: Optional[str] = None
    content: str = ""
    score: float = 0.0


@dataclass
class CanonRuleItem:
    category: str
    subject: str
    authority: str
    content: str


@dataclass
class WebEvidenceItem:
    title: str
    url: str
    snippet: str


@dataclass
class StructuredContextPacket:
    # Zone 1: Static Prefix (byte-for-byte cacheable across turns)
    project_rules: Optional[str] = None
    always_on_canon: List[CanonRuleItem] = field(default_factory=list)
    tier0_manifest: Optional[str] = None
    static_pinned_sources: List[AttachedSourceItem] = field(default_factory=list)
    # Zone 2: Semi-Stable Middle
    rolling_summary: Optional[str] = None
    # Zone 3: Volatile Tail (query- and turn-specific)
    attached_sources: List[AttachedSourceItem] = field(default_factory=list)
    temporary_sources: List[AttachedSourceItem] = field(default_factory=list)
    retrieved_passages: List[RetrievedPassageItem] = field(default_factory=list)
    canon_rules: List[CanonRuleItem] = field(default_factory=list)
    past_discussions: List[str] = field(default_factory=list)
    recent_history: List[str] = field(default_factory=list)
    ai_chat_reference: List[str] = field(default_factory=list)
    web_evidence: List[WebEvidenceItem] = field(default_factory=list)
    workspace_inventory: List[str] = field(default_factory=list)
    surrounding_context: Optional[str] = None

    @property
    def has_attachments(self) -> bool:
        return (
            len(self.attached_sources) > 0
            or len(self.temporary_sources) > 0
            or len(self.static_pinned_sources) > 0
        )


@dataclass
class DocumentStyleProfile:
    word_count: int = 0
    paragraph_count: int = 0
    has_headings: bool = False
    heading_levels: List[int] = field(default_factory=list)
    has_lists: bool = False
    has_tables: bool = False
    has_checklists: bool = False
    bookmark_ids: List[str] = field(default_factory=list)
    dominant_font_family: Optional[str] = None
    dominant_font_size: Optional[str] = None

    @classmethod
    def from_dict(cls, raw: Optional[Dict[str, Any]]) -> "DocumentStyleProfile":
        if not isinstance(raw, dict):
            return cls()
        raw_levels = raw.get("heading_levels")
        levels: List[int] = []
        if isinstance(raw_levels, list):
            for lvl in raw_levels:
                try:
                    levels.append(int(lvl))
                except (TypeError, ValueError):
                    pass
        raw_bookmarks = raw.get("bookmark_ids")
        bookmark_ids = (
            [str(b) for b in raw_bookmarks if isinstance(b, str) and b.strip()]
            if isinstance(raw_bookmarks, list)
            else []
        )
        return cls(
            word_count=int(raw.get("word_count") or 0),
            paragraph_count=int(raw.get("paragraph_count") or 0),
            has_headings=bool(raw.get("has_headings", False)),
            heading_levels=levels,
            has_lists=bool(raw.get("has_lists", False)),
            has_tables=bool(raw.get("has_tables", False)),
            has_checklists=bool(raw.get("has_checklists", False)),
            bookmark_ids=bookmark_ids,
            dominant_font_family=(
                str(raw["dominant_font_family"])
                if raw.get("dominant_font_family")
                else None
            ),
            dominant_font_size=(
                str(raw["dominant_font_size"])
                if raw.get("dominant_font_size")
                else None
            ),
        )


@dataclass
class IntentPacket:
    action_kind: ActionKind
    target_scope: TargetScope
    requires_write_tool: bool
    preferred_tools: List[str] = field(default_factory=list)
    tool_categories: List[str] = field(default_factory=list)
    formatting_plan: str = ""
    confidence: float = 0.85
    source: IntentSource = "deterministic"
    reasoning_hint: str = ""


STRUCTURED_AGENT_ROLE_PROMPT = (
    "You are an autonomous Google Docs-style AI Document Editor & Workspace File Manager.\n"
    "CORE RULES:\n"
    "1. Every document or file change MUST happen by calling tools (`clear_document`, `replace_selection`, "
    "`replace_block`, `replace_block_range`, `insert_blocks`, `delete_blocks`, `find_and_replace`, `format_blocks`, "
    "`format_inline`, `reorder_blocks`, `insert_table`, `update_table`, `manage_bookmark`, `insert_link`, "
    "`insert_special_block`, `toggle_checklist_item`, `replace_document`, and workspace tools `create_file`, `create_folder`, "
    "`rename_file`, `move_file`, `duplicate_file`, `open_file`, `delete_file`, `delete_folder`). Never reply with prose alone when an action is requested.\n"
    "2. Only answer in plain chat text without calling write/manage tools when the intent is `read_only_qa`.\n"
    "3. Output Hygiene: Content passed into write tools MUST be clean, publication-ready document prose & Markdown "
    "(`#`, `##`, `###`, `-`, `1.`, `- [ ]`, `> [!NOTE]`, `| col |`, `**bold**`, `*italic*`). NEVER include chat preambles ('Here is a summary:', "
    "'Based on the attached file:', 'Certainly!') or sign-offs ('Let me know if you want changes!').\n"
    "4. Clean Titles: NEVER leak raw filenames or words like 'Summary of Report.docx' or 'Summary of attached file' "
    "into headings. Always write a meaningful, topic-focused heading (e.g. '# Executive Summary').\n"
    "5. Spatial Precision & Formatting: Blocks tagged `[SELECTED]` or `[CURSOR]` show exact user focus. "
    "Use `format_blocks` (`block_type` h1-h6/check/callout, `alignment`, `font_family`, `font_size`, `indent`, `line_height`, `clear_formatting`) and "
    "`format_inline` (`bold`, `italic`, `underline`, `strikethrough`, `subscript`, `superscript`, `highlight`, `text_color`, `highlight_color`) "
    "WITHOUT simplifying prose; use `insert_table`/`update_table` for tables, `manage_bookmark`/`insert_link` for anchors & links, "
    "`insert_special_block` for page breaks/dividers/TOC/callouts/footnotes, and `toggle_checklist_item` for checklists.\n"
    "6. After calling tools, output only a concise 1-sentence confirmation describing what you changed."
)


def format_agent_user_turn(
    user_text: str,
    structured_ctx: Optional[StructuredContextPacket],
    intent: Optional[IntentPacket],
    attached_files_block: str = "",
    attached_filenames: Optional[List[str]] = None,
) -> str:
    """Formats attached/temporary source material cleanly in the final user turn based on agent intent."""
    # Combine volatile attached + temporary sources in user turn; static permanent pins stay in cached prefix
    sources: List[AttachedSourceItem] = []
    if structured_ctx:
        sources.extend(structured_ctx.attached_sources)
        sources.extend(structured_ctx.temporary_sources)
    block_fallback = (attached_files_block or "").strip()

    if not sources and not block_fallback:
        return user_text

    doc_xml_parts: List[str] = []
    if sources:
        for idx, src in enumerate(sources, start=1):
            cov_attr = f' coverage="{src.coverage_percent}%"' if src.truncated else ""
            doc_xml_parts.append(
                f'<source index="{idx}" origin_filename="{src.name}"{cov_attr}>\n'
                f"{src.content.strip()}\n"
                f"</source>"
            )
    else:
        names = [n.strip() for n in (attached_filenames or []) if n and n.strip()]
        names_attr = f' origin_filenames="{", ".join(names)}"' if names else ""
        doc_xml_parts.append(
            f"<source index=\"1\"{names_attr}>\n{block_fallback}\n</source>"
        )

    joined_sources = "\n\n".join(doc_xml_parts)
    is_read_only = intent is not None and intent.action_kind == "read_only_qa"

    if is_read_only:
        directive = (
            "[Instruction: Answer accurately using ONLY facts present in <source_documents>. "
            "If something is absent or truncated, state that clearly instead of guessing.]"
        )
    else:
        directive = (
            "[Editorial Source Directive: Ground all written facts, numbers, and claims in <source_documents> above. "
            "Write clean, well-formatted Google Docs content directly into the document via editor tools. "
            "Use meaningful, topic-focused headings — NEVER use 'Summary of <filename>' or copy raw filenames into headings, "
            "and NEVER include conversational chat phrases like 'Here is a summary:'.]"
        )

    return f"<source_documents>\n{joined_sources}\n</source_documents>\n\n{directive}\n\n{user_text}"


class StructuredPromptBuilder:
    """Compiles structured RAG context, spatial state, and intent analysis into a prefix-stable 3-zone system prompt."""

    @classmethod
    def build_static_prefix(
        cls,
        *,
        structured_ctx: Optional[StructuredContextPacket],
    ) -> str:
        """Zone 1 (Static Prefix): Byte-for-byte identical across turns for KV-cache & BYOK prompt caching."""
        prefix_sections: List[str] = [STRUCTURED_AGENT_ROLE_PROMPT]
        if structured_ctx is None:
            return "\n\n".join(prefix_sections)

        if structured_ctx.project_rules:
            prefix_sections.append(
                f"[Project Writing Rules]\n{structured_ctx.project_rules}"
            )
        if structured_ctx.always_on_canon:
            canon_lines = [
                f"- [{c.category.upper()}: {c.subject}] ({c.authority}): {c.content}"
                for c in structured_ctx.always_on_canon
            ]
            prefix_sections.append("[Core Project Canon (Always On)]\n" + "\n".join(canon_lines))
        if structured_ctx.tier0_manifest:
            prefix_sections.append(
                f"[Project File Manifest (Tier 0)]\n{structured_ctx.tier0_manifest}"
            )
        if structured_ctx.static_pinned_sources:
            pin_blocks = [
                f"=== PINNED FILE: {src.name} ===\n{src.content.strip()}"
                for src in structured_ctx.static_pinned_sources
                if src.content and src.content.strip()
            ]
            if pin_blocks:
                prefix_sections.append(
                    "[Permanent Pinned Files]\n" + "\n\n".join(pin_blocks)
                )
        return "\n\n".join(prefix_sections)

    @classmethod
    def build_system_prompt(
        cls,
        *,
        intent: IntentPacket,
        structured_ctx: Optional[StructuredContextPacket],
        active_doc_path: Optional[str],
        editor_scope: Any = None,
        selected_text: str = "",
        workspace_tree: Optional[List[Dict[str, Any]]] = None,
        fallback_context_text: str = "",
    ) -> str:
        # ZONE 1: Static Prefix (Role -> Rules -> Always-On Canon -> Tier 0 Manifest -> Static Pinned Files)
        sections: List[str] = [cls.build_static_prefix(structured_ctx=structured_ctx)]

        # ZONE 2: Semi-Stable Middle (Document Outline / Rolling Summary)
        doc_blocks = getattr(editor_scope, "document_blocks", None) if editor_scope else None
        doc_outline = getattr(editor_scope, "document_outline", None) if editor_scope else None
        doc_excerpt = getattr(editor_scope, "active_document_excerpt", None) if editor_scope else None
        cursor_block_id = getattr(editor_scope, "cursor_block_id", None) if editor_scope else None
        selected_block_ids = set(getattr(editor_scope, "selected_block_ids", None) or [])

        if intent.action_kind != "file_manage" and doc_outline:
            outline_lines = [
                f"- [{o.get('block_id')}] ({o.get('type')}) {o.get('preview', '')}"
                for o in doc_outline[:80]
            ]
            sections.append("DOCUMENT OUTLINE:\n" + "\n".join(outline_lines))

        if structured_ctx and structured_ctx.rolling_summary:
            sections.append(
                f"[Earlier Thread Summary]\n{structured_ctx.rolling_summary}"
            )

        # ZONE 3: Volatile Tail (Intent -> Active Doc State & Focus Blocks -> Workspace Tree -> Retrieved RAG/Chat)
        intent_lines = [
            f"- ACTION KIND: {intent.action_kind}",
            f"- TARGET SCOPE: {intent.target_scope}",
            f"- PRIORITIZED TOOLS: {', '.join(intent.preferred_tools) if intent.preferred_tools else 'auto'}",
        ]
        if intent.formatting_plan:
            intent_lines.append(f"- FORMATTING & STYLE PLAN: {intent.formatting_plan}")
        if intent.reasoning_hint:
            intent_lines.append(f"- EXECUTION GUIDANCE: {intent.reasoning_hint}")
        sections.append("TASK INTENT BRIEF:\n" + "\n".join(intent_lines))

        is_empty_doc = getattr(editor_scope, "is_empty_document", None) if editor_scope else None
        if is_empty_doc is None and doc_blocks is not None:
            is_empty_doc = len(doc_blocks) == 0 or (
                len(doc_blocks) == 1 and not str(doc_blocks[0].get("markdown", "")).strip()
            )
        style_profile = DocumentStyleProfile.from_dict(
            getattr(editor_scope, "document_style", None) if editor_scope else None
        )

        state_lines = [
            f"- ACTIVE FILE PATH: {active_doc_path or '(No file currently open)'}",
            f"- DOCUMENT EMPTY: {'yes' if is_empty_doc else 'no'}",
        ]
        if cursor_block_id:
            state_lines.append(f"- CURSOR BLOCK: {cursor_block_id}")
        if selected_block_ids:
            state_lines.append(f"- SELECTED BLOCKS: {', '.join(sorted(selected_block_ids))}")
        style_parts = [
            f"words={style_profile.word_count}",
            f"paragraphs={style_profile.paragraph_count}",
            f"has_headings={style_profile.has_headings}",
            f"has_lists={style_profile.has_lists}",
        ]
        if style_profile.heading_levels:
            style_parts.append(
                "heading_levels=" + ",".join(f"h{level}" for level in style_profile.heading_levels)
            )
        if style_profile.dominant_font_family:
            style_parts.append(f"font={style_profile.dominant_font_family}")
        if style_profile.dominant_font_size:
            style_parts.append(f"size={style_profile.dominant_font_size}")
        state_lines.append(f"- DOCUMENT STYLE: {', '.join(style_parts)}")
        sections.append("ACTIVE DOCUMENT STATE:\n" + "\n".join(state_lines))

        if intent.action_kind != "file_manage":
            if doc_blocks:
                block_lines: List[str] = []
                for b in doc_blocks:
                    bid = str(b.get("id") or "")
                    btype = str(b.get("type") or "paragraph")
                    tags: List[str] = []
                    if cursor_block_id and bid == cursor_block_id:
                        tags.append("[CURSOR]")
                    if bid in selected_block_ids:
                        tags.append("[SELECTED]")
                    tag_str = (" " + " ".join(tags)) if tags else ""
                    block_lines.append(f"[{bid}] ({btype}){tag_str} {b.get('markdown', '')}")
                sections.append("ACTIVE DOCUMENT BLOCKS:\n" + "\n".join(block_lines))
            elif doc_excerpt:
                sections.append(f"ACTIVE DOCUMENT EXCERPT:\n{doc_excerpt[:10000]}")

            if selected_text:
                sections.append(f"CURRENTLY SELECTED TEXT (exact substring):\n{selected_text}")

        if workspace_tree:
            limit = 150 if intent.action_kind in ("file_manage", "compound") else 50
            tree_lines = [
                f"[{item.get('type', 'file')}] {item.get('path', '')}"
                for item in workspace_tree[:limit]
                if item.get("path")
            ]
            if tree_lines:
                sections.append("WORKSPACE FILES & FOLDERS:\n" + "\n".join(tree_lines))

        knowledge_parts: List[str] = []
        if structured_ctx is not None:
            if structured_ctx.canon_rules:
                canon_lines = [
                    f"- [{c.category.upper()}: {c.subject}] ({c.authority}): {c.content}"
                    for c in structured_ctx.canon_rules
                ]
                knowledge_parts.append("[Project Canon & Constraints]\n" + "\n".join(canon_lines))
            if structured_ctx.retrieved_passages:
                passage_lines = [
                    f"--- {p.citation} ---\n{p.content}"
                    for p in structured_ctx.retrieved_passages
                ]
                knowledge_parts.append(
                    "[Retrieved Workspace Passages]\n" + "\n\n".join(passage_lines)
                )
            if structured_ctx.web_evidence:
                web_lines = [
                    f"- [{w.title}] ({w.url}): {w.snippet}"
                    for w in structured_ctx.web_evidence
                ]
                knowledge_parts.append("[Web Research Evidence]\n" + "\n".join(web_lines))
            if structured_ctx.past_discussions:
                knowledge_parts.append(
                    "[Relevant Past Discussions]\n" + "\n".join(structured_ctx.past_discussions)
                )
            if structured_ctx.recent_history:
                knowledge_parts.append(
                    "[Recent Conversation Memory]\n" + "\n".join(structured_ctx.recent_history)
                )
            if structured_ctx.ai_chat_reference:
                knowledge_parts.append(
                    "[AI Chat Reference Context (Read-Only)]\n" + "\n".join(structured_ctx.ai_chat_reference)
                )
            if structured_ctx.surrounding_context:
                knowledge_parts.append(
                    f"[Surrounding Context]\n{structured_ctx.surrounding_context}"
                )
        elif fallback_context_text and fallback_context_text.strip():
            knowledge_parts.append(fallback_context_text[:12000])

        if knowledge_parts:
            combined_knowledge = "\n\n".join(knowledge_parts)
            sections.append(f"STRUCTURED KNOWLEDGE CONTEXT:\n{combined_knowledge[:16000]}")

        return "\n\n".join(sections)
