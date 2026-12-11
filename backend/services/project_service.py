import json
import re
import time
import uuid
from typing import Any, Dict, List, Optional
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from models.conversation import Conversation, Message
from models.document import DocumentChunk, WorkspaceDocument
from models.memory import ProjectContextPin, ProjectMemory
from models.project import Project
from retrieval.chunker import StructuralChunker, compute_sha256, estimate_token_count
from retrieval.fts5_service import fts5_search_service, SearchResult
from retrieval.hybrid_retriever import HybridSearchResult, hybrid_retrieval_service
from retrieval.vector_service import (
    EmbedCallback,
    cosine_similarity,
    unpack_f32_vector,
    vector_search_service,
)
from services.runtime_settings_service import get_cached_runtime_settings


_WINDOWS_DRIVE_PREFIX = re.compile(r"^([A-Za-z]):(/|$)")


def normalize_workspace_path(workspace_path: Optional[str]) -> Optional[str]:
    """Normalizes a workspace directory path for canonical project isolation.

    Converts backslashes to forward slashes, trims trailing slashes (while preserving
    Windows drive roots like ``c:/`` or POSIX ``/``), and lowercases Windows drive
    letters so equivalent OS paths map deterministically to the same project.
    """
    if not workspace_path or not workspace_path.strip():
        return None
    cleaned = workspace_path.strip().replace("\\", "/")
    while cleaned.endswith("/") and len(cleaned) > 1:
        if _WINDOWS_DRIVE_PREFIX.match(cleaned) and len(cleaned) == 3:
            break
        cleaned = cleaned[:-1]
    match = _WINDOWS_DRIVE_PREFIX.match(cleaned)
    if match:
        cleaned = match.group(1).lower() + cleaned[1:]
    return cleaned


def _extract_canonical_node_text(node: Dict[str, Any]) -> str:
    if node.get("type") == "text":
        return str(node.get("text", ""))
    children = node.get("children") or []
    parts = [_extract_canonical_node_text(c) for c in children if isinstance(c, dict)]
    if node.get("type") == "list":
        return "\n".join(parts)
    return "".join(parts)


def sanitize_indexable_content(raw: str) -> str:
    """If content is a serialized CanonicalDocument JSON AST, extracts clean plain text."""
    trimmed = raw.strip()
    if trimmed.startswith('{"type":"document"') or trimmed.startswith('{"type": "document"'):
        try:
            parsed = json.loads(trimmed)
            if isinstance(parsed, dict) and parsed.get("type") == "document":
                blocks: List[str] = []
                for el in parsed.get("children") or []:
                    if not isinstance(el, dict):
                        continue
                    text = _extract_canonical_node_text(el)
                    if not text.strip():
                        continue
                    if el.get("type") == "heading" and el.get("level"):
                        lvl = max(1, min(6, int(el["level"])))
                        blocks.append(f"{'#' * lvl} {text}")
                    else:
                        blocks.append(text)
                return "\n\n".join(blocks)
        except Exception:
            pass
    return raw


def generate_heuristic_abstract(clean_content: str, filename: str = "") -> str:
    """Builds a zero-cost 1-2 sentence Tier 0 abstract from first heading + opening prose."""
    text = (clean_content or "").strip()
    if not text:
        return "(empty document)"
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    heading = ""
    prose_lines: List[str] = []
    for ln in lines:
        if ln.startswith("#") and not heading:
            heading = ln.lstrip("#").strip()
        else:
            prose_lines.append(ln)
    body = " ".join(prose_lines).strip()
    # Grab up to 2 sentences
    sentences = re.split(r"(?<=[.!?])\s+", body) if body else []
    snippet = " ".join(sentences[:2]).strip()
    if heading and snippet:
        combined = f"{heading} — {snippet}"
    elif heading:
        combined = heading
    else:
        combined = snippet or " ".join(lines[:2])
    combined = " ".join(combined.split())
    if len(combined) > 220:
        combined = combined[:217].rstrip() + "..."
    return combined


ALWAYS_ON_MEMORY_CATEGORIES = {"style_preference", "constraint"}


