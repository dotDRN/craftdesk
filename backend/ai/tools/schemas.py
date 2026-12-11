import re
from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field, field_validator, model_validator


PROTECTED_DIR_NAMES = {".git", ".studio", "node_modules", ".trash"}
DRIVE_LETTER_REGEX = re.compile(r"^[A-Za-z]:")


def validate_relative_workspace_path(raw_path: str) -> str:
    """Validates and normalizes a relative workspace path, preventing traversal or protected access."""
    if not isinstance(raw_path, str):
        raise ValueError("Path must be a string.")
    normalized = raw_path.strip().replace("\\", "/")
    if not normalized:
        raise ValueError("Path cannot be empty.")
    if normalized.startswith("/") or DRIVE_LETTER_REGEX.match(normalized):
        raise ValueError(f"Absolute paths are not allowed: '{raw_path}'.")

    # Strip trailing slash for files/folders
    normalized = normalized.rstrip("/")
    if not normalized:
        raise ValueError("Cannot target workspace root.")

    segments = [seg for seg in normalized.split("/") if seg != ""]
    for seg in segments:
        if seg in (".", ".."):
            raise ValueError(f"Path traversal segment '{seg}' is not allowed: '{raw_path}'.")
        if seg in PROTECTED_DIR_NAMES:
            raise ValueError(f"Access to protected directory '{seg}' is not allowed.")

    return "/".join(segments)


def validate_optional_folder_path(raw_path: Optional[str]) -> str:
    """Normalizes an optional folder path where empty/root means workspace root ''."""
    if raw_path is None:
        return ""
    stripped = raw_path.strip().replace("\\", "/").strip("/")
    if not stripped or stripped == ".":
        return ""
    return validate_relative_workspace_path(stripped)


# ---------------------------------------------------------------------------
# In-File Editor Write Tools
# ---------------------------------------------------------------------------


class ReplaceSelectionArgs(BaseModel):
    block_id: str = Field(..., min_length=2, description="Block ID containing the selected text (e.g. 'b1').")
    selected_text: str = Field(..., min_length=1, description="Exact selected substring inside the block to replace.")
    replacement_text: str = Field(..., description="Clean replacement text for the selected substring only.")


class ReplaceBlockArgs(BaseModel):
    block_id: str = Field(..., min_length=2, description="Target block ID like 'b0' or 'b3'.")
    content_markdown: str = Field(..., description="Replacement Markdown content for this block.")


class ReplaceBlockRangeArgs(BaseModel):
    start_block_id: str = Field(..., min_length=2, description="First block ID in range.")
    end_block_id: str = Field(..., min_length=2, description="Last block ID in range.")
    content_markdown: str = Field(..., description="Replacement Markdown content.")


class InsertBlocksArgs(BaseModel):
    anchor_block_id: str = Field(
        "end",
        description="Block ID ('b2') or special anchor ('start', 'end', 'cursor').",
    )
    position: Literal["before", "after"] = Field(
        "after", description="Insert before or after the anchor block."
    )
    content_markdown: str = Field(..., description="Markdown content to insert.")


class DeleteBlocksArgs(BaseModel):
    block_ids: List[str] = Field(..., min_length=1, description="List of block IDs to delete.")


class FindAndReplaceArgs(BaseModel):
    find: str = Field(..., min_length=1, description="Exact text substring to find.")
    replace: str = Field(..., description="Replacement text.")
    block_id: Optional[str] = Field(None, description="Optional block ID to scope replacement.")
    match_case: bool = Field(False, description="Whether search is case-sensitive.")
    replace_all: bool = Field(True, description="Replace all occurrences if true.")


