import inspect
import json
import math
import re
from typing import Any, Callable, Dict, List, Optional, Tuple

from ai.providers.options import AIRequestOptions
from services.structured_context import (
    ActionKind,
    DocumentStyleProfile,
    IntentPacket,
    TargetScope,
)

THINK_TAG_REGEX = re.compile(r"<think>.*?</think>", re.IGNORECASE | re.DOTALL)

# Advisory / read-only question starters
READ_ONLY_STARTERS_REGEX = re.compile(
    r"^\s*(?:"
    r"should\s+i|"
    r"would\s+it\s+be\s+better|"
    r"do\s+you\s+think\s+(?:i\s+should|we\s+should|it)|"
    r"what\s+(?:is|are|was|were|does|do|did|happens|makes)|"
    r"why\s+(?:is|are|was|were|does|do|did)|"
    r"how\s+(?:many|much|does|do|did|is|are|can\s+i)|"
    r"is\s+(?:this|the|it|there)|"
    r"are\s+(?:these|those|the|there)|"
    r"which\s+(?:paragraph|block|section|one|file)|"
    r"who\s+(?:is|are|was|were)|"
    r"when\s+(?:did|does|was|will)|"
    r"where\s+(?:is|are|does|did)|"
    r"can\s+you\s+(?:explain|tell\s+me|analyze|review|check|rate|critique)|"
    r"could\s+you\s+(?:explain|tell\s+me|analyze|review|check|rate|critique)|"
    r"tell\s+me\b|"
    r"explain\b"
    r")\b",
    re.IGNORECASE,
)

# Polite imperative requests ("can you rewrite...", "could you summarize...")
POLITE_ACTION_REGEX = re.compile(
    r"^\s*(?:can|could|would|will)\s+you\s+(?:please\s+)?"
    r"(?:write|summarize|summarise|draft|add|insert|edit|rewrite|rephrase|revise|"
    r"polish|tighten|shorten|expand|condense|fix|correct|format|convert|bold|italicize|"
    r"align|center|replace|delete|remove|reorder|reorganize|create|rename|move|open|"
    r"put|make\s+(?:this|the|it))\b",
    re.IGNORECASE,
)

FILE_MANAGE_REGEX = re.compile(
    r"(?:"
    r"\b(?:create|make|new)\s+(?:a\s+|an\s+|new\s+|empty\s+|blank\s+)?(?:file|folder|directory|chapter|note)\b|"
    r"\b(?:delete|remove|trash)\s+(?:the\s+|this\s+|that\s+|my\s+|current\s+|active\s+|a\s+|an\s+|all\s+)?(?:files?|folders?|director(?:y|ies))\b|"
    r"\b(?:delete|remove|trash)\s+[\"'`]?[\w .()/-]{1,100}\.(?:md|txt|docx|html|rtf)[\"'`]?|"
    r"\b(?:rename|move|duplicate|copy|open|close|pin|unpin|list)\s+(?:the\s+|this\s+|that\s+|my\s+|current\s+|active\s+)?(?:files?|folders?|director(?:y|ies)|document|workspace|[\"'`]?[\w .()/-]{1,100})|"
    r"\bconvert\b.{1,80}\b(?:to|into)\s+(?:\.?(?:md|markdown|docx|rtf|html|txt)|word|markdown|plain\s+text|rich\s+text)\b|"
    r"\brename\b.{1,80}\bto\b|"
    r"\b(?:delete|remove|trash)\s+(?:the\s+)?[\"'`]?[\w .()-]{1,100}[\"'`]?\s+file\b|"
    r"[\"'`]?[\w./-]+\.(?:md|txt|docx|html|rtf)[\"'`]?\b"
    r")",
    re.IGNORECASE,
)

FILE_ACTION_VERB_REGEX = re.compile(
    r"\b(?:create|make|new|delete|remove|trash|erase|rename|move|duplicate|copy|open|close|pin|unpin|list)\b",
    re.IGNORECASE,
)

CLEAR_DOCUMENT_REGEX = re.compile(
    r"(?:"
    r"\b(?:delete|remove|clear|erase|wipe|empty)\s+(?:everything|all(?:\s+(?:the\s+)?(?:text|content|contents|written|writing|words|blocks|paragraphs|lines))?)(?:\s+(?:written|here|in\s+(?:this|the)\s+(?:file|document|doc|page)))?\b|"
    r"\b(?:clear|empty|wipe)\s+(?:the\s+|this\s+)?(?:entire\s+|whole\s+|full\s+)?(?:document|doc|page|file)\b"
    r")",
    re.IGNORECASE,
)

