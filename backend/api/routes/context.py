import base64
import io
import re
import zipfile
from html.parser import HTMLParser
from typing import List
from xml.etree import ElementTree as ET

from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel, Field

router = APIRouter(prefix="/context", tags=["context"])

MAX_EXTRACT_BYTES = 10 * 1024 * 1024  # 10 MB

DOCX_NS_W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


class ExtractContextRequest(BaseModel):
    filename: str = Field(..., min_length=1)
    content_base64: str = Field(..., min_length=1)


def _extract_run_text(run_elem: ET.Element, parts: List[str]) -> None:
    for r_child in run_elem:
        r_tag = r_child.tag
        if r_tag == f"{DOCX_NS_W}t" and r_child.text:
            parts.append(r_child.text)
        elif r_tag == f"{DOCX_NS_W}tab":
            parts.append("\t")
        elif r_tag in (f"{DOCX_NS_W}br", f"{DOCX_NS_W}cr"):
            parts.append("\n")


def _extract_paragraph_text(p_elem: ET.Element) -> str:
    """Extracts text from a WordprocessingML <w:p> element while avoiding duplicate nested textboxes and deleted revisions."""
    parts: List[str] = []

    def walk_inline(elem: ET.Element) -> None:
        for child in elem:
            tag = child.tag
            if tag == f"{DOCX_NS_W}r":
                _extract_run_text(child, parts)
            elif tag in (
                f"{DOCX_NS_W}hyperlink",
                f"{DOCX_NS_W}ins",
                f"{DOCX_NS_W}smartTag",
                f"{DOCX_NS_W}sdt",
                f"{DOCX_NS_W}sdtContent",
            ):
                walk_inline(child)
            elif tag in (
                f"{DOCX_NS_W}del",
                f"{DOCX_NS_W}moveFrom",
                f"{DOCX_NS_W}pict",
                f"{DOCX_NS_W}drawing",
            ):
                # Skip deleted revisions; textboxes inside drawings/picts are extracted via txbxContent walk
                continue

    walk_inline(p_elem)
    return "".join(parts)


def _extract_docx_xml_part(xml_bytes: bytes) -> List[str]:
    """Extracts paragraphs, tables, and textboxes from a WordprocessingML XML part."""
    root = ET.fromstring(xml_bytes)
    lines: List[str] = []
    seen_p_ids: set[int] = set()

    def walk_container(elem: ET.Element) -> None:
        for child in elem:
            if child.tag == f"{DOCX_NS_W}p":
                pid = id(child)
                if pid not in seen_p_ids:
                    seen_p_ids.add(pid)
                    txt = _extract_paragraph_text(child).strip()
                    if txt:
                        lines.append(txt)
                # Also extract any nested textbox content inside this paragraph
                for txbx in child.iter(f"{DOCX_NS_W}txbxContent"):
                    walk_container(txbx)
            elif child.tag == f"{DOCX_NS_W}tbl":
                for row in child.findall(f"./{DOCX_NS_W}tr"):
                    cell_texts: List[str] = []
                    for cell in row.findall(f"./{DOCX_NS_W}tc"):
                        cell_paras: List[str] = []
                        for cp in cell.iter(f"{DOCX_NS_W}p"):
                            seen_p_ids.add(id(cp))
                            ct = _extract_paragraph_text(cp).strip()
                            if ct:
                                cell_paras.append(ct)
                        if cell_paras:
                            cell_texts.append(" ".join(cell_paras))
                    if cell_texts:
                        lines.append(" | ".join(cell_texts))
            else:
                walk_container(child)

    walk_container(root)
    return lines