class FormatBlocksArgs(BaseModel):
    block_ids: List[str] = Field(..., min_length=1, description="Block IDs to format.")
    block_type: Optional[
        Literal[
            "paragraph",
            "h1",
            "h2",
            "h3",
            "h4",
            "h5",
            "h6",
            "quote",
            "bullet",
            "number",
            "check",
            "code",
            "callout",
        ]
    ] = Field(None, description="Target block style.")
    alignment: Optional[Literal["left", "center", "right", "justify"]] = Field(
        None, description="Optional text alignment."
    )
    font_family: Optional[Literal["Inter", "Georgia", "Garamond", "JetBrains Mono"]] = Field(
        None, description="Optional font family for the block(s)."
    )
    font_size: Optional[str] = Field(
        None, description="Optional font size in points, e.g. '11pt', '14pt', '18pt', '24pt'."
    )
    callout_type: Optional[Literal["note", "tip", "important", "warning", "caution"]] = Field(
        None, description="Callout variant when block_type is 'callout'."
    )
    indent: Optional[int] = Field(
        None, ge=0, le=8, description="Optional block indentation level (0–8)."
    )
    line_height: Optional[float] = Field(
        None, ge=1.0, le=3.0, description="Optional line spacing multiplier (e.g. 1.15, 1.5, 2.0)."
    )
    clear_formatting: Optional[bool] = Field(
        None, description="Reset custom inline formatting and block styling."
    )

    @field_validator("font_family", mode="before")
    @classmethod
    def _normalize_font_family(cls, v: Any) -> Optional[str]:
        if v is None:
            return None
        raw = str(v).strip()
        if not raw:
            return None
        lower = raw.lower()
        if "georgia" in lower:
            return "Georgia"
        if "garamond" in lower:
            return "Garamond"
        if "jetbrains" in lower or "mono" in lower:
            return "JetBrains Mono"
        if "inter" in lower or "sans" in lower:
            return "Inter"
        return raw

    @field_validator("font_size", mode="before")
    @classmethod
    def _normalize_font_size(cls, v: Any) -> Optional[str]:
        if v is None:
            return None
        raw = str(v).strip().lower()
        if not raw:
            return None
        m = re.match(r"^(\d+(?:\.\d+)?)\s*(?:pt|px)?$", raw)
        if not m:
            raise ValueError(f"Invalid font_size '{v}'. Use e.g. '12pt' or '18pt'.")
        num = float(m.group(1))
        if num < 8 or num > 72:
            raise ValueError(f"font_size '{v}' must be between 8pt and 72pt.")
        if num.is_integer():
            return f"{int(num)}pt"
        return f"{num}pt"


class FormatInlineArgs(BaseModel):
    block_id: str = Field(..., min_length=2, description="Target block ID.")
    target_text: str = Field(..., min_length=1, description="Exact text inside the block to style.")
    marks: List[
        Literal[
            "bold",
            "italic",
            "underline",
            "strikethrough",
            "code",
            "subscript",
            "superscript",
            "highlight",
        ]
    ] = Field(default_factory=list, description="Inline formatting marks to apply.")
    action: Literal["add", "remove", "toggle"] = Field("add", description="Mark operation.")
    text_color: Optional[str] = Field(
        None, description="Optional CSS/hex text color (e.g. '#dc2626') or empty to clear."
    )
    highlight_color: Optional[str] = Field(
        None, description="Optional CSS/hex background highlight color (e.g. '#fef08a') or empty to clear."
    )

    @model_validator(mode="after")
    def _ensure_some_format(self) -> "FormatInlineArgs":
        if not self.marks and self.text_color is None and self.highlight_color is None:
            raise ValueError("Provide at least one mark, text_color, or highlight_color.")
        return self


class InsertTableArgs(BaseModel):
    anchor_block_id: Optional[str] = Field(
        "end", description="Target block_id, 'start', 'end', or 'cursor'."
    )
    position: Literal["before", "after"] = Field("after", description="Insert relative to anchor.")
    headers: List[str] = Field(..., min_length=1, description="Column header labels.")
    rows: List[List[str]] = Field(
        default_factory=list, description="Table body rows; each row matches headers length."
    )
    alignments: Optional[List[Literal["left", "center", "right"]]] = Field(
        None, description="Optional per-column horizontal alignments."
    )