FORMAT_ACTION_REGEX = re.compile(
    r"\b(?:"
    r"format(?:ting|ted|s)?|reformat(?:ting)?|fonts?|font\s+sizes?|typograph\w*|styl(?:e|es|ing)|layout|visual\s+hierarchy|"
    r"bold|italic|italicize|underline|strikethrough|subscript|superscript|highlight(?:ing|ed)?|"
    r"(?:text\s+|font\s+)?color(?:s|ed)?|line\s+spacing|indent(?:ation|ed)?|clear\s+formatting|"
    r"headings?\s*[1-6]?|subheadings?|h[1-6]|"
    r"align(?:ment)?(?:\s*(?:left|center|right|justify))?|center(?:ed)?|justify|"
    r"georgia|garamond|inter|jetbrains\s*mono|monospace|serif|sans|"
    r"bullet(?:ed)?\s+list|numbered\s+list|checklist|callout|convert\s+to\s+(?:heading|list|checklist|callout|quote|paragraph)|"
    r"(?:8|9|10|11|12|14|16|18|20|24|28|32|36)\s*pt|"
    r"look\s+(?:better|cleaner|nicer|professional|polished)"
    r")\b",
    re.IGNORECASE,
)

WRITE_OR_GENERATE_REGEX = re.compile(
    r"\b(?:"
    r"write|summarize|summarise|draft|add|insert|append|continue|rewrite|rephrase|"
    r"expand|condense|shorten|tighten|polish|fix|correct|edit|modify|change|update|replace|delete|remove"
    r")\b",
    re.IGNORECASE,
)

REPLACE_ALL_REGEX = re.compile(
    r"\b(?:"
    r"(?:rewrite|replace|overhaul|restructure|redraft|reformat)\s+(?:the\s+)?(?:whole|entire|full)\s+(?:document|file|doc|draft|essay|text)|"
    r"replace\s+everything|start\s+over|from\s+scratch"
    r")\b",
    re.IGNORECASE,
)

EDIT_EXISTING_REGEX = re.compile(
    r"\b(?:"
    r"change|modify|update|edit|rewrite|rephrase|revise|fix|correct|improve|polish|"
    r"shorten|tighten|condense|punchier|punchy|replace|delete|remove|cut|trim|"
    r"toggle|check\s+off|uncheck|link\b|"
    r"(?:update|edit|modify|add|delete|remove)\s+(?:a\s+|the\s+)?(?:row|column|cell|table|bookmark)|"
    r"make\s+(?:it|this|the\s+\w+|b\d+)\s+(?:more|less|shorter|longer|clearer|formal|casual|concise|punchier|better)"
    r")\b",
    re.IGNORECASE,
)

INSERT_NEW_REGEX = re.compile(
    r"\b(?:"
    r"add|append|insert|include|continue|draft|compose|create\s+(?:a|an|the)?\s*(?:table|checklist|callout|bookmark|toc|table\s+of\s+contents)|"
    r"write\s+(?:a|an|the|some)?\s*(?:summary|conclusion|intro|introduction|section|paragraph|outline|list|bullets|notes|overview|table|checklist|callout)|"
    r"summarize|summarise|at\s+the\s+end|at\s+the\s+start|at\s+cursor|below\s+(?:this|paragraph|b\d+)|"
    r"(?:insert|add)\s+(?:a|an|the)?\s*(?:table|bookmark|hyperlink|link|checklist|checkbox|to-?do|callout|footnote|divider|horizontal\s+rule|page\s+break|table\s+of\s+contents|toc)"
    r")\b",
    re.IGNORECASE,
)

SUMMARY_REGEX = re.compile(r"\b(?:summarize|summarise|summary|overview|takeaways|tldr)\b", re.IGNORECASE)
BLOCK_ID_REGEX = re.compile(r"\bb(\d+)\b", re.IGNORECASE)
CURSOR_HINT_REGEX = re.compile(r"\b(?:here|at\s+(?:the\s+)?cursor|current\s+position)\b", re.IGNORECASE)
END_HINT_REGEX = re.compile(r"\b(?:at\s+the\s+end|to\s+the\s+end|append|below|after\s+everything|finish\s+with)\b", re.IGNORECASE)
START_HINT_REGEX = re.compile(r"\b(?:at\s+the\s+(?:start|top|beginning)|prepend)\b", re.IGNORECASE)

INTENT_JSON_SCHEMA: Dict[str, Any] = {
    "type": "object",
    "properties": {
        "action_kind": {
            "type": "string",
            "enum": [
                "edit_existing",
                "insert_new",
                "replace_all",
                "format_only",
                "file_manage",
                "compound",
                "read_only_qa",
            ],
        },
        "target_scope": {
            "type": "string",
            "enum": ["selection", "block", "section", "cursor", "end", "document", "workspace", "none"],
        },
        "reasoning_hint": {"type": "string"},
    },
    "required": ["action_kind", "target_scope"],
}

