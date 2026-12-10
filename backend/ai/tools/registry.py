import json
import re
from dataclasses import dataclass
from typing import Any, Dict, Iterable, List, Optional, Tuple, Type
from pydantic import BaseModel

from ai.tools.schemas import (
    ClearDocumentArgs,
    CloseFileArgs,
    ConvertFileFormatArgs,
    CreateFileArgs,
    CreateFolderArgs,
    DeleteBlocksArgs,
    DeleteFileArgs,
    DeleteFolderArgs,
    DuplicateFileArgs,
    DuplicateFolderArgs,
    EditOtherFileArgs,
    FindAndReplaceArgs,
    FormatBlocksArgs,
    FormatInlineArgs,
    GetDocumentOutlineArgs,
    InsertBlocksArgs,
    InsertLinkArgs,
    InsertSpecialBlockArgs,
    InsertTableArgs,
    ListBookmarksArgs,
    ListWorkspaceFilesArgs,
    ManageBookmarkArgs,
    MoveFileArgs,
    MoveFolderArgs,
    OpenFileArgs,
    PinFileToContextArgs,
    ReadDocumentBlocksArgs,
    ReadFileArgs,
    ReadFileBlocksArgs,
    ReadIndexedDocumentArgs,
    RenameFileArgs,
    RenameFolderArgs,
    ReorderBlocksArgs,
    ReplaceBlockArgs,
    ReplaceBlockRangeArgs,
    ReplaceDocumentArgs,
    ReplaceSelectionArgs,
    SearchDocumentArgs,
    SearchPastChatsArgs,
    ToggleChecklistItemArgs,
    UpdateTableArgs,
)

THINK_TAG_REGEX = re.compile(r"<think>.*?</think>", re.IGNORECASE | re.DOTALL)
AI_COMMANDS_REGEX = re.compile(
    r"<ai_commands>\s*(.*?)\s*</ai_commands>", re.IGNORECASE | re.DOTALL
)
TOOL_CALL_TAG_REGEX = re.compile(
    r"<tool_call>\s*(.*?)\s*</tool_call>", re.IGNORECASE | re.DOTALL
)
FENCED_COMMANDS_REGEX = re.compile(
    r"```(?:json:commands|json)\s*(\[\s*\{.*?\}\s*\])\s*```",
    re.IGNORECASE | re.DOTALL,
)


def _compact_json_schema(model: Type[BaseModel]) -> Dict[str, Any]:
    """Produces a compact JSON Schema without redundant Pydantic 'title' noise for local LLMs."""
    raw = model.model_json_schema()

    def _clean(obj: Any) -> Any:
        if isinstance(obj, dict):
            out: Dict[str, Any] = {}
            for k, v in obj.items():
                if k in ("title", "$defs"):
                    continue
                if k == "anyOf" and isinstance(v, list):
                    non_null = [item for item in v if item != {"type": "null"}]
                    if len(non_null) == 1:
                        cleaned_single = _clean(non_null[0])
                        if isinstance(cleaned_single, dict):
                            out.update(cleaned_single)
                        continue
                out[k] = _clean(v)
            return out
        if isinstance(obj, list):
            return [_clean(i) for i in obj]
        return obj

    cleaned = _clean(raw)
    if isinstance(cleaned, dict):
        cleaned.setdefault("type", "object")
    return cleaned


@dataclass(frozen=True)
class ToolSpec:
    name: str
    description: str
    category: str  # "editor_write" | "editor_read" | "file_read" | "file_write" | "file_destructive"
    permission_domain: Optional[str]  # Matches frontend PermissionDomain or None for read-only
    args_model: Type[BaseModel]
    is_read_only: bool = False
    is_destructive: bool = False

    def to_openai_tool(self) -> Dict[str, Any]:
        return {
            "type": "function",
            "function": {
                "name": self.name,
                "description": self.description,
                "parameters": _compact_json_schema(self.args_model),
            },
        }