class UpdateTableArgs(BaseModel):
    block_id: str = Field(..., min_length=2, description="Target table block ID (e.g. 'b2').")
    action: Literal[
        "set_cell",
        "add_row",
        "delete_row",
        "add_column",
        "delete_column",
        "set_alignment",
    ] = Field(..., description="Table mutation operation.")
    row_index: Optional[int] = Field(None, ge=0, description="Zero-based row index (0 = header row).")
    col_index: Optional[int] = Field(None, ge=0, description="Zero-based column index.")
    cell_value: Optional[str] = Field(None, description="New cell text for set_cell.")
    row_values: Optional[List[str]] = Field(None, description="Cell values for add_row.")
    col_header: Optional[str] = Field(None, description="Header text for add_column.")
    col_values: Optional[List[str]] = Field(None, description="Body cell values for add_column.")
    alignment: Optional[Literal["left", "center", "right"]] = Field(
        None, description="Column alignment for set_alignment."
    )


class ManageBookmarkArgs(BaseModel):
    action: Literal["add", "remove", "rename"] = Field(..., description="Bookmark operation.")
    bookmark_id: str = Field(..., min_length=1, description="Slug ID of the bookmark (e.g. 'sec-overview').")
    block_id: Optional[str] = Field(None, description="Target block ID when adding a bookmark.")
    label: Optional[str] = Field(None, description="Human-readable label for the bookmark.")
    new_bookmark_id: Optional[str] = Field(None, description="New bookmark slug when renaming.")


class InsertLinkArgs(BaseModel):
    block_id: str = Field(..., min_length=2, description="Target block ID containing target_text.")
    target_text: str = Field(..., min_length=1, description="Exact substring inside block_id to link.")
    url: str = Field(..., min_length=1, description="URL (https://...) or internal bookmark '#slug'.")
    title: Optional[str] = Field(None, description="Optional link tooltip title.")


class InsertSpecialBlockArgs(BaseModel):
    kind: Literal[
        "horizontal_rule",
        "page_break",
        "table_of_contents",
        "callout",
        "footnote",
    ] = Field(..., description="Kind of special block or inline footnote to insert.")
    anchor_block_id: Optional[str] = Field(
        "end", description="Target block_id, 'start', 'end', or 'cursor'."
    )
    position: Literal["before", "after"] = Field("after", description="Insert relative to anchor.")
    callout_type: Optional[Literal["note", "tip", "important", "warning", "caution"]] = Field(
        None, description="Callout variant when kind='callout'."
    )
    content_markdown: Optional[str] = Field(
        None, description="Body markdown for kind='callout' or footnote note text for kind='footnote'."
    )
    footnote_id: Optional[str] = Field(None, description="Optional footnote identifier (e.g. '1').")
    block_id: Optional[str] = Field(
        None, description="Target block ID for attaching an inline footnote reference."
    )


class ToggleChecklistItemArgs(BaseModel):
    block_id: str = Field(..., min_length=2, description="Target checklist block ID.")
    item_index: int = Field(..., ge=0, description="Zero-based index of item inside the checklist.")
    checked: bool = Field(..., description="Target checked state.")


class ReorderBlocksArgs(BaseModel):
    block_ids: List[str] = Field(..., min_length=1, description="Block IDs to move.")
    target_anchor_id: str = Field(..., min_length=2, description="Destination anchor block ID.")
    position: Literal["before", "after"] = Field("after")


class ReplaceDocumentArgs(BaseModel):
    content_markdown: str = Field(..., description="Full replacement Markdown document.")


class ClearDocumentArgs(BaseModel):
    pass


# ---------------------------------------------------------------------------
# In-File Editor Read Tools
# ---------------------------------------------------------------------------


class ReadDocumentBlocksArgs(BaseModel):
    start_block_id: str = Field("b0", description="Start block ID.")
    end_block_id: Optional[str] = Field(None, description="Optional inclusive end block ID.")


class SearchDocumentArgs(BaseModel):
    query: str = Field(..., min_length=1, description="Text or keyword to search in active document.")


class ListBookmarksArgs(BaseModel):
    pass


# ---------------------------------------------------------------------------
# Workspace File Read Tools
# ---------------------------------------------------------------------------


class ListWorkspaceFilesArgs(BaseModel):
    folder_path: Optional[str] = Field(None, description="Optional subfolder path (empty for root).")

    @field_validator("folder_path")
    @classmethod
    def _clean_folder(cls, v: Optional[str]) -> str:
        return validate_optional_folder_path(v)