SEMANTIC_PROTOTYPES: Dict[ActionKind, List[str]] = {
    "edit_existing": [
        "change the second paragraph to sound more formal",
        "tighten up this opening and fix the wording",
        "rewrite that sentence so it flows better",
        "update the existing conclusion to mention Q4 results",
        "remove the repetitive line from paragraph three",
    ],
    "insert_new": [
        "summarize the attached document cleanly into this file",
        "add a conclusion paragraph at the end",
        "continue writing the next section from here",
        "draft an executive overview based on the uploaded notes",
        "insert a bulleted list of key takeaways below",
    ],
    "format_only": [
        "make the title heading 1 centered in Georgia 18pt",
        "turn these lines into a bulleted list",
        "bold the key terms and set paragraph font to Inter",
        "format the headings consistently across the document",
    ],
    "replace_all": [
        "rewrite the entire document from scratch in a cleaner tone",
        "restructure and replace everything in this file",
    ],
    "file_manage": [
        "create a new file inside Chapters and open it",
        "rename the draft file and move it into Archive",
        "delete the old unused notes file from the workspace",
    ],
    "read_only_qa": [
        "should I delete the second paragraph or keep it",
        "what does the uploaded report say about revenue",
        "is the pacing of this chapter too slow",
        "explain the main argument without changing anything",
    ],
}


