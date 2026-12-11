import copy
import os
import re
from typing import Any, Dict, List, Optional

THINK_BLOCK_RE = re.compile(r"<think>.*?</think>", re.IGNORECASE | re.DOTALL)

OUTER_CODE_FENCE_RE = re.compile(
    r"^\s*```(?:markdown|md|text|txt)?\s*\r?\n(.*?)\r?\n```\s*$",
    re.DOTALL | re.IGNORECASE,
)

# Conversational chat preambles that should never appear inside a Google Doc
CHAT_PREAMBLE_RE = re.compile(
    r"^\s*(?:"
    r"(?:sure|certainly|of\s+course|absolutely|here(?:'s|\s+is)|below\s+is|"
    r"i(?:'ve|\s+have)\s+(?:written|created|drafted|prepared|summarized|updated|revised)|"
    r"based\s+on\s+(?:the\s+)?(?:attached|uploaded|provided|context)\s+(?:file|document|files|documents|text|notes))"
    r"[^:\n]{0,120}[:!.]"
    r")\s*(?:\r?\n|$)+",
    re.IGNORECASE,
)

# Trailing conversational offers / sign-offs
CHAT_SIGNOFF_RE = re.compile(
    r"(?:\r?\n){1,3}\s*(?:"
    r"let\s+me\s+know\s+if\s+you(?:'d|\s+would)?\s+like\b[^\n]*|"
    r"hope\s+this\s+helps[^\n]*|"
    r"would\s+you\s+like\s+me\s+to\b[^\n]*|"
    r"feel\s+free\s+to\s+ask\b[^\n]*"
    r")\s*$",
    re.IGNORECASE,
)

# Generic filename-leaking / meta summary headings at the top of output
GENERIC_META_SUMMARY_LINE_RE = re.compile(
    r"^\s*(?P<hashes>#{1,3}\s*|\*\*)?(?:Summary|Overview|Notes|Analysis|Recap)\s+(?:of|for)\s+"
    r"(?:the\s+)?(?:"
    r"(?:attached|uploaded|provided|source|context)\s+(?:file|document|doc|pdf|notes)|"
    r"[^\n]{1,100}\.(?:docx|pdf|txt|md|rtf|html|csv|json|pptx|xlsx)"
    r")(?:\*\*)?\s*:?\s*(?:\r?\n|$)",
    re.IGNORECASE,
)

NEXT_LINE_HEADING_RE = re.compile(r"^\s*#{1,3}\s+\S")

FILE_CONTENT_REQUEST_RE = re.compile(
    r"\b(?:"
    r"with\b|containing\b|about\b|write\b|summary\b|summarize\b|summarise\b|"
    r"draft\b|outline\b|template\b|notes\s+(?:on|about)\b|copy\b|paste\b|"
    r"put\b|fill\b|populate\b|include\b|inside\b|explain\b|list\s+of\b|based\s+on\b"
    r")",
    re.IGNORECASE,
)


def _prompt_requests_file_content(prompt: str) -> bool:
    clean = (prompt or "").strip()
    if not clean:
        return False
    # Ignore phrase patterns like "create a new file" / "create file with name X"
    stripped = re.sub(
        r"\b(?:with\s+(?:the\s+)?(?:name|title|path)\s+[\w./\"'-]+)\b",
        "",
        clean,
        flags=re.IGNORECASE,
    )
    return bool(FILE_CONTENT_REQUEST_RE.search(stripped))


def _strip_wrapping_quotes(text: str) -> str:
    stripped = text.strip()
    if len(stripped) >= 2:
        if (stripped[0] == '"' and stripped[-1] == '"') or (
            stripped[0] == "'" and stripped[-1] == "'"
        ):
            return stripped[1:-1]
    return text


def _build_filename_meta_regex(attached_filenames: List[str]) -> Optional[re.Pattern[str]]:
    tokens: List[str] = []
    for raw in attached_filenames:
        clean = (raw or "").strip().replace("external://", "").rsplit("/", 1)[-1]
        if not clean:
            continue
        tokens.append(re.escape(clean))
        stem, _ext = os.path.splitext(clean)
        if stem and len(stem) >= 3:
            tokens.append(re.escape(stem))
    if not tokens:
        return None
    joined = "|".join(sorted(set(tokens), key=len, reverse=True))
    return re.compile(
        rf"^\s*(?P<hashes>#{{1,3}}\s*|\*\*)?(?:Summary|Overview|Notes|Analysis|Recap)\s+(?:of|for)\s+"
        rf"(?:the\s+)?(?:file\s+)?(?:{joined})(?:\*\*)?\s*:?\s*(?:\r?\n|$)",
        re.IGNORECASE,
    )