class ReadFileArgs(BaseModel):
    path: str = Field(..., min_length=1, description="Relative path of workspace file to read.")

    @field_validator("path")
    @classmethod
    def _validate_path(cls, v: str) -> str:
        return validate_relative_workspace_path(v)


# ---------------------------------------------------------------------------
# Workspace File Management Tools
# ---------------------------------------------------------------------------


class CreateFileArgs(BaseModel):
    path: str = Field(..., min_length=1, description="Relative path for new file (e.g. 'Chapters/Ch5.md').")
    content_markdown: str = Field(
        "",
        description="Initial Markdown/text content. MUST be empty string '' unless the user explicitly asked to write content into the new file.",
    )
    open_in_editor: bool = Field(True, description="Open newly created file in an editor tab.")
    overwrite: bool = Field(False, description="Overwrite if file already exists.")

    @field_validator("path")
    @classmethod
    def _validate_path(cls, v: str) -> str:
        return validate_relative_workspace_path(v)


class CreateFolderArgs(BaseModel):
    path: str = Field(..., min_length=1, description="Relative folder path to create.")

    @field_validator("path")
    @classmethod
    def _validate_path(cls, v: str) -> str:
        return validate_relative_workspace_path(v)


class OpenFileArgs(BaseModel):
    path: str = Field(..., min_length=1, description="Relative workspace file path to open in editor.")

    @field_validator("path")
    @classmethod
    def _validate_path(cls, v: str) -> str:
        return validate_relative_workspace_path(v)


class RenameFileArgs(BaseModel):
    path: str = Field(..., min_length=1, description="Existing relative file path.")
    new_name: str = Field(..., min_length=1, description="New filename (without directory path).")

    @field_validator("path")
    @classmethod
    def _validate_path(cls, v: str) -> str:
        return validate_relative_workspace_path(v)

    @field_validator("new_name")
    @classmethod
    def _validate_name(cls, v: str) -> str:
        clean = v.strip()
        if not clean or "/" in clean or "\\" in clean or clean in (".", ".."):
            raise ValueError(f"Invalid filename '{v}'.")
        return clean


class MoveFileArgs(BaseModel):
    source_path: str = Field(..., min_length=1, description="Current relative file path.")
    destination_folder: str = Field(
        "", description="Target folder relative path (empty string for workspace root)."
    )

    @field_validator("source_path")
    @classmethod
    def _validate_src(cls, v: str) -> str:
        return validate_relative_workspace_path(v)

    @field_validator("destination_folder")
    @classmethod
    def _validate_dest(cls, v: str) -> str:
        return validate_optional_folder_path(v)


class DuplicateFileArgs(BaseModel):
    source_path: str = Field(..., min_length=1, description="Source relative file path.")
    destination_path: str = Field(..., min_length=1, description="Destination relative file path.")
    open_in_editor: bool = Field(False)

    @field_validator("source_path", "destination_path")
    @classmethod
    def _validate_paths(cls, v: str) -> str:
        return validate_relative_workspace_path(v)


class EditOtherFileArgs(BaseModel):
    path: str = Field(..., min_length=1, description="Relative path of workspace file to modify.")
    operations: List[Dict[str, Any]] = Field(
        ..., min_length=1, description="List of block operations (type, block_id, content_markdown, etc.)."
    )

    @field_validator("path")
    @classmethod
    def _validate_path(cls, v: str) -> str:
        return validate_relative_workspace_path(v)


class DeleteFileArgs(BaseModel):
    path: str = Field(..., min_length=1, description="Relative path of file to delete.")

    @field_validator("path")
    @classmethod
    def _validate_path(cls, v: str) -> str:
        return validate_relative_workspace_path(v)


class DeleteFolderArgs(BaseModel):
    path: str = Field(..., min_length=1, description="Relative path of folder to delete recursively.")

    @field_validator("path")
    @classmethod
    def _validate_path(cls, v: str) -> str:
        return validate_relative_workspace_path(v)