def _cosine_similarity(a: List[float], b: List[float]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = 0.0
    na = 0.0
    nb = 0.0
    for x, y in zip(a, b):
        dot += x * y
        na += x * x
        nb += y * y
    denom = math.sqrt(na) * math.sqrt(nb)
    if denom <= 1e-12:
        return 0.0
    return dot / denom


def _tools_for_action(
    action_kind: ActionKind,
    target_scope: TargetScope,
    has_selection: bool,
    is_large_doc: bool,
) -> Tuple[List[str], List[str], bool]:
    """Maps intent action_kind + scope to (preferred_tools, tool_categories, requires_write_tool)."""
    read_tools = (
        ["read_document_blocks", "search_document", "list_bookmarks"]
        if is_large_doc
        else ["list_bookmarks"]
    )

    if action_kind == "read_only_qa":
        return [], ["editor_read", "file_read"], False

    if action_kind == "format_only":
        return (
            ["format_blocks", "format_inline"],
            ["editor_write", "editor_read"],
            True,
        )

    if action_kind == "replace_all":
        return (
            ["replace_document"],
            ["editor_write", "editor_read"],
            True,
        )

    if action_kind == "edit_existing":
        if target_scope == "selection" or has_selection:
            preferred = ["replace_selection", "replace_block", "format_inline", "insert_link"]
        else:
            preferred = [
                "replace_block",
                "replace_block_range",
                "find_and_replace",
                "delete_blocks",
                "reorder_blocks",
                "update_table",
                "manage_bookmark",
                "insert_link",
                "toggle_checklist_item",
            ]
        return preferred + read_tools, ["editor_write", "editor_read"], True

    if action_kind == "insert_new":
        preferred = [
            "insert_blocks",
            "insert_table",
            "insert_special_block",
            "manage_bookmark",
            "insert_link",
            "replace_block",
            "replace_document",
        ]
        return preferred + read_tools, ["editor_write", "editor_read"], True

    if action_kind == "file_manage":
        return (
            [
                "list_workspace_files",
                "read_file",
                "read_file_blocks",
                "create_file",
                "create_folder",
                "rename_file",
                "rename_folder",
                "move_file",
                "move_folder",
                "duplicate_file",
                "duplicate_folder",
                "convert_file_format",
                "pin_file_to_context",
                "open_file",
                "close_file",
                "edit_other_file",
                "delete_file",
                "delete_folder",
            ],
            ["file_read", "file_write", "file_destructive"],
            True,
        )

    # compound
    return (
        [
            "replace_selection",
            "replace_block",
            "replace_block_range",
            "insert_blocks",
            "insert_table",
            "update_table",
            "manage_bookmark",
            "insert_link",
            "insert_special_block",
            "toggle_checklist_item",
            "format_blocks",
            "format_inline",
            "delete_blocks",
            "replace_document",
        ]
        + read_tools,
        ["editor_write", "editor_read", "file_read", "file_write", "file_destructive"],
        True,
    )


def _build_formatting_plan(
    prompt: str,
    action_kind: ActionKind,
    target_scope: TargetScope,
    style: DocumentStyleProfile,
    has_attachments: bool,
) -> str:
    if action_kind == "read_only_qa":
        return "Read-only response in the interaction bar. Do NOT modify any document or file."

    if action_kind == "file_manage":
        return (
            "Use workspace file tools (`create_file`, `create_folder`, `rename_file`, `rename_folder`, `move_file`, `move_folder`, "
            "`duplicate_file`, `duplicate_folder`, `convert_file_format`, `pin_file_to_context`, `open_file`, `close_file`, "
            "`delete_file`, `delete_folder`, `list_workspace_files`, `read_file_blocks`, `edit_other_file`). "
            "When calling `create_file`, keep `content_markdown=''` (empty string) unless explicitly asked to write content into it. "
            "When formatting or editing a non-active file, call `read_file_blocks` first to inspect block IDs, then `edit_other_file`. "
            "If user says 'this file' or 'current file', resolve to ACTIVE FILE PATH; match exact relative paths from WORKSPACE FILES & FOLDERS."
        )

    is_summary = bool(SUMMARY_REGEX.search(prompt or ""))
    font_hint = ""
    if style.dominant_font_family or style.dominant_font_size:
        font_hint = (
            f" Existing document typography uses font={style.dominant_font_family or 'default'}, "
            f"size={style.dominant_font_size or 'default'}."
        )

    if action_kind == "format_only":
        return (
            "Elevate visual typography and hierarchy using `format_blocks` (`block_type`, `alignment`, `font_family`, `font_size`) "
            "and/or `format_inline` (`bold`, `italic`, `underline`) WITHOUT rewriting, simplifying, or removing prose text. "
            "For general formatting improvements: style main title as `h1` (e.g. Georgia, 18pt or 24pt), section titles as `h2`/`h3` (Georgia, 14pt), "
            "body blocks consistently (Inter or Georgia, 11pt or 12pt), and bold key labels/phrases via `format_inline`."
        )

    if target_scope == "selection":
        return (
            "Use `replace_selection` on the selected substring so surrounding words, inline formatting, "
            "and untouched paragraphs remain intact."
        )

    if is_summary or (has_attachments and action_kind in ("insert_new", "replace_all")):
        return (
            "Write a clean, Google Docs-ready summary directly into the document: start with a clear, topic-specific "
            "`#` or `##` heading (NEVER include raw filenames or write 'Summary of <filename>'), followed by a concise "
            "overview paragraph and structured `##` sections or `-` bullet points if multiple key findings exist."
            + font_hint
        )

    if action_kind == "edit_existing":
        return (
            "Edit ONLY the targeted block(s) in place (`replace_block`, `replace_block_range`, `find_and_replace`, "
            "or `delete_blocks`). Preserve document formatting and do not duplicate content by appending."
            + font_hint
        )

    if action_kind == "insert_new":
        return (
            f"Insert cleanly formatted Markdown blocks at `{target_scope}` matching existing heading levels "
            "and list hierarchy." + font_hint
        )

    return (
        "Combine surgical edits and clean Markdown additions smoothly while preserving untouched sections."
        + font_hint
    )


def _prompt_references_workspace_entry(
    prompt: str,
    workspace_tree: Optional[List[Dict[str, Any]]],
) -> bool:
    if not prompt or not workspace_tree:
        return False
    lower_prompt = prompt.lower()
    for item in workspace_tree[:200]:
        rel_path = str(item.get("path") or "").strip()
        if not rel_path:
            continue
        base = rel_path.rsplit("/", 1)[-1]
        dot_idx = base.rfind(".")
        stem = base[:dot_idx] if dot_idx > 0 else base
        candidates = [rel_path.lower(), base.lower()]
        if len(stem) >= 2:
            candidates.append(stem.lower())
        for cand in candidates:
            if not cand or len(cand) < 2:
                continue
            if re.search(rf"(?<![\w]){re.escape(cand)}(?![\w])", lower_prompt):
                return True
    return False


class IntentEvaluator:
    """2-Stage Hybrid + Semantic Intent Evaluator.

    Stage 1a: Fast deterministic spatial & linguistic rules (<1ms).
    Stage 1b: Lightweight Semantic Router reusing nomic-embed-text embeddings (<5ms, zero-dependency).
    Stage 2 : Ambiguity-only constrained-JSON LLM classification (temperature=0, think=False).
    """

    def __init__(self) -> None:
        # Cache keyed by provider/embedder identity -> {action_kind: [vec, ...]}
        self._prototype_cache: Dict[Any, Dict[ActionKind, List[List[float]]]] = {}

    def _get_cache_key(self, embed_fn: Any) -> Any:
        owner = getattr(embed_fn, "__self__", None)
        if owner is not None:
            return ("owner", type(owner).__name__, getattr(owner, "base_url", ""))
        return ("fn", id(embed_fn))

    async def _call_embed(self, embed_fn: Any, texts: List[str]) -> List[List[float]]:
        try:
            sig = inspect.signature(embed_fn)
            if "cpu_only" in sig.parameters:
                return await embed_fn(texts, cpu_only=True)
        except (ValueError, TypeError):
            pass
        return await embed_fn(texts)

    def _evaluate_deterministic(
        self,
        *,
        prompt: str,
        has_selection: bool,
        is_empty_doc: bool,
        has_attachments: bool,
        has_workspace_tree: bool,
        workspace_tree: Optional[List[Dict[str, Any]]],
        style: DocumentStyleProfile,
        is_large_doc: bool,
    ) -> IntentPacket:
        clean = (prompt or "").strip()
        is_question = clean.endswith("?")
        has_polite_action = bool(POLITE_ACTION_REGEX.match(clean))
        has_read_only_starter = bool(READ_ONLY_STARTERS_REGEX.match(clean))
        has_write_verb = bool(WRITE_OR_GENERATE_REGEX.search(clean))
        has_format_verb = bool(FORMAT_ACTION_REGEX.search(clean))
        has_file_op = bool(FILE_MANAGE_REGEX.search(clean))
        has_replace_all = bool(REPLACE_ALL_REGEX.search(clean))
        has_edit_verb = bool(EDIT_EXISTING_REGEX.search(clean))
        has_insert_verb = bool(INSERT_NEW_REGEX.search(clean))

        def _make_packet(
            action_kind: ActionKind,
            target_scope: TargetScope,
            confidence: float,
            hint: str = "",
        ) -> IntentPacket:
            pref, cats, req_write = _tools_for_action(
                action_kind, target_scope, has_selection, is_large_doc
            )
            return IntentPacket(
                action_kind=action_kind,
                target_scope=target_scope,
                requires_write_tool=req_write,
                preferred_tools=pref,
                tool_categories=cats,
                formatting_plan=_build_formatting_plan(
                    clean, action_kind, target_scope, style, has_attachments
                ),
                confidence=confidence,
                source="deterministic",
                reasoning_hint=hint,
            )

        # 1. Explicit Read-Only Q&A Guard (must run BEFORE edit/delete verb matching!)
        # "Should I delete paragraph 2?" -> starts with "Should I", not a polite imperative.
        if (has_read_only_starter or is_question) and not has_polite_action:
            if has_read_only_starter and not re.search(
                r"\b(?:please\s+(?:edit|write|summarize|add|delete|replace|format)|apply\s+these\s+changes)\b",
                clean,
                re.IGNORECASE,
            ):
                return _make_packet(
                    "read_only_qa",
                    "none",
                    0.93,
                    "Advisory or informational question; answer cleanly without mutating files.",
                )

        # 1b. Clear / Delete Everything Written in Active Document (before FILE_MANAGE_REGEX!)
        # Guard against prompts explicitly asking to delete files/folders (e.g. "delete all files")
        if (
            CLEAR_DOCUMENT_REGEX.search(clean)
            and not re.search(
                r"\b(?:delete|remove|trash)\s+(?:the\s+|this\s+|that\s+|all\s+(?:the\s+)?)?(?:files?|folders?|director(?:y|ies))\b",
                clean,
                re.IGNORECASE,
            )
            and not re.search(
                r"\b(?:delete|remove)\s+(?:this\s+|the\s+|that\s+)?file\s*$",
                clean,
                re.IGNORECASE,
            )
        ):
            return IntentPacket(
                action_kind="replace_all",
                target_scope="document",
                requires_write_tool=True,
                preferred_tools=["clear_document", "replace_document"],
                tool_categories=["editor_write"],
                formatting_plan="Call `clear_document()` with `{}` to atomically remove all written content from the active document.",
                confidence=0.95,
                source="deterministic",
                reasoning_hint="User wants all content cleared from the active document; call clear_document() immediately.",
            )

        # 2. Workspace file management vs compound
        mentions_workspace_entry = _prompt_references_workspace_entry(clean, workspace_tree)
        if has_file_op or (mentions_workspace_entry and FILE_ACTION_VERB_REGEX.search(clean)):
            # Distinguish "summarize report.docx into this file" (attachment reference, NOT file_manage!)
            is_attachment_summarize = bool(
                SUMMARY_REGEX.search(clean)
                and not re.search(
                    r"\b(?:create|new|delete|remove|rename|move|duplicate)\b",
                    clean,
                    re.IGNORECASE,
                )
            )
            is_explicit_file_cmd = bool(
                mentions_workspace_entry
                and FILE_ACTION_VERB_REGEX.search(clean)
                and not re.search(
                    r"\b(?:edit|change|rewrite|format|summarize)\s+(?:the\s+)?(?:content|text|paragraphs?|heading)\b",
                    clean,
                    re.IGNORECASE,
                )
            ) or bool(
                re.search(
                    r"(?:"
                    r"\b(?:create|make|new)\s+(?:a\s+|an\s+|new\s+|empty\s+|blank\s+)?(?:file|folder|directory|chapter|note)\b|"
                    r"\b(?:delete|remove|trash|erase)\s+(?:the\s+|this\s+|that\s+|my\s+|current\s+|active\s+|a\s+|an\s+|all\s+)?(?:[\w.-]+\s+)*(?:files?|folders?|director(?:y|ies))\b|"
                    r"\b(?:delete|remove|trash|erase)\s+[\"'`]?[\w .()/-]{1,100}\.(?:md|txt|docx|html|rtf)[\"'`]?|"
                    r"\b(?:rename|move|duplicate|copy|open|close|pin|unpin|list)\s+(?:the\s+|this\s+|that\s+|my\s+|current\s+|active\s+)?(?:files?|folders?|director(?:y|ies)|document|workspace|[\"'`]?[\w .()/-]{1,100})|"
                    r"\bconvert\b.{1,80}\b(?:to|into)\s+(?:\.?(?:md|markdown|docx|rtf|html|txt)|word|markdown|plain\s+text|rich\s+text)\b|"
                    r"\brename\b.{1,80}\bto\b|"
                    r"\b(?:delete|remove|trash)\s+(?:the\s+)?[\"'`]?[\w .()-]{1,100}[\"'`]?\s+file\b"
                    r")",
                    clean,
                    re.IGNORECASE,
                )
            )
            if is_explicit_file_cmd and not is_attachment_summarize and not re.search(
                r"\bbookmarks?\b", clean, re.IGNORECASE
            ):
                wants_compound_doc_edit = bool(
                    re.search(
                        r"\band\s+(?:also\s+)?(?:write|edit|rewrite|summarize|add\s+(?:a\s+)?(?:paragraph|section|content|text)|insert)\b",
                        clean,
                        re.IGNORECASE,
                    )
                )
                if wants_compound_doc_edit:
                    return _make_packet(
                        "compound",
                        "workspace",
                        0.86,
                        "Perform workspace file operation and update document content.",
                    )
                return _make_packet(
                    "file_manage",
                    "workspace",
                    0.93,
                    "Pure workspace file or folder management requested; use workspace file tools ONLY.",
                )

        # 3. Full document replacement
        if has_replace_all:
            return _make_packet(
                "replace_all",
                "document",
                0.92,
                "Full document rewrite/restructure requested.",
            )

        # 4. Format-only (e.g. "Improve the formatting", "Make the title Heading 1 in Georgia 18pt centered")
        non_format_content_verb = bool(
            re.search(
                r"\b(?:write|summarize|summarise|draft|add\s+(?:a|an|the|some|more)|insert|append|continue|rewrite|rephrase|expand|condense|shorten|delete|remove|replace|toggle|check\s+off|uncheck)\b",
                clean,
                re.IGNORECASE,
            )
        )
        if has_format_verb and not non_format_content_verb:
            scope: TargetScope = "selection" if has_selection else "block"
            if re.search(
                r"\b(?:whole|entire|all|this\s+(?:document|file)|the\s+(?:document|file|formatting|layout|fonts|headings))\b",
                clean,
                re.IGNORECASE,
            ):
                scope = "document"
            return _make_packet(
                "format_only",
                scope,
                0.92,
                "Pure styling/typography formatting requested; preserve text and elevate visual structure with format_blocks/format_inline.",
            )

        # 5. Surgical Selection Edit (user has highlighted text + edit/format verb)
        if has_selection and (has_edit_verb or has_format_verb or re.search(r"\b(?:this|selected|selection|it)\b", clean, re.IGNORECASE)):
            if has_format_verb and not has_edit_verb:
                return _make_packet(
                    "format_only",
                    "selection",
                    0.90,
                    "Format the selected text/blocks.",
                )
            return _make_packet(
                "edit_existing",
                "selection",
                0.91,
                "User has active text selection; rewrite surgically with `replace_selection`.",
            )

        # 6. Empty Document Writing / Attached File Summarization
        if is_empty_doc and (has_insert_verb or has_write_verb or has_attachments):
            return _make_packet(
                "insert_new",
                "document",
                0.92,
                "Active document is empty; write cleanly formatted content directly into b0.",
            )

        # 7. Compound vs Edit vs Insert in non-empty document
        # Avoid treating "summarize and write..." as edit_existing; edit_existing requires genuine modification verbs
        genuine_edit_without_summary = has_edit_verb and not (
            SUMMARY_REGEX.search(clean) and not re.search(r"\b(?:change|replace|delete|remove|rewrite|fix)\b", clean, re.IGNORECASE)
        )
        has_both_edit_and_add = genuine_edit_without_summary and has_insert_verb and bool(
            re.search(r"\band\s+(?:also\s+)?(?:add|append|insert|write|summarize|draft)\b", clean, re.IGNORECASE)
            or re.search(r"\band\s+(?:also\s+)?(?:change|fix|rewrite|format|bold|update|delete|remove)\b", clean, re.IGNORECASE)
        )
        if has_both_edit_and_add or (has_format_verb and non_format_content_verb):
            return _make_packet(
                "compound",
                "document",
                0.84,
                "Multiple distinct actions (edit/format + add/write) requested.",
            )

        if has_insert_verb and not genuine_edit_without_summary:
            scope: TargetScope = "end"
            if CURSOR_HINT_REGEX.search(clean):
                scope = "cursor"
            elif START_HINT_REGEX.search(clean):
                scope = "block"
            elif END_HINT_REGEX.search(clean):
                scope = "end"
            elif BLOCK_ID_REGEX.search(clean) or re.search(r"\b(?:after|before)\s+(?:paragraph|section|heading)\b", clean, re.IGNORECASE):
                scope = "block"
            return _make_packet(
                "insert_new",
                scope,
                0.88,
                f"Insert new blocks at `{scope}` without altering unrelated paragraphs.",
            )

        if genuine_edit_without_summary:
            scope = "section" if re.search(r"\b(?:section|chapter|intro|conclusion)\b", clean, re.IGNORECASE) else "block"
            return _make_packet(
                "edit_existing",
                scope,
                0.87,
                "Modify existing block(s) in place instead of appending duplicates.",
            )

        # Low-confidence default for indirect phrasing (e.g. "tighten up the opening", "wrap this up nicely")
        if is_question and not has_polite_action:
            return _make_packet("read_only_qa", "none", 0.55)
        if is_empty_doc or has_attachments:
            return _make_packet("insert_new", "document", 0.62)
        return _make_packet("edit_existing", "block", 0.52)

    async def _evaluate_semantic(
        self,
        *,
        prompt: str,
        embed_fn: Any,
        has_selection: bool,
        style: DocumentStyleProfile,
        has_attachments: bool,
        is_large_doc: bool,
    ) -> Optional[IntentPacket]:
        if not embed_fn or not prompt.strip():
            return None

        cache_key = self._get_cache_key(embed_fn)
        try:
            proto_vecs = self._prototype_cache.get(cache_key)
            if proto_vecs is None:
                flat_texts: List[str] = []
                offsets: List[Tuple[ActionKind, int, int]] = []
                for kind, examples in SEMANTIC_PROTOTYPES.items():
                    start = len(flat_texts)
                    flat_texts.extend(examples)
                    offsets.append((kind, start, len(flat_texts)))

                all_vecs = await self._call_embed(embed_fn, flat_texts)
                if len(all_vecs) != len(flat_texts):
                    return None

                proto_vecs = {
                    kind: all_vecs[s:e] for kind, s, e in offsets
                }
                if len(self._prototype_cache) >= 8:
                    self._prototype_cache.clear()
                self._prototype_cache[cache_key] = proto_vecs

            prompt_vecs = await self._call_embed(embed_fn, [prompt.strip()])
            if not prompt_vecs or not prompt_vecs[0]:
                return None
            qvec = prompt_vecs[0]

            class_scores: List[Tuple[ActionKind, float]] = []
            for kind, vecs in proto_vecs.items():
                sims = sorted((_cosine_similarity(qvec, v) for v in vecs), reverse=True)
                top2 = sims[:2] if len(sims) >= 2 else sims
                score = sum(top2) / max(1, len(top2))
                class_scores.append((kind, score))

            class_scores.sort(key=lambda x: x[1], reverse=True)
            best_kind, best_score = class_scores[0]
            second_score = class_scores[1][1] if len(class_scores) > 1 else 0.0
            margin = best_score - second_score

            if best_score < 0.55 or margin < 0.03:
                return None

            conf = min(0.90, max(0.76, 0.72 + (best_score - 0.55) * 0.4 + margin * 0.5))
            scope: TargetScope = "block"
            if best_kind == "read_only_qa":
                scope = "none"
            elif best_kind == "file_manage":
                scope = "workspace"
            elif best_kind == "replace_all":
                scope = "document"
            elif best_kind == "insert_new":
                scope = "end"
            elif has_selection and best_kind in ("edit_existing", "format_only"):
                scope = "selection"

            pref, cats, req_write = _tools_for_action(
                best_kind, scope, has_selection, is_large_doc
            )
            return IntentPacket(
                action_kind=best_kind,
                target_scope=scope,
                requires_write_tool=req_write,
                preferred_tools=pref,
                tool_categories=cats,
                formatting_plan=_build_formatting_plan(
                    prompt, best_kind, scope, style, has_attachments
                ),
                confidence=round(conf, 3),
                source="semantic",
                reasoning_hint=f"Semantic match ({best_kind}, sim={best_score:.2f}, margin={margin:.2f}).",
            )
        except Exception:
            return None

    async def _evaluate_llm_stage2(
        self,
        *,
        prompt: str,
        provider: Any,
        has_selection: bool,
        is_empty_doc: bool,
        has_attachments: bool,
        total_blocks: int,
        style: DocumentStyleProfile,
        is_large_doc: bool,
    ) -> Optional[IntentPacket]:
        if provider is None or not hasattr(provider, "chat"):
            return None

        sys_msg = (
            "Classify the user's editor command into exact JSON (`action_kind`, `target_scope`, `reasoning_hint`). "
            "Use `read_only_qa` ONLY for questions/advice that must NOT edit files. "
            "Use `edit_existing` to modify existing paragraphs/selections in place, `insert_new` to append/insert new text, "
            "`format_only` for headings/fonts/alignment/lists without rewriting text, `replace_all` to rewrite the entire file, "
            "`file_manage` for creating/renaming/moving/deleting files or folders, `compound` for multiple operations."
        )
        user_msg = (
            f"Prompt: {prompt.strip()}\n"
            f"State: empty_doc={is_empty_doc}, has_selection={has_selection}, "
            f"has_attachments={has_attachments}, total_blocks={total_blocks}"
        )
        opts = AIRequestOptions(
            temperature=0.0,
            max_tokens=120,
            think=False,
            json_schema=INTENT_JSON_SCHEMA,
        )
        raw = ""
        try:
            raw = await provider.chat(
                [{"role": "system", "content": sys_msg}, {"role": "user", "content": user_msg}],
                options=opts,
            )
        except Exception:
            # Fallback without json_schema if provider rejects schema constraint
            try:
                fallback_opts = AIRequestOptions(temperature=0.0, max_tokens=120, think=False)
                raw = await provider.chat(
                    [
                        {"role": "system", "content": sys_msg + " Return ONLY valid JSON."},
                        {"role": "user", "content": user_msg},
                    ],
                    options=fallback_opts,
                )
            except Exception:
                return None

        cleaned = THINK_TAG_REGEX.sub("", raw or "").strip()
        # Extract JSON object if wrapped in markdown fence
        brace_start = cleaned.find("{")
        brace_end = cleaned.rfind("}")
        if brace_start != -1 and brace_end > brace_start:
            cleaned = cleaned[brace_start : brace_end + 1]

        try:
            parsed = json.loads(cleaned)
        except Exception:
            return None
        if not isinstance(parsed, dict):
            return None

        valid_actions = {
            "edit_existing",
            "insert_new",
            "replace_all",
            "format_only",
            "file_manage",
            "compound",
            "read_only_qa",
        }
        valid_scopes = {
            "selection",
            "block",
            "section",
            "cursor",
            "end",
            "document",
            "workspace",
            "none",
        }
        action = parsed.get("action_kind")
        if action not in valid_actions:
            return None
        scope = parsed.get("target_scope")
        if scope not in valid_scopes:
            scope = "none" if action == "read_only_qa" else "block"
        hint = str(parsed.get("reasoning_hint") or "").strip()[:240]

        pref, cats, req_write = _tools_for_action(
            action, scope, has_selection, is_large_doc
        )
        return IntentPacket(
            action_kind=action,
            target_scope=scope,
            requires_write_tool=req_write,
            preferred_tools=pref,
            tool_categories=cats,
            formatting_plan=_build_formatting_plan(
                prompt, action, scope, style, has_attachments
            ),
            confidence=0.82,
            source="llm_stage2",
            reasoning_hint=hint,
        )

    async def evaluate(
        self,
        *,
        prompt: str,
        editor_scope: Any = None,
        has_attachments: bool = False,
        has_workspace_tree: bool = False,
        workspace_tree: Optional[List[Dict[str, Any]]] = None,
        provider: Any = None,
        embed_fn: Any = None,
    ) -> IntentPacket:
        selected_text = (getattr(editor_scope, "selected_text", None) or "").strip()
        has_selection = bool(selected_text)
        doc_blocks = getattr(editor_scope, "document_blocks", None) or []
        total_blocks = int(getattr(editor_scope, "total_blocks", None) or len(doc_blocks) or 0)
        is_empty_raw = getattr(editor_scope, "is_empty_document", None)
        if is_empty_raw is not None:
            is_empty_doc = bool(is_empty_raw)
        elif doc_blocks:
            is_empty_doc = len(doc_blocks) == 1 and not str(doc_blocks[0].get("markdown", "")).strip()
        else:
            excerpt = (getattr(editor_scope, "active_document_excerpt", None) or "").strip()
            is_empty_doc = len(excerpt) == 0

        style = DocumentStyleProfile.from_dict(
            getattr(editor_scope, "document_style", None) if editor_scope else None
        )
        is_large_doc = total_blocks > len(doc_blocks) and total_blocks > 0

        # Stage 1a: Deterministic spatial & linguistic evaluation
        stage1a = self._evaluate_deterministic(
            prompt=prompt,
            has_selection=has_selection,
            is_empty_doc=is_empty_doc,
            has_attachments=has_attachments,
            has_workspace_tree=has_workspace_tree or bool(workspace_tree),
            workspace_tree=workspace_tree,
            style=style,
            is_large_doc=is_large_doc,
        )
        if stage1a.confidence >= 0.80:
            return stage1a

        # Stage 1b: Lightweight Semantic Router (nomic-embed-text, CPU-only)
        stage1b = await self._evaluate_semantic(
            prompt=prompt,
            embed_fn=embed_fn,
            has_selection=has_selection,
            style=style,
            has_attachments=has_attachments,
            is_large_doc=is_large_doc,
        )
        if stage1b is not None and stage1b.confidence >= 0.75:
            return stage1b

        # Stage 2: Constrained JSON LLM Escalation ONLY when confidence < 0.75
        stage2 = await self._evaluate_llm_stage2(
            prompt=prompt,
            provider=provider,
            has_selection=has_selection,
            is_empty_doc=is_empty_doc,
            has_attachments=has_attachments,
            total_blocks=total_blocks,
            style=style,
            is_large_doc=is_large_doc,
        )
        if stage2 is not None:
            return stage2

        return stage1b or stage1a


intent_evaluator = IntentEvaluator()
