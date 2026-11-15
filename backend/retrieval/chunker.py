import hashlib
import re
from dataclasses import dataclass, field
from typing import List, Tuple, Optional


@dataclass
class OutlineItem:
    level: int
    title: str
    char_offset: int


@dataclass
class ChunkResult:
    chunk_index: int
    heading_breadcrumb: str
    content: str
    content_hash: str
    start_char_offset: int
    end_char_offset: int
    token_count: int
    context_prefix: str


@dataclass
class DocumentChunkResult:
    word_count: int
    outline: List[OutlineItem]
    chunks: List[ChunkResult] = field(default_factory=list)


def estimate_token_count(text: str) -> int:
    """Rough estimation of tokens: max(whitespace word count * 1.25, len(text) / 4)."""
    if not text:
        return 0
    words = len(text.split())
    by_char = len(text) / 4.0
    return max(1, int(max(words * 1.25, by_char)))


def compute_sha256(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


class StructuralChunker:
    """Heading-aware and scene-aware structural chunker for manuscripts and documents.

    Splits on headings and horizontal scene breaks, and subdivides long sections
    by paragraph boundaries while preserving section breadcrumbs and character ranges.
    """

    HEADING_REGEX = re.compile(r"^(#{1,6})\s+(.+)$", re.MULTILINE)
    SCENE_BREAK_REGEX = re.compile(r"^(?:---|\*\*\*|\* \* \*|___)\s*$", re.MULTILINE)

    def __init__(self, target_tokens: int = 350, max_tokens: int = 500):
        self.target_tokens = target_tokens
        self.max_tokens = max_tokens

    def chunk_document(
        self, text: str, filename: str = "Document.md", relative_path: str = ""
    ) -> DocumentChunkResult:
        if not text or not text.strip():
            return DocumentChunkResult(word_count=0, outline=[], chunks=[])

        normalized_text = text.replace("\r\n", "\n")
        words = len(normalized_text.split())

        # 1. Detect structural boundaries (headings & scene breaks)
        boundaries: List[Tuple[int, int, str, str]] = []  # (start_offset, end_offset, type, title/level)

        for match in self.HEADING_REGEX.finditer(normalized_text):
            level = len(match.group(1))
            title = match.group(2).strip()
            boundaries.append((match.start(), match.end(), f"h{level}", title))

        for match in self.SCENE_BREAK_REGEX.finditer(normalized_text):
            boundaries.append((match.start(), match.end(), "scene_break", "Scene Break"))

        boundaries.sort(key=lambda b: b[0])

        outline: List[OutlineItem] = [
            OutlineItem(level=int(b[2][1]), title=b[3], char_offset=b[0])
            for b in boundaries
            if b[2].startswith("h")
        ]

        # 2. Slice document into structural sections
        sections: List[Tuple[str, str, int, int]] = []  # (breadcrumb, content, start_char, end_char)
        heading_stack: List[Tuple[int, str]] = []

        if not boundaries:
            sections.append(("", normalized_text, 0, len(normalized_text)))
        else:
            # Preamble before first heading
            if boundaries[0][0] > 0:
                preamble = normalized_text[: boundaries[0][0]]
                if preamble.strip():
                    sections.append(("Preamble", preamble, 0, boundaries[0][0]))

            for i, b in enumerate(boundaries):
                b_start, b_end, b_type, b_title = b
                next_start = boundaries[i + 1][0] if i + 1 < len(boundaries) else len(normalized_text)
                section_content = normalized_text[b_start:next_start]

                if b_type.startswith("h"):
                    level = int(b_type[1])
                    # Pop deeper or equal headings
                    while heading_stack and heading_stack[-1][0] >= level:
                        heading_stack.pop()
                    heading_stack.append((level, b_title))
                elif b_type == "scene_break":
                    # Mark scene break under current heading
                    pass

                breadcrumb = " > ".join(h[1] for h in heading_stack) if heading_stack else "Document"
                if section_content.strip():
                    sections.append((breadcrumb, section_content, b_start, next_start))

        # 3. Subdivide oversized sections into paragraph-aligned chunks
        chunks: List[ChunkResult] = []
        chunk_idx = 0

        for breadcrumb, sec_content, sec_start, sec_end in sections:
            sec_tokens = estimate_token_count(sec_content)

            if sec_tokens <= self.max_tokens:
                c_clean = sec_content.strip()
                if c_clean:
                    prefix = f"[File: {filename} | Section: {breadcrumb or 'Document'}]"
                    chunks.append(
                        ChunkResult(
                            chunk_index=chunk_idx,
                            heading_breadcrumb=breadcrumb,
                            content=c_clean,
                            content_hash=compute_sha256(c_clean),
                            start_char_offset=sec_start,
                            end_char_offset=sec_end,
                            token_count=sec_tokens,
                            context_prefix=prefix,
                        )
                    )
                    chunk_idx += 1
            else:
                # Subdivide by paragraphs
                paragraphs = sec_content.split("\n\n")
                current_para_group: List[str] = []
                current_tokens = 0
                para_start_offset = sec_start

                for para in paragraphs:
                    p_stripped = para.strip()
                    if not p_stripped:
                        continue

                    p_tokens = estimate_token_count(p_stripped)

                    if current_tokens + p_tokens > self.target_tokens and current_para_group:
                        chunk_text = "\n\n".join(current_para_group).strip()
                        c_end = para_start_offset + len(chunk_text)
                        prefix = f"[File: {filename} | Section: {breadcrumb or 'Document'}]"
                        chunks.append(
                            ChunkResult(
                                chunk_index=chunk_idx,
                                heading_breadcrumb=breadcrumb,
                                content=chunk_text,
                                content_hash=compute_sha256(chunk_text),
                                start_char_offset=para_start_offset,
                                end_char_offset=c_end,
                                token_count=current_tokens,
                                context_prefix=prefix,
                            )
                        )
                        chunk_idx += 1
                        para_start_offset = c_end
                        current_para_group = [p_stripped]
                        current_tokens = p_tokens
                    else:
                        current_para_group.append(p_stripped)
                        current_tokens += p_tokens

                if current_para_group:
                    chunk_text = "\n\n".join(current_para_group).strip()
                    prefix = f"[File: {filename} | Section: {breadcrumb or 'Document'}]"
                    chunks.append(
                        ChunkResult(
                            chunk_index=chunk_idx,
                            heading_breadcrumb=breadcrumb,
                            content=chunk_text,
                            content_hash=compute_sha256(chunk_text),
                            start_char_offset=para_start_offset,
                            end_char_offset=sec_end,
                            token_count=current_tokens,
                            context_prefix=prefix,
                        )
                    )
                    chunk_idx += 1

        return DocumentChunkResult(word_count=words, outline=outline, chunks=chunks)
