import re
from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field, field_validator


PROTECTED_DIR_NAMES = {".git", ".studio", "node_modules"}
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
        Literal["paragraph", "h1", "h2", "h3", "quote", "bullet", "number", "code"]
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
    marks: List[Literal["bold", "italic", "underline", "strikethrough", "code"]] = Field(
        ..., min_length=1, description="Inline formatting marks to apply."
    )
    action: Literal["add", "remove", "toggle"] = Field("add", description="Mark operation.")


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