class ReadFileBlocksArgs(BaseModel):
    path: str = Field(..., min_length=1, description="Relative path of workspace file to inspect as indexed blocks.")
    start_block_id: str = Field("b0", description="Start block ID (e.g. 'b0').")
    end_block_id: Optional[str] = Field(None, description="Optional inclusive end block ID.")

    @field_validator("path")
    @classmethod
    def _validate_path(cls, v: str) -> str:
        return validate_relative_workspace_path(v)


class RenameFolderArgs(BaseModel):
    path: str = Field(..., min_length=1, description="Existing relative folder path.")
    new_name: str = Field(..., min_length=1, description="New folder name (single segment, no slashes).")

    @field_validator("path")
    @classmethod
    def _validate_path(cls, v: str) -> str:
        return validate_relative_workspace_path(v)

    @field_validator("new_name")
    @classmethod
    def _validate_name(cls, v: str) -> str:
        clean = v.strip()
        if not clean or "/" in clean or "\\" in clean or clean in (".", "..") or clean in PROTECTED_DIR_NAMES:
            raise ValueError(f"Invalid folder name '{v}'.")
        return clean


class MoveFolderArgs(BaseModel):
    source_path: str = Field(..., min_length=1, description="Current relative folder path.")
    destination_folder: str = Field("", description="Target parent folder relative path ('' for workspace root).")

    @field_validator("source_path")
    @classmethod
    def _validate_src(cls, v: str) -> str:
        return validate_relative_workspace_path(v)

    @field_validator("destination_folder")
    @classmethod
    def _validate_dest(cls, v: str) -> str:
        return validate_optional_folder_path(v)


class DuplicateFolderArgs(BaseModel):
    source_path: str = Field(..., min_length=1, description="Source relative folder path.")
    destination_path: str = Field(..., min_length=1, description="Destination relative folder path.")

    @field_validator("source_path", "destination_path")
    @classmethod
    def _validate_paths(cls, v: str) -> str:
        return validate_relative_workspace_path(v)


class ConvertFileFormatArgs(BaseModel):
    source_path: str = Field(..., min_length=1, description="Source relative file path.")
    target_format: Literal["md", "docx", "rtf", "html", "txt"] = Field(..., description="Target document format.")
    open_in_editor: bool = Field(False, description="Open converted file in editor tab.")

    @field_validator("source_path")
    @classmethod
    def _validate_path(cls, v: str) -> str:
        return validate_relative_workspace_path(v)


class PinFileToContextArgs(BaseModel):
    path: str = Field(..., min_length=1, description="Relative path of workspace file to pin or unpin.")
    pinned: bool = Field(True, description="True to pin to AI Context, False to unpin.")

    @field_validator("path")
    @classmethod
    def _validate_path(cls, v: str) -> str:
        return validate_relative_workspace_path(v)


class CloseFileArgs(BaseModel):
    path: str = Field(..., min_length=1, description="Relative path of open workspace file tab to close.")

    @field_validator("path")
    @classmethod
    def _validate_path(cls, v: str) -> str:
        return validate_relative_workspace_path(v)


# ---------------------------------------------------------------------------
# Server-Side Progressive Read & Past Chat Tools (category="memory_read")
# ---------------------------------------------------------------------------


class SearchPastChatsArgs(BaseModel):
    query: str = Field(..., min_length=1, description="Topic, character, or decision keywords to search across past project chat threads.")
    limit: int = Field(4, ge=1, le=8, description="Maximum number of matching past turns to return.")


class GetDocumentOutlineArgs(BaseModel):
    relative_path: str = Field(..., min_length=1, description="Relative path of indexed workspace document (from Tier 0 manifest).")

    @field_validator("relative_path")
    @classmethod
    def _validate_rel_path(cls, v: str) -> str:
        return validate_relative_workspace_path(v)


class ReadIndexedDocumentArgs(BaseModel):
    relative_path: str = Field(..., min_length=1, description="Relative path of indexed workspace document.")
    section_query: Optional[str] = Field(None, description="Optional section heading or keyword filter.")
    start_chunk: int = Field(0, ge=0, description="Zero-based starting chunk index.")
    limit_chunks: int = Field(4, ge=1, le=8, description="Maximum chunks to return.")

    @field_validator("relative_path")
    @classmethod
    def _validate_rel_path(cls, v: str) -> str:
        return validate_relative_workspace_path(v)