def extract_docx_bytes(raw_bytes: bytes) -> str:
    """Extracts readable plain text from a .docx binary archive (body, tables, textboxes, headers/footers, footnotes)."""
    try:
        zf = zipfile.ZipFile(io.BytesIO(raw_bytes))
    except zipfile.BadZipFile as exc:
        raise ValueError("Invalid .docx archive") from exc

    with zf:
        names = set(zf.namelist())
        ordered_parts: List[str] = []
        ordered_parts.extend(
            sorted(n for n in names if n.startswith("word/header") and n.endswith(".xml"))
        )
        if "word/document.xml" in names:
            ordered_parts.append("word/document.xml")
        for extra in ("word/footnotes.xml", "word/endnotes.xml"):
            if extra in names:
                ordered_parts.append(extra)
        ordered_parts.extend(
            sorted(n for n in names if n.startswith("word/footer") and n.endswith(".xml"))
        )

        sections: List[str] = []
        for part_name in ordered_parts:
            try:
                part_lines = _extract_docx_xml_part(zf.read(part_name))
                if part_lines:
                    sections.append("\n\n".join(part_lines))
            except Exception:
                continue

        return "\n\n".join(sections).strip()


class _PlainHtmlExtractor(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self._skip_depth = 0
        self._chunks: List[str] = []

    def handle_starttag(self, tag: str, attrs) -> None:
        lower = tag.lower()
        if lower in ("script", "style"):
            self._skip_depth += 1
        elif lower in ("p", "div", "br", "li", "tr", "h1", "h2", "h3", "h4", "h5", "h6"):
            self._chunks.append("\n")

    def handle_endtag(self, tag: str) -> None:
        lower = tag.lower()
        if lower in ("script", "style") and self._skip_depth > 0:
            self._skip_depth -= 1
        elif lower in ("p", "div", "li", "tr", "h1", "h2", "h3", "h4", "h5", "h6"):
            self._chunks.append("\n")
        elif lower in ("td", "th"):
            self._chunks.append("\t")

    def handle_data(self, data: str) -> None:
        if self._skip_depth == 0 and data:
            self._chunks.append(data)

    def get_text(self) -> str:
        joined = "".join(self._chunks)
        return re.sub(r"\n{3,}", "\n\n", joined).strip()


def extract_html_text(raw_text: str) -> str:
    parser = _PlainHtmlExtractor()
    parser.feed(raw_text)
    parser.close()
    return parser.get_text()


def extract_rtf_text(raw_text: str) -> str:
    # Remove destination groups like {\fonttbl...}, {\colortbl...}, {\stylesheet...}, {\*\...}
    cleaned = re.sub(
        r"\{\\(?:\\*|[a-zA-Z]+tbl|info|pict|object|header|footer)[^}]*\}",
        "",
        raw_text,
        flags=re.DOTALL,
    )
    cleaned = cleaned.replace("\\par", "\n").replace("\\line", "\n").replace("\\tab", "\t")
    cleaned = re.sub(r"\\'[0-9a-fA-F]{2}", " ", cleaned)
    cleaned = re.sub(r"\\[a-zA-Z]+-?\d*\s?", "", cleaned)
    cleaned = cleaned.replace("{", "").replace("}", "")
    return re.sub(r"\n{3,}", "\n\n", cleaned).strip()


def extract_context_bytes(filename: str, raw_bytes: bytes) -> str:
    lower = filename.lower().strip()
    if lower.endswith(".docx"):
        return extract_docx_bytes(raw_bytes)
    text = raw_bytes.decode("utf-8", errors="replace")
    if lower.endswith(".html") or lower.endswith(".htm"):
        return extract_html_text(text)
    if lower.endswith(".rtf"):
        return extract_rtf_text(text)
    return text.strip()


@router.post("/extract", status_code=status.HTTP_200_OK)
async def extract_context_endpoint(payload: ExtractContextRequest):
    """Server-side fallback extractor for .docx, .html, .rtf, and text files."""
    try:
        raw_bytes = base64.b64decode(payload.content_base64, validate=True)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid base64 payload: {exc}")

    if len(raw_bytes) > MAX_EXTRACT_BYTES:
        raise HTTPException(
            status_code=413,
            detail="File exceeds maximum 10MB extraction size limit.",
        )

    try:
        extracted = extract_context_bytes(payload.filename, raw_bytes)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    return {
        "filename": payload.filename,
        "text": extracted,
        "char_count": len(extracted),
    }