class ToolRegistry:
    """Scalable central registry for autonomous AI editor and workspace file tools."""

    def __init__(self) -> None:
        self._specs: Dict[str, ToolSpec] = {}
        self._register_builtin_tools()

    def register(self, spec: ToolSpec) -> None:
        self._specs[spec.name] = spec

    def get(self, name: str) -> Optional[ToolSpec]:
        return self._specs.get(name)

    def list_specs(
        self,
        categories: Optional[Iterable[str]] = None,
        excluded_domains: Optional[Iterable[str]] = None,
        tool_names: Optional[Iterable[str]] = None,
    ) -> List[ToolSpec]:
        cat_set = set(categories) if categories is not None else None
        excl_set = set(excluded_domains) if excluded_domains is not None else set()
        name_set = set(tool_names) if tool_names is not None else None
        specs: List[ToolSpec] = []
        for spec in self._specs.values():
            if cat_set is not None and spec.category not in cat_set:
                continue
            if name_set is not None and spec.name not in name_set:
                continue
            if spec.permission_domain and spec.permission_domain in excl_set:
                continue
            specs.append(spec)
        return specs

    def to_openai_tools(
        self,
        categories: Optional[Iterable[str]] = None,
        excluded_domains: Optional[Iterable[str]] = None,
        tool_names: Optional[Iterable[str]] = None,
    ) -> List[Dict[str, Any]]:
        return [
            spec.to_openai_tool()
            for spec in self.list_specs(
                categories=categories,
                excluded_domains=excluded_domains,
                tool_names=tool_names,
            )
        ]

    def to_fallback_prompt_docs(
        self,
        categories: Optional[Iterable[str]] = None,
        excluded_domains: Optional[Iterable[str]] = None,
        tool_names: Optional[Iterable[str]] = None,
    ) -> str:
        specs = self.list_specs(
            categories=categories,
            excluded_domains=excluded_domains,
            tool_names=tool_names,
        )
        lines = [
            "AVAILABLE COMMANDS (emit a JSON array inside <ai_commands>[...]</ai_commands>):",
            "Each item must be {\"name\": \"<tool_name>\", \"arguments\": {...}}.",
        ]
        for spec in specs:
            schema = _compact_json_schema(spec.args_model)
            props = list((schema.get("properties") or {}).keys())
            req = schema.get("required") or []
            lines.append(
                f"- {spec.name}({', '.join(props)}; required={req}): {spec.description}"
            )
        return "\n".join(lines)

    def validate_call(self, name: str, raw_args: Any) -> Dict[str, Any]:
        spec = self.get(name)
        if not spec:
            raise ValueError(f"Unknown tool '{name}'.")
        if raw_args is None:
            raw_args = {}
        if isinstance(raw_args, str):
            raw_args = json.loads(raw_args) if raw_args.strip() else {}
        if not isinstance(raw_args, dict):
            raise ValueError(f"Arguments for '{name}' must be a JSON object.")
        validated = spec.args_model.model_validate(raw_args)
        return validated.model_dump(mode="json")

    def extract_fallback_commands(
        self, raw_text: str
    ) -> Tuple[str, List[Dict[str, Any]], bool]:
        """Extracts fallback <ai_commands> or <tool_call> JSON calls from model text.

        Returns (prose_without_command_blocks, parsed_call_dicts, had_parse_error).
        """
        cleaned = THINK_TAG_REGEX.sub("", raw_text or "").strip()

        # Check for <tool_call>...</tool_call> blocks (common when local models leak XML tool calls into text)
        tc_matches = list(TOOL_CALL_TAG_REGEX.finditer(cleaned))
        if tc_matches:
            calls: List[Dict[str, Any]] = []
            parse_err = False
            prose = TOOL_CALL_TAG_REGEX.sub("", cleaned).strip()
            for m in tc_matches:
                blob = m.group(1).strip()
                try:
                    parsed = json.loads(blob)
                    items = parsed if isinstance(parsed, list) else [parsed]
                    for item in items:
                        if isinstance(item, dict) and isinstance(item.get("name"), str):
                            calls.append(
                                {
                                    "name": item["name"].strip(),
                                    "arguments": item.get("arguments") or item.get("args") or {},
                                }
                            )
                except json.JSONDecodeError:
                    parse_err = True
            return prose, calls, parse_err and len(calls) == 0

        match = AI_COMMANDS_REGEX.search(cleaned)
        if not match:
            match = FENCED_COMMANDS_REGEX.search(cleaned)
        if not match:
            return cleaned, [], False

        json_blob = match.group(1).strip()
        prose = (cleaned[: match.start()] + cleaned[match.end() :]).strip()
        try:
            parsed = json.loads(json_blob)
            if isinstance(parsed, dict):
                parsed = [parsed]
            if not isinstance(parsed, list):
                return prose, [], True
            calls = []
            for item in parsed:
                if isinstance(item, dict) and isinstance(item.get("name"), str):
                    calls.append(
                        {
                            "name": item["name"].strip(),
                            "arguments": item.get("arguments") or item.get("args") or {},
                        }
                    )
            return prose, calls, len(calls) == 0 and len(parsed) > 0
        except json.JSONDecodeError:
            return prose, [], True

    def _register_builtin_tools(self) -> None:
        builtins = [
            # Editor Write
            ToolSpec(
                name="replace_selection",
                description="Surgically replace exact selected_text inside block_id while preserving surrounding text and formatting.",
                category="editor_write",
                permission_domain="inFileEdits",
                args_model=ReplaceSelectionArgs,
            ),
            ToolSpec(
                name="replace_block",
                description="Replace a single block (by block_id e.g. 'b1') with Markdown content.",
                category="editor_write",
                permission_domain="inFileEdits",
                args_model=ReplaceBlockArgs,
            ),
            ToolSpec(
                name="replace_block_range",
                description="Replace a contiguous range of blocks from start_block_id to end_block_id.",
                category="editor_write",
                permission_domain="inFileEdits",
                args_model=ReplaceBlockRangeArgs,
            ),
            ToolSpec(
                name="insert_blocks",
                description="Insert new Markdown blocks before/after anchor_block_id ('bN', 'start', 'end', or 'cursor').",
                category="editor_write",
                permission_domain="inFileEdits",
                args_model=InsertBlocksArgs,
            ),
            ToolSpec(
                name="delete_blocks",
                description="Delete one or more blocks by their block_ids from the active document.",
                category="editor_write",
                permission_domain="inFileEdits",
                args_model=DeleteBlocksArgs,
            ),
            ToolSpec(
                name="find_and_replace",
                description="Find and replace exact text in the active document or a specific block_id.",
                category="editor_write",
                permission_domain="inFileEdits",
                args_model=FindAndReplaceArgs,
            ),
            ToolSpec(
                name="format_blocks",
                description="Format block_ids: block_type (paragraph, h1-h6, quote, bullet, number, check, code, callout), alignment, font_family, font_size, callout_type, indent, line_height, clear_formatting.",
                category="editor_write",
                permission_domain="inFileEdits",
                args_model=FormatBlocksArgs,
            ),
            ToolSpec(
                name="format_inline",
                description="Apply or remove inline marks (bold, italic, underline, strikethrough, code, subscript, superscript, highlight), text_color, or highlight_color on target_text in block_id.",
                category="editor_write",
                permission_domain="inFileEdits",
                args_model=FormatInlineArgs,
            ),
            ToolSpec(
                name="insert_table",
                description="Insert a structured table with headers, rows, and optional column alignments at anchor_block_id.",
                category="editor_write",
                permission_domain="inFileEdits",
                args_model=InsertTableArgs,
            ),
            ToolSpec(
                name="update_table",
                description="Mutate an existing table block_id (set_cell, add_row, delete_row, add_column, delete_column, set_alignment).",
                category="editor_write",
                permission_domain="inFileEdits",
                args_model=UpdateTableArgs,
            ),
            ToolSpec(
                name="manage_bookmark",
                description="Add, remove, or rename a named document bookmark/anchor attached to a block.",
                category="editor_write",
                permission_domain="inFileEdits",
                args_model=ManageBookmarkArgs,
            ),
            ToolSpec(
                name="insert_link",
                description="Convert target_text inside block_id into an external hyperlink or internal #bookmark link.",
                category="editor_write",
                permission_domain="inFileEdits",
                args_model=InsertLinkArgs,
            ),
            ToolSpec(
                name="insert_special_block",
                description="Insert horizontal_rule, page_break, table_of_contents, callout block, or inline footnote.",
                category="editor_write",
                permission_domain="inFileEdits",
                args_model=InsertSpecialBlockArgs,
            ),
            ToolSpec(
                name="toggle_checklist_item",
                description="Check or uncheck an item at item_index inside a checklist block_id.",
                category="editor_write",
                permission_domain="inFileEdits",
                args_model=ToggleChecklistItemArgs,
            ),
            ToolSpec(
                name="reorder_blocks",
                description="Move block_ids before or after target_anchor_id.",
                category="editor_write",
                permission_domain="inFileEdits",
                args_model=ReorderBlocksArgs,
            ),
            ToolSpec(
                name="replace_document",
                description="Replace the entire active document with new Markdown content.",
                category="editor_write",
                permission_domain="inFileEdits",
                args_model=ReplaceDocumentArgs,
            ),
            ToolSpec(
                name="clear_document",
                description="Atomically clear all text/blocks from the active document, leaving a blank document.",
                category="editor_write",
                permission_domain="inFileEdits",
                args_model=ClearDocumentArgs,
            ),
            # Editor Read
            ToolSpec(
                name="read_document_blocks",
                description="Read a range of blocks from the active document (useful for long files).",
                category="editor_read",
                permission_domain=None,
                args_model=ReadDocumentBlocksArgs,
                is_read_only=True,
            ),
            ToolSpec(
                name="search_document",
                description="Search the active document for a phrase and return matching block IDs and text.",
                category="editor_read",
                permission_domain=None,
                args_model=SearchDocumentArgs,
                is_read_only=True,
            ),
            ToolSpec(
                name="list_bookmarks",
                description="List all named bookmarks and their block IDs in the active document.",
                category="editor_read",
                permission_domain=None,
                args_model=ListBookmarksArgs,
                is_read_only=True,
            ),
            # Workspace Read
            ToolSpec(
                name="list_workspace_files",
                description="List files and folders inside the workspace or a subfolder.",
                category="file_read",
                permission_domain=None,
                args_model=ListWorkspaceFilesArgs,
                is_read_only=True,
            ),
            ToolSpec(
                name="read_file",
                description="Read the full text content of a workspace file by relative path.",
                category="file_read",
                permission_domain=None,
                args_model=ReadFileArgs,
                is_read_only=True,
            ),
            ToolSpec(
                name="read_file_blocks",
                description="Read indexed blocks (b0, b1, ...) of any workspace file so you can target block_ids with edit_other_file.",
                category="file_read",
                permission_domain=None,
                args_model=ReadFileBlocksArgs,
                is_read_only=True,
            ),
            # Workspace Manage
            ToolSpec(
                name="create_file",
                description="Create a new workspace file (.md, .txt, .docx, .html, .rtf). Leave content_markdown as empty string '' unless the user explicitly asked to write specific content inside it.",
                category="file_write",
                permission_domain="fileCreateAndOpen",
                args_model=CreateFileArgs,
            ),
            ToolSpec(
                name="create_folder",
                description="Create a new folder in the workspace.",
                category="file_write",
                permission_domain="fileCreateAndOpen",
                args_model=CreateFolderArgs,
            ),
            ToolSpec(
                name="open_file",
                description="Open an existing workspace file in the editor.",
                category="file_write",
                permission_domain="fileCreateAndOpen",
                args_model=OpenFileArgs,
            ),
            ToolSpec(
                name="close_file",
                description="Close an open editor tab for a workspace file (saves dirty changes first if possible).",
                category="file_write",
                permission_domain="fileCreateAndOpen",
                args_model=CloseFileArgs,
            ),
            ToolSpec(
                name="rename_file",
                description="Rename an existing file in the workspace.",
                category="file_write",
                permission_domain="fileRenameAndMove",
                args_model=RenameFileArgs,
            ),
            ToolSpec(
                name="rename_folder",
                description="Rename an existing folder in the workspace.",
                category="file_write",
                permission_domain="fileRenameAndMove",
                args_model=RenameFolderArgs,
            ),
            ToolSpec(
                name="move_file",
                description="Move a file into destination_folder (use '' for workspace root).",
                category="file_write",
                permission_domain="fileRenameAndMove",
                args_model=MoveFileArgs,
            ),
            ToolSpec(
                name="move_folder",
                description="Move a folder into destination_folder (use '' for workspace root).",
                category="file_write",
                permission_domain="fileRenameAndMove",
                args_model=MoveFolderArgs,
            ),
            ToolSpec(
                name="duplicate_file",
                description="Copy an existing workspace file to destination_path.",
                category="file_write",
                permission_domain="fileCreateAndOpen",
                args_model=DuplicateFileArgs,
            ),
            ToolSpec(
                name="duplicate_folder",
                description="Recursively copy an existing workspace folder to destination_path.",
                category="file_write",
                permission_domain="fileCreateAndOpen",
                args_model=DuplicateFolderArgs,
            ),
            ToolSpec(
                name="convert_file_format",
                description="Convert a workspace file to another format (.md, .docx, .rtf, .html, .txt) within the workspace.",
                category="file_write",
                permission_domain="fileCreateAndOpen",
                args_model=ConvertFileFormatArgs,
            ),
            ToolSpec(
                name="pin_file_to_context",
                description="Pin or unpin a workspace file in AI Context.",
                category="file_write",
                permission_domain="fileCreateAndOpen",
                args_model=PinFileToContextArgs,
            ),
            ToolSpec(
                name="edit_other_file",
                description="Apply block edits to another workspace file (not necessarily the active tab).",
                category="file_write",
                permission_domain="editOtherFiles",
                args_model=EditOtherFileArgs,
            ),
            # Workspace Destructive
            ToolSpec(
                name="delete_file",
                description="Delete a file from the workspace (requires confirmation unless Turbo mode is enabled).",
                category="file_destructive",
                permission_domain="fileDelete",
                args_model=DeleteFileArgs,
                is_destructive=True,
            ),
            ToolSpec(
                name="delete_folder",
                description="Delete a folder and its contents from the workspace (requires confirmation unless Turbo mode is enabled).",
                category="file_destructive",
                permission_domain="folderDelete",
                args_model=DeleteFolderArgs,
                is_destructive=True,
            ),
            # Server-side Progressive Memory & Past Chat Read
            ToolSpec(
                name="search_past_chats",
                description="Search prior AI Chat threads in this project for past brainstorming, decisions, or discussions.",
                category="memory_read",
                permission_domain=None,
                args_model=SearchPastChatsArgs,
                is_read_only=True,
            ),
            ToolSpec(
                name="get_document_outline",
                description="Tier 1 progressive read: inspect a workspace document's heading/section outline, word count, and abstract before reading full chunks.",
                category="memory_read",
                permission_domain=None,
                args_model=GetDocumentOutlineArgs,
                is_read_only=True,
            ),
            ToolSpec(
                name="read_indexed_document",
                description="Tier 2 progressive read: read verbatim passages/chunks from an indexed workspace document.",
                category="memory_read",
                permission_domain=None,
                args_model=ReadIndexedDocumentArgs,
                is_read_only=True,
            ),
        ]
        for spec in builtins:
            self.register(spec)


tool_registry = ToolRegistry()