class ProjectService:
    def __init__(self):
        self.chunker = StructuralChunker(target_tokens=350, max_tokens=500)

    async def resolve_or_create_project(
        self,
        session: AsyncSession,
        name: str,
        root_folder_name: str,
        workspace_path: Optional[str] = None,
        system_instructions: str = "",
    ) -> Project:
        now_ms = int(time.time() * 1000)
        clean_path = normalize_workspace_path(workspace_path)

        # 1. When workspace_path is present, match STRICTLY by canonical workspace_path
        #    so two distinct folders with the same basename never share a project or memory.
        if clean_path:
            res = await session.execute(
                select(Project).where(Project.workspace_path == clean_path)
            )
            proj = res.scalars().first()
            if not proj:
                # Backward-compatible lookup for legacy rows saved with uppercase drive letter
                res_all = await session.execute(
                    select(Project).where(Project.workspace_path.is_not(None))
                )
                for candidate in res_all.scalars().all():
                    if normalize_workspace_path(candidate.workspace_path) == clean_path:
                        candidate.workspace_path = clean_path
                        proj = candidate
                        break
            if proj:
                proj.updated_at = now_ms
                await session.commit()
                await session.refresh(proj)
                return proj

            new_proj = Project(
                id=str(uuid.uuid4()),
                name=name,
                root_folder_name=root_folder_name,
                workspace_path=clean_path,
                system_instructions=system_instructions,
                created_at=now_ms,
                updated_at=now_ms,
            )
            session.add(new_proj)
            await session.commit()
            await session.refresh(new_proj)
            return new_proj

        # 2. Browser / handle-only mode (workspace_path is None): match only browser-scoped projects
        res = await session.execute(
            select(Project).where(
                Project.workspace_path.is_(None),
                Project.name == name,
                Project.root_folder_name == root_folder_name,
            )
        )
        proj = res.scalars().first()
        if proj:
            proj.updated_at = now_ms
            await session.commit()
            await session.refresh(proj)
            return proj

        # 3. Create new browser-scoped Project
        new_proj = Project(
            id=str(uuid.uuid4()),
            name=name,
            root_folder_name=root_folder_name,
            workspace_path=None,
            system_instructions=system_instructions,
            created_at=now_ms,
            updated_at=now_ms,
        )
        session.add(new_proj)
        await session.commit()
        await session.refresh(new_proj)
        return new_proj

    async def get_project(self, session: AsyncSession, project_id: str) -> Optional[Project]:
        res = await session.execute(select(Project).where(Project.id == project_id))
        return res.scalars().first()

    async def list_projects(self, session: AsyncSession) -> List[Dict[str, Any]]:
        """Lists all projects ordered by most recently updated with isolated counts."""
        res = await session.execute(select(Project).order_by(Project.updated_at.desc()))
        projects = list(res.scalars().all())
        if not projects:
            return []

        doc_counts_res = await session.execute(
            select(WorkspaceDocument.project_id, func.count(WorkspaceDocument.id)).group_by(
                WorkspaceDocument.project_id
            )
        )
        doc_counts = {pid: int(cnt) for pid, cnt in doc_counts_res.all()}

        mem_counts_res = await session.execute(
            select(ProjectMemory.project_id, func.count(ProjectMemory.id))
            .where(ProjectMemory.status == "active")
            .group_by(ProjectMemory.project_id)
        )
        mem_counts = {pid: int(cnt) for pid, cnt in mem_counts_res.all()}

        conv_counts_res = await session.execute(
            select(Conversation.project_id, func.count(Conversation.id))
            .where(Conversation.project_id.is_not(None))
            .group_by(Conversation.project_id)
        )
        conv_counts = {pid: int(cnt) for pid, cnt in conv_counts_res.all()}

        return [
            {
                "id": p.id,
                "name": p.name,
                "root_folder_name": p.root_folder_name,
                "workspace_path": p.workspace_path,
                "system_instructions": p.system_instructions,
                "created_at": p.created_at,
                "updated_at": p.updated_at,
                "document_count": doc_counts.get(p.id, 0),
                "memory_count": mem_counts.get(p.id, 0),
                "conversation_count": conv_counts.get(p.id, 0),
            }
            for p in projects
        ]

    async def delete_project(self, session: AsyncSession, project_id: str) -> bool:
        """Deletes a project and all isolated documents, chunks, memories, pins, and conversations."""
        proj = await self.get_project(session, project_id)
        if not proj:
            return False

        await session.execute(delete(Message).where(Message.project_id == project_id))
        await session.execute(
            delete(Conversation).where(Conversation.project_id == project_id)
        )
        await session.delete(proj)
        await session.commit()
        vector_search_service.invalidate_project_cache(project_id)
        return True

    async def touch_project(self, session: AsyncSession, project_id: str) -> None:
        proj = await self.get_project(session, project_id)
        if proj:
            proj.updated_at = int(time.time() * 1000)
            await session.commit()

    async def check_manifest(
        self,
        session: AsyncSession,
        project_id: str,
        file_manifest: List[Dict[str, Any]],
        delete_missing: bool = False,
    ) -> Dict[str, Any]:
        """Compares frontend file manifest against SQLite workspace_documents table.

        Returns files that need indexing (new or modified) and files deleted from disk.
        """
        res = await session.execute(
            select(WorkspaceDocument).where(WorkspaceDocument.project_id == project_id)
        )
        indexed_docs = {d.relative_path: d for d in res.scalars().all()}

        incoming_paths = set()
        stale_or_missing_paths: List[str] = []
        up_to_date_count = 0

        for item in file_manifest:
            rel_path = item.get("relative_path")
            if not rel_path:
                continue
            incoming_paths.add(rel_path)
            last_mod = item.get("last_modified_ms", 0)
            c_hash = item.get("content_hash")

            existing = indexed_docs.get(rel_path)
            if not existing:
                stale_or_missing_paths.append(rel_path)
            elif (
                existing.last_modified_ms < last_mod
                or (c_hash and existing.content_hash != c_hash)
            ):
                stale_or_missing_paths.append(rel_path)
            else:
                up_to_date_count += 1

        # Documents in SQLite that no longer exist in the workspace folder
        deleted_paths = []
        if delete_missing:
            deleted_paths = [
                path for path in indexed_docs.keys() if path not in incoming_paths
            ]
            if deleted_paths:
                await session.execute(
                    delete(WorkspaceDocument).where(
                        WorkspaceDocument.project_id == project_id,
                        WorkspaceDocument.relative_path.in_(deleted_paths),
                    )
                )
                await session.execute(
                    delete(ProjectContextPin).where(
                        ProjectContextPin.project_id == project_id,
                        ProjectContextPin.is_external.is_(False),
                        ProjectContextPin.relative_path.in_(deleted_paths),
                    )
                )
                await session.commit()
                vector_search_service.invalidate_project_cache(project_id)

        return {
            "stale_or_missing_paths": stale_or_missing_paths,
            "up_to_date_count": up_to_date_count,
            "deleted_paths": deleted_paths,
        }

    async def sync_document(
        self,
        session: AsyncSession,
        project_id: str,
        relative_path: str,
        filename: str,
        format_ext: str,
        content: str,
        last_modified_ms: Optional[int] = None,
    ) -> Dict[str, Any]:
        """Chunks and indexes a document into workspace_documents, document_chunks,

        and chunks_fts.
        """
        now_ms = int(time.time() * 1000)
        mtime = last_modified_ms if last_modified_ms is not None else now_ms
        clean_content = sanitize_indexable_content(content)
        content_hash = compute_sha256(clean_content)

        # 1. Check if WorkspaceDocument already exists for hash-gate short-circuit
        res = await session.execute(
            select(WorkspaceDocument).where(
                WorkspaceDocument.project_id == project_id,
                WorkspaceDocument.relative_path == relative_path,
            )
        )
        doc = res.scalars().first()

        if doc is not None and doc.content_hash == content_hash:
            updated_meta = False
            if mtime > (doc.last_modified_ms or 0):
                doc.last_modified_ms = mtime
                updated_meta = True
            if not (doc.summary_text or "").strip():
                doc.summary_text = generate_heuristic_abstract(clean_content, filename)
                updated_meta = True
            if updated_meta:
                await session.commit()
            cnt_res = await session.execute(
                select(func.count(DocumentChunk.id)).where(
                    DocumentChunk.document_id == doc.id
                )
            )
            existing_chunks = int(cnt_res.scalar() or 0)
            return {
                "success": True,
                "document_id": doc.id,
                "chunk_count": existing_chunks,
                "word_count": doc.word_count,
                "changed": False,
            }

        # 2. Run StructuralChunker only when content changed
        cfg = get_cached_runtime_settings()
        active_chunker = StructuralChunker(
            target_tokens=cfg.chunk_target_tokens,
            max_tokens=cfg.chunk_max_tokens,
        )
        chunk_res = active_chunker.chunk_document(
            text=clean_content, filename=filename, relative_path=relative_path
        )
        outline_json = json.dumps([vars(o) for o in chunk_res.outline])
        heuristic_summary = generate_heuristic_abstract(clean_content, filename)

        if doc is None:
            doc = WorkspaceDocument(
                id=str(uuid.uuid4()),
                project_id=project_id,
                relative_path=relative_path,
                filename=filename,
                format_ext=format_ext,
                content_hash=content_hash,
                last_modified_ms=mtime,
                word_count=chunk_res.word_count,
                outline_json=outline_json,
                summary_text=heuristic_summary,
                summary_hash="",
                indexed_at=now_ms,
            )
            session.add(doc)
            await session.flush()
        else:
            doc.filename = filename
            doc.format_ext = format_ext
            doc.content_hash = content_hash
            doc.last_modified_ms = mtime
            doc.word_count = chunk_res.word_count
            doc.outline_json = outline_json
            doc.summary_text = heuristic_summary
            doc.summary_hash = ""
            doc.indexed_at = now_ms
            # Delete old chunks (FTS5 trigger automatically synchronizes delete)
            await session.execute(
                delete(DocumentChunk).where(DocumentChunk.document_id == doc.id)
            )
            await session.flush()

        # 3. Insert new DocumentChunks (FTS5 trigger automatically synchronizes insert)
        for chunk in chunk_res.chunks:
            breadcrumb = (
                filename
                if chunk.heading_breadcrumb == "Document"
                else f"{filename} > {chunk.heading_breadcrumb}"
            )
            c_row = DocumentChunk(
                project_id=project_id,
                document_id=doc.id,
                chunk_index=chunk.chunk_index,
                heading_breadcrumb=breadcrumb,
                content=chunk.content,
                content_hash=chunk.content_hash,
                start_char_offset=chunk.start_char_offset,
                end_char_offset=chunk.end_char_offset,
                token_count=chunk.token_count,
            )
            session.add(c_row)

        await session.commit()
        vector_search_service.invalidate_project_cache(project_id)
        return {
            "success": True,
            "document_id": doc.id,
            "chunk_count": len(chunk_res.chunks),
            "word_count": chunk_res.word_count,
            "changed": True,
        }

    async def build_project_manifest(
        self,
        session: AsyncSession,
        project_id: str,
        max_tokens: int = 1200,
    ) -> str:
        """Builds a prefix-stable Tier 0 Project Manifest with per-file abstracts capped at max_tokens."""
        if not project_id or not project_id.strip():
            return ""
        res = await session.execute(
            select(WorkspaceDocument)
            .where(WorkspaceDocument.project_id == project_id.strip())
            .order_by(WorkspaceDocument.relative_path.asc())
        )
        docs = list(res.scalars().all())
        if not docs:
            return ""

        lines: List[str] = []
        used = 0
        for d in docs:
            abstract = (d.summary_text or "").strip()
            if abstract:
                line = f"- {d.relative_path} ({d.word_count} words): {abstract}"
            else:
                line = f"- {d.relative_path} ({d.word_count} words)"
            cost = estimate_token_count(line) + 1
            if used + cost > max_tokens:
                compact = f"- {d.relative_path} ({d.word_count} words)"
                compact_cost = estimate_token_count(compact) + 1
                if used + compact_cost <= max_tokens:
                    lines.append(compact)
                    used += compact_cost
                else:
                    remaining_count = len(docs) - len(lines)
                    if remaining_count > 0:
                        lines.append(f"... ({remaining_count} more workspace files)")
                    break
            else:
                lines.append(line)
                used += cost
        return "\n".join(lines)

    async def delete_document(
        self, session: AsyncSession, project_id: str, relative_path: str
    ) -> bool:
        res = await session.execute(
            select(WorkspaceDocument).where(
                WorkspaceDocument.project_id == project_id,
                WorkspaceDocument.relative_path == relative_path,
            )
        )
        doc = res.scalars().first()
        if not doc:
            return False

        await session.delete(doc)
        await session.execute(
            delete(ProjectContextPin).where(
                ProjectContextPin.project_id == project_id,
                ProjectContextPin.is_external.is_(False),
                ProjectContextPin.relative_path == relative_path,
            )
        )
        await session.commit()
        vector_search_service.invalidate_project_cache(project_id)
        return True

    async def embed_project_chunks(
        self,
        session: AsyncSession,
        project_id: str,
        embed_fn: EmbedCallback,
        model_name: str = "nomic-embed-text",
    ) -> int:
        return await vector_search_service.embed_project_chunks(
            session=session,
            project_id=project_id,
            embed_fn=embed_fn,
            model_name=model_name,
        )

    async def upsert_memory(
        self,
        session: AsyncSession,
        project_id: str,
        category: str,
        subject: str,
        content: str,
        authority: str = "user_confirmed",
        priority: Optional[str] = None,
        source_type: str = "manual",
        source_id: Optional[str] = None,
        source_quote: Optional[str] = None,
    ) -> ProjectMemory:
        now_ms = int(time.time() * 1000)
        norm_category = (category or "lore").strip().lower() or "lore"
        clean_subject = " ".join((subject or "").split()).strip()
        resolved_priority = (
            priority
            if priority in ("always_on", "retrievable")
            else ("always_on" if norm_category in ALWAYS_ON_MEMORY_CATEGORIES else "retrievable")
        )
        mem_hash = compute_sha256(f"{norm_category}|{clean_subject.lower()}|{content.strip()}")
        res = await session.execute(
            select(ProjectMemory).where(
                ProjectMemory.project_id == project_id,
                func.lower(ProjectMemory.category) == norm_category,
                func.lower(ProjectMemory.subject) == clean_subject.lower(),
                ProjectMemory.status == "active",
            )
        )
        existing = res.scalars().first()
        supersedes_id: Optional[str] = None
        if existing:
            if existing.content.strip() == content.strip():
                existing.category = norm_category
                existing.subject = clean_subject
                existing.authority = authority
                existing.priority = resolved_priority
                existing.source_type = source_type
                if not existing.content_hash:
                    existing.content_hash = mem_hash
                existing.updated_at = now_ms
                await session.commit()
                await session.refresh(existing)
                vector_search_service.invalidate_project_cache(project_id)
                return existing
            # Mark previous canon rule as superseded, clear stale embedding, and preserve lineage
            existing.status = "superseded"
            existing.embedding_blob = None
            existing.embedding_model = None
            existing.updated_at = now_ms
            supersedes_id = existing.id
            await session.flush()

        mem = ProjectMemory(
            id=str(uuid.uuid4()),
            project_id=project_id,
            category=norm_category,
            subject=clean_subject,
            content=content,
            authority=authority,
            priority=resolved_priority,
            status="active",
            content_hash=mem_hash,
            source_type=source_type,
            source_id=source_id,
            source_quote=source_quote,
            supersedes_id=supersedes_id,
            created_at=now_ms,
            updated_at=now_ms,
        )
        session.add(mem)
        await session.commit()
        await session.refresh(mem)
        vector_search_service.invalidate_project_cache(project_id)
        return mem

    async def update_memory(
        self,
        session: AsyncSession,
        project_id: str,
        memory_id: str,
        *,
        content: Optional[str] = None,
        priority: Optional[str] = None,
        status: Optional[str] = None,
        authority: Optional[str] = None,
    ) -> Optional[ProjectMemory]:
        res = await session.execute(
            select(ProjectMemory).where(
                ProjectMemory.project_id == project_id,
                ProjectMemory.id == memory_id,
            )
        )
        mem = res.scalars().first()
        if not mem:
            return None

        if content is not None and content.strip() and content.strip() != mem.content.strip():
            mem.content = content.strip()
            mem.content_hash = compute_sha256(
                f"{mem.category.lower()}|{mem.subject.lower()}|{mem.content}"
            )
            mem.embedding_blob = None
            mem.embedding_model = None
        if priority in ("always_on", "retrievable"):
            mem.priority = priority
        if status in ("active", "superseded", "rejected"):
            mem.status = status
            if status != "active":
                mem.embedding_blob = None
                mem.embedding_model = None
        if authority in ("user_confirmed", "ai_proposed", "ephemeral_brainstorm"):
            mem.authority = authority

        mem.updated_at = int(time.time() * 1000)
        await session.commit()
        await session.refresh(mem)
        vector_search_service.invalidate_project_cache(project_id)
        return mem

    async def delete_memory(
        self, session: AsyncSession, project_id: str, memory_id: str
    ) -> bool:
        res = await session.execute(
            select(ProjectMemory).where(
                ProjectMemory.project_id == project_id,
                ProjectMemory.id == memory_id,
            )
        )
        mem = res.scalars().first()
        if not mem:
            return False
        await session.delete(mem)
        await session.commit()
        vector_search_service.invalidate_project_cache(project_id)
        return True

    async def list_memories(
        self,
        session: AsyncSession,
        project_id: str,
        include_inactive: bool = False,
    ) -> List[ProjectMemory]:
        stmt = select(ProjectMemory).where(ProjectMemory.project_id == project_id)
        if not include_inactive:
            stmt = stmt.where(ProjectMemory.status == "active")
        stmt = stmt.order_by(ProjectMemory.updated_at.desc())
        res = await session.execute(stmt)
        return list(res.scalars().all())

    @staticmethod
    def detect_memory_conflicts(memories: List[ProjectMemory]) -> Dict[str, List[str]]:
        """Detects potentially conflicting active memories in the same category."""
        active = [m for m in memories if m.status == "active"]
        conflicts: Dict[str, List[str]] = {}
        if len(active) < 2:
            return conflicts

        def _subject_tokens(subj: str) -> set[str]:
            return {
                tok
                for tok in re.findall(r"[a-z0-9]+", (subj or "").lower())
                if len(tok) >= 3
            }

        unpacked_vecs: Dict[str, Any] = {}
        for m in active:
            if m.embedding_blob:
                unpacked_vecs[m.id] = unpack_f32_vector(m.embedding_blob)

        for i in range(len(active)):
            m1 = active[i]
            cat1 = (m1.category or "").strip().lower()
            t1 = _subject_tokens(m1.subject)
            for j in range(i + 1, len(active)):
                m2 = active[j]
                if (m2.category or "").strip().lower() != cat1:
                    continue
                if m1.content.strip() == m2.content.strip():
                    continue
                t2 = _subject_tokens(m2.subject)
                subject_overlap = bool(t1 and t2 and (t1 & t2))
                exact_ci_subject = m1.subject.strip().lower() == m2.subject.strip().lower()
                high_vec_sim = False
                if m1.id in unpacked_vecs and m2.id in unpacked_vecs:
                    high_vec_sim = (
                        cosine_similarity(unpacked_vecs[m1.id], unpacked_vecs[m2.id]) >= 0.82
                    )
                if exact_ci_subject or subject_overlap or high_vec_sim:
                    conflicts.setdefault(m1.id, []).append(m2.id)
                    conflicts.setdefault(m2.id, []).append(m1.id)

        return conflicts

    async def upsert_pin(
        self,
        session: AsyncSession,
        project_id: str,
        relative_path: str,
        is_external: bool = False,
        external_content: Optional[str] = None,
    ) -> ProjectContextPin:
        res = await session.execute(
            select(ProjectContextPin).where(
                ProjectContextPin.project_id == project_id,
                ProjectContextPin.relative_path == relative_path,
            )
        )
        existing = res.scalars().first()
        if existing:
            existing.is_external = is_external
            existing.external_content = external_content
            await session.commit()
            await session.refresh(existing)
            return existing

        pin = ProjectContextPin(
            id=str(uuid.uuid4()),
            project_id=project_id,
            relative_path=relative_path,
            is_external=is_external,
            external_content=external_content,
            created_at=int(time.time() * 1000),
        )
        session.add(pin)
        await session.commit()
        await session.refresh(pin)
        return pin

    async def list_pins(
        self, session: AsyncSession, project_id: str
    ) -> List[ProjectContextPin]:
        res = await session.execute(
            select(ProjectContextPin)
            .where(ProjectContextPin.project_id == project_id)
            .order_by(ProjectContextPin.created_at.asc())
        )
        return list(res.scalars().all())

    async def delete_pin(
        self, session: AsyncSession, project_id: str, relative_path: str
    ) -> bool:
        res = await session.execute(
            select(ProjectContextPin).where(
                ProjectContextPin.project_id == project_id,
                ProjectContextPin.relative_path == relative_path,
            )
        )
        pin = res.scalars().first()
        if not pin:
            return False
        await session.delete(pin)
        await session.commit()
        return True

    async def retrieve_context(
        self,
        session: AsyncSession,
        project_id: str,
        query: str,
        top_k: Optional[int] = None,
        active_doc_path: Optional[str] = None,
        active_range: Optional[tuple[int, int]] = None,
        embed_fn: Optional[EmbedCallback] = None,
    ) -> HybridSearchResult:
        effective_top_k = (
            top_k if top_k is not None else get_cached_runtime_settings().retrieval_default_top_k
        )
        return await hybrid_retrieval_service.retrieve(
            session=session,
            project_id=project_id,
            query=query,
            top_k=effective_top_k,
            active_doc_path=active_doc_path,
            active_range=active_range,
            embed_fn=embed_fn,
        )


project_service = ProjectService()
