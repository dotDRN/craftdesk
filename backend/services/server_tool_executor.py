import json
from typing import Any, Dict, List, Optional
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from models.conversation import Conversation
from models.document import DocumentChunk, WorkspaceDocument
from retrieval.fts5_service import fts5_search_service


SERVER_TOOL_NAMES = {
    "search_past_chats",
    "get_document_outline",
    "read_indexed_document",
}

MAX_TOOL_OUTPUT_CHARS = 4000


class ServerToolExecutor:
    """Executes pure SQLite read-only memory/progressive-read tools server-side."""

    @staticmethod
    def is_server_tool(tool_name: str) -> bool:
        return tool_name in SERVER_TOOL_NAMES

    async def execute(
        self,
        *,
        session: Optional[AsyncSession],
        project_id: Optional[str],
        tool_name: str,
        arguments: Dict[str, Any],
        exclude_conversation_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        if session is None or not project_id or not project_id.strip():
            return {"ok": False, "error": "No active indexed project available."}
        clean_pid = project_id.strip()

        if tool_name == "search_past_chats":
            return await self._search_past_chats(
                session=session,
                project_id=clean_pid,
                query=str(arguments.get("query") or ""),
                limit=int(arguments.get("limit") or 4),
                exclude_conversation_id=exclude_conversation_id,
            )
        if tool_name == "get_document_outline":
            return await self._get_document_outline(
                session=session,
                project_id=clean_pid,
                relative_path=str(arguments.get("relative_path") or ""),
            )
        if tool_name == "read_indexed_document":
            return await self._read_indexed_document(
                session=session,
                project_id=clean_pid,
                relative_path=str(arguments.get("relative_path") or ""),
                section_query=arguments.get("section_query"),
                start_chunk=int(arguments.get("start_chunk") or 0),
                limit_chunks=int(arguments.get("limit_chunks") or 4),
            )
        return {"ok": False, "error": f"Unknown server tool: {tool_name}"}

    async def _search_past_chats(
        self,
        *,
        session: AsyncSession,
        project_id: str,
        query: str,
        limit: int,
        exclude_conversation_id: Optional[str],
    ) -> Dict[str, Any]:
        hits = await fts5_search_service.search_messages(
            session=session,
            project_id=project_id,
            query=query,
            exclude_conversation_id=exclude_conversation_id,
            limit=max(1, min(8, limit)),
        )
        if not hits:
            return {"ok": True, "matches": [], "note": "No matching past chat discussions found."}

        conv_ids = list({h.conversation_id for h in hits})
        titles: Dict[str, str] = {}
        if conv_ids:
            c_res = await session.execute(
                select(Conversation.id, Conversation.title).where(
                    Conversation.id.in_(conv_ids),
                    Conversation.project_id == project_id,
                )
            )
            titles = {cid: title for cid, title in c_res.all()}

        formatted: List[Dict[str, Any]] = []
        used_chars = 0
        for h in hits:
            excerpt = h.content.strip()[:700]
            if used_chars + len(excerpt) > MAX_TOOL_OUTPUT_CHARS:
                break
            used_chars += len(excerpt)
            formatted.append(
                {
                    "conversation_title": titles.get(h.conversation_id, "Conversation"),
                    "role": h.role,
                    "content": excerpt,
                    "created_at": h.created_at,
                }
            )
        return {"ok": True, "matches": formatted}

    async def _get_document_outline(
        self,
        *,
        session: AsyncSession,
        project_id: str,
        relative_path: str,
    ) -> Dict[str, Any]:
        doc = await self._resolve_doc(session, project_id, relative_path)
        if doc is None:
            return {"ok": False, "error": f"Indexed document '{relative_path}' not found."}
        try:
            outline = json.loads(doc.outline_json or "[]")
        except Exception:
            outline = []
        chunk_res = await session.execute(
            select(DocumentChunk.chunk_index, DocumentChunk.heading_breadcrumb)
            .where(DocumentChunk.document_id == doc.id)
            .order_by(DocumentChunk.chunk_index.asc())
        )
        chunks_meta = [
            {"chunk_index": ci, "heading": hb} for ci, hb in chunk_res.all()
        ]
        return {
            "ok": True,
            "relative_path": doc.relative_path,
            "word_count": doc.word_count,
            "summary": getattr(doc, "summary_text", "") or "",
            "outline": outline[:60],
            "total_chunks": len(chunks_meta),
            "chunks_map": chunks_meta[:60],
        }

    async def _read_indexed_document(
        self,
        *,
        session: AsyncSession,
        project_id: str,
        relative_path: str,
        section_query: Optional[str],
        start_chunk: int,
        limit_chunks: int,
    ) -> Dict[str, Any]:
        doc = await self._resolve_doc(session, project_id, relative_path)
        if doc is None:
            return {"ok": False, "error": f"Indexed document '{relative_path}' not found."}

        stmt = (
            select(DocumentChunk)
            .where(DocumentChunk.document_id == doc.id)
            .order_by(DocumentChunk.chunk_index.asc())
        )
        all_chunks = list((await session.execute(stmt)).scalars().all())
        if section_query and section_query.strip():
            q_low = section_query.strip().lower()
            filtered = [
                c
                for c in all_chunks
                if q_low in (c.heading_breadcrumb or "").lower()
                or q_low in (c.content or "").lower()
            ]
            if filtered:
                all_chunks = filtered

        sliced = all_chunks[max(0, start_chunk) : max(0, start_chunk) + max(1, min(8, limit_chunks))]
        out_chunks: List[Dict[str, Any]] = []
        used_chars = 0
        for c in sliced:
            body = c.content.strip()
            if used_chars + len(body) > MAX_TOOL_OUTPUT_CHARS and out_chunks:
                break
            clipped = body[: max(200, MAX_TOOL_OUTPUT_CHARS - used_chars)]
            used_chars += len(clipped)
            out_chunks.append(
                {
                    "chunk_index": c.chunk_index,
                    "heading": c.heading_breadcrumb,
                    "content": clipped,
                }
            )
        return {
            "ok": True,
            "relative_path": doc.relative_path,
            "chunks": out_chunks,
            "returned_count": len(out_chunks),
        }

    async def _resolve_doc(
        self, session: AsyncSession, project_id: str, relative_path: str
    ) -> Optional[WorkspaceDocument]:
        clean = relative_path.strip().replace("\\", "/")
        res = await session.execute(
            select(WorkspaceDocument).where(
                WorkspaceDocument.project_id == project_id,
                WorkspaceDocument.relative_path == clean,
            )
        )
        doc = res.scalars().first()
        if doc is not None:
            return doc
        # Fallback match by filename if user/model passed bare filename
        res_all = await session.execute(
            select(WorkspaceDocument).where(WorkspaceDocument.project_id == project_id)
        )
        for cand in res_all.scalars().all():
            if cand.filename.lower() == clean.lower() or cand.relative_path.lower().endswith(f"/{clean.lower()}"):
                return cand
        return None


server_tool_executor = ServerToolExecutor()
