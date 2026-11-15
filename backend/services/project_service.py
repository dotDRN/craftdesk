import json
import time
import uuid
from typing import Any, Dict, List, Optional
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession
from models.document import DocumentChunk, WorkspaceDocument
from models.memory import ProjectContextPin, ProjectMemory
from models.project import Project
from retrieval.chunker import StructuralChunker, compute_sha256
from retrieval.fts5_service import fts5_search_service, SearchResult
from retrieval.hybrid_retriever import HybridSearchResult, hybrid_retrieval_service
from retrieval.vector_service import EmbedCallback, vector_search_service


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
        # 1. Search by workspace_path if present
        if workspace_path and workspace_path.strip():
            clean_path = workspace_path.replace("\\", "/").rstrip("/")
            res = await session.execute(
                select(Project).where(Project.workspace_path == clean_path)
            )
            proj = res.scalars().first()
            if proj:
                return proj

        # 2. Search by name and root_folder_name
        res = await session.execute(
            select(Project).where(
                Project.name == name, Project.root_folder_name == root_folder_name
            )
        )
        proj = res.scalars().first()
        if proj:
            if workspace_path and not proj.workspace_path:
                proj.workspace_path = workspace_path.replace("\\", "/").rstrip("/")
                await session.commit()
            return proj

        # 3. Create new Project
        new_proj = Project(
            id=str(uuid.uuid4()),
            name=name,
            root_folder_name=root_folder_name,
            workspace_path=workspace_path.replace("\\", "/").rstrip("/") if workspace_path else None,
            system_instructions=system_instructions,
            created_at=int(time.time() * 1000),
            updated_at=int(time.time() * 1000),
        )
        session.add(new_proj)
        await session.commit()
        await session.refresh(new_proj)
        return new_proj

    async def get_project(self, session: AsyncSession, project_id: str) -> Optional[Project]:
        res = await session.execute(select(Project).where(Project.id == project_id))
        return res.scalars().first()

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
                await session.commit()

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

        # 1. Run StructuralChunker
        chunk_res = self.chunker.chunk_document(
            text=clean_content, filename=filename, relative_path=relative_path
        )
        outline_json = json.dumps([vars(o) for o in chunk_res.outline])

        # 2. Check if WorkspaceDocument already exists
        res = await session.execute(
            select(WorkspaceDocument).where(
                WorkspaceDocument.project_id == project_id,
                WorkspaceDocument.relative_path == relative_path,
            )
        )
        doc = res.scalars().first()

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
        return {
            "success": True,
            "document_id": doc.id,
            "chunk_count": len(chunk_res.chunks),
            "word_count": chunk_res.word_count,
        }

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
        await session.commit()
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
        source_type: str = "manual",
        source_id: Optional[str] = None,
        source_quote: Optional[str] = None,
    ) -> ProjectMemory:
        now_ms = int(time.time() * 1000)
        res = await session.execute(
            select(ProjectMemory).where(
                ProjectMemory.project_id == project_id,
                ProjectMemory.category == category,
                ProjectMemory.subject == subject,
                ProjectMemory.status == "active",
            )
        )
        existing = res.scalars().first()
        supersedes_id: Optional[str] = None
        if existing:
            if existing.content.strip() == content.strip():
                existing.authority = authority
                existing.source_type = source_type
                existing.updated_at = now_ms
                await session.commit()
                await session.refresh(existing)
                return existing
            # Mark previous canon rule as superseded and preserve lineage
            existing.status = "superseded"
            existing.updated_at = now_ms
            supersedes_id = existing.id
            await session.flush()

        mem = ProjectMemory(
            id=str(uuid.uuid4()),
            project_id=project_id,
            category=category,
            subject=subject,
            content=content,
            authority=authority,
            status="active",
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
        return True

    async def list_memories(
        self, session: AsyncSession, project_id: str
    ) -> List[ProjectMemory]:
        res = await session.execute(
            select(ProjectMemory)
            .where(
                ProjectMemory.project_id == project_id,
                ProjectMemory.status == "active",
            )
            .order_by(ProjectMemory.updated_at.desc())
        )
        return list(res.scalars().all())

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
        top_k: int = 8,
        active_doc_path: Optional[str] = None,
        active_range: Optional[tuple[int, int]] = None,
        embed_fn: Optional[EmbedCallback] = None,
    ) -> HybridSearchResult:
        return await hybrid_retrieval_service.retrieve(
            session=session,
            project_id=project_id,
            query=query,
            top_k=top_k,
            active_doc_path=active_doc_path,
            active_range=active_range,
            embed_fn=embed_fn,
        )


project_service = ProjectService()