def sanitize_document_markdown(
    content: str,
    *,
    attached_filenames: Optional[List[str]] = None,
    user_prompt: str = "",
) -> str:
    """Cleans robotic chat preambles and filename-leaking meta headers from AI document prose."""
    if not content:
        return ""

    text = THINK_BLOCK_RE.sub("", content).strip()
    if not text:
        return ""

    # Unwrap accidental single outer ```markdown ... ``` block
    fence_match = OUTER_CODE_FENCE_RE.match(text)
    if fence_match:
        text = fence_match.group(1).strip()

    # Strip up to 2 leading conversational preamble lines
    for _ in range(2):
        m = CHAT_PREAMBLE_RE.match(text)
        if not m:
            break
        text = text[m.end() :].lstrip()

    # Strip filename-leaking meta header unless user explicitly quoted a custom "Summary of X" title
    prompt_lower = (user_prompt or "").lower()
    user_requested_exact_title = bool(
        re.search(r"['\"]summary\s+of\s+[^'\"]+['\"]", prompt_lower)
    )

    if not user_requested_exact_title:
        meta_patterns: List[re.Pattern[str]] = [GENERIC_META_SUMMARY_LINE_RE]
        fname_re = _build_filename_meta_regex(attached_filenames or [])
        if fname_re is not None:
            meta_patterns.insert(0, fname_re)

        for pat in meta_patterns:
            m = pat.match(text)
            if m:
                hashes = (m.groupdict().get("hashes") or "").strip()
                rest = text[m.end() :].lstrip()
                if not rest:
                    break
                if NEXT_LINE_HEADING_RE.match(rest):
                    text = rest
                elif hashes.startswith("#"):
                    text = f"{hashes} Summary\n\n{rest}"
                else:
                    text = rest
                break

    # Strip trailing conversational sign-offs
    text = CHAT_SIGNOFF_RE.sub("", text).strip()

    # Normalize excessive blank lines
    text = re.sub(r"\n{3,}", "\n\n", text).strip()
    return text


def sanitize_selection_replacement(text: str, original_selection: str = "") -> str:
    """Keeps surgical selection replacements free of <think> tags or stray surrounding quotes."""
    if not text:
        return ""
    cleaned = THINK_BLOCK_RE.sub("", text).strip()
    fence_match = OUTER_CODE_FENCE_RE.match(cleaned)
    if fence_match:
        cleaned = fence_match.group(1).strip()
    orig = (original_selection or "").strip()
    if orig and not (orig.startswith('"') and orig.endswith('"')) and not (
        orig.startswith("'") and orig.endswith("'")
    ):
        cleaned = _strip_wrapping_quotes(cleaned)
    return cleaned.strip()


def sanitize_tool_arguments(
    tool_name: str,
    args: Dict[str, Any],
    *,
    attached_filenames: Optional[List[str]] = None,
    user_prompt: str = "",
) -> Dict[str, Any]:
    """Deterministic hygiene filter for content-bearing AI editor & file write tool calls."""
    cleaned_args = copy.deepcopy(args)

    if tool_name in ("insert_blocks", "replace_block", "replace_block_range", "replace_document", "create_file", "insert_special_block"):
        if (
            tool_name == "create_file"
            and user_prompt.strip()
            and not _prompt_requests_file_content(user_prompt)
        ):
            cleaned_args["content_markdown"] = ""
        else:
            raw_md = cleaned_args.get("content_markdown")
            if isinstance(raw_md, str) and raw_md.strip():
                cleaned_args["content_markdown"] = sanitize_document_markdown(
                    raw_md,
                    attached_filenames=attached_filenames,
                    user_prompt=user_prompt,
                )
    elif tool_name == "replace_selection":
        raw_rep = cleaned_args.get("replacement_text")
        raw_sel = cleaned_args.get("selected_text", "")
        if isinstance(raw_rep, str):
            cleaned_args["replacement_text"] = sanitize_selection_replacement(
                raw_rep, original_selection=str(raw_sel or "")
            )
    elif tool_name == "edit_other_file":
        ops = cleaned_args.get("operations")
        if isinstance(ops, list):
            for op in ops:
                if isinstance(op, dict) and isinstance(op.get("content_markdown"), str):
                    op["content_markdown"] = sanitize_document_markdown(
                        op["content_markdown"],
                        attached_filenames=attached_filenames,
                        user_prompt=user_prompt,
                    )

    return cleaned_args
