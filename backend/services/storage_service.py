import logging
import os
import time
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Set
from sqlalchemy import delete, func, select, text, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from database.database import AIProvider
from models.conversation import Conversation, Message
from models.document import DocumentChunk, WorkspaceDocument
from models.memory import ProjectContextPin, ProjectMemory
from models.project import Project
from models.usage import AIUsageLog
from retrieval.chunker import estimate_token_count
from retrieval.vector_service import vector_search_service
from services.project_service import project_service
from services.runtime_settings_service import get_cached_runtime_settings

logger = logging.getLogger(__name__)

VALID_CLEAR_TARGETS = {
    "conversations",
    "old_conversations",
    "rolling_summaries",
    "memories_all",
    "memories_superseded",
    "pins_all",
    "pins_orphaned",
    "embeddings_only",
    "search_index",
    "system_instructions",
    "refresh_ai_brain",
}


def _resolve_async_engine(session: AsyncSession) -> Optional[AsyncEngine]:
    bind = getattr(session, "bind", None)
    if bind is None:
        return None
    if isinstance(bind, AsyncEngine):
        return bind
    engine = getattr(bind, "engine", None)
    if isinstance(engine, AsyncEngine):
        return engine
    return None


def _resolve_sqlite_file(session_or_engine: Any) -> Optional[Path]:
    engine = (
        session_or_engine
        if isinstance(session_or_engine, AsyncEngine)
        else _resolve_async_engine(session_or_engine)
    )
    if engine is None:
        return None
    db_name = getattr(engine.url, "database", None)
    if not db_name or db_name == ":memory:":
        return None
    return Path(db_name).expanduser().resolve()


def _measure_sqlite_files(db_path: Optional[Path]) -> Dict[str, Any]:
    if db_path is None:
        return {
            "db_bytes": 0,
            "wal_bytes": 0,
            "shm_bytes": 0,
            "total_bytes": 0,
            "is_in_memory": True,
        }

    def _safe_size(p: Path) -> int:
        try:
            return os.path.getsize(p) if p.is_file() else 0
        except OSError:
            return 0

    db_bytes = _safe_size(db_path)
    wal_bytes = _safe_size(Path(str(db_path) + "-wal"))
    shm_bytes = _safe_size(Path(str(db_path) + "-shm"))
    return {
        "db_bytes": db_bytes,
        "wal_bytes": wal_bytes,
        "shm_bytes": shm_bytes,
        "total_bytes": db_bytes + wal_bytes + shm_bytes,
        "is_in_memory": False,
    }


async def _optimize_fts_tables(conn: Any) -> None:
    for table in ("chunks_fts", "messages_fts", "memories_fts"):
        try:
            await conn.execute(text(f"INSERT INTO {table}({table}) VALUES('optimize')"))
        except Exception:
            pass


async def compact_database(session: AsyncSession) -> Dict[str, Any]:
    """Optimizes FTS5 indexes, checkpoints WAL, and runs SQLite VACUUM outside any transaction."""
    async_engine = _resolve_async_engine(session)
    db_path = _resolve_sqlite_file(async_engine)
    before = _measure_sqlite_files(db_path)

    if async_engine is None:
        return {
            "bytes_before": before["total_bytes"],
            "bytes_after": before["total_bytes"],
            "reclaimed_bytes": 0,
            "skipped_in_memory": True,
        }

    if db_path is None:
        async with async_engine.connect() as conn:
            await _optimize_fts_tables(conn)
            await conn.commit()
        return {
            "bytes_before": 0,
            "bytes_after": 0,
            "reclaimed_bytes": 0,
            "skipped_in_memory": True,
        }

    # Commit any pending session transaction before running VACUUM
    if session.in_transaction():
        await session.commit()

    async with async_engine.connect() as raw_conn:
        autocommit_conn = await raw_conn.execution_options(isolation_level="AUTOCOMMIT")
        await _optimize_fts_tables(autocommit_conn)
        try:
            await autocommit_conn.execute(text("PRAGMA wal_checkpoint(TRUNCATE)"))
        except Exception as exc:
            logger.debug("WAL checkpoint skipped: %s", exc)
        await autocommit_conn.execute(text("VACUUM"))

    after = _measure_sqlite_files(db_path)
    reclaimed = max(0, before["total_bytes"] - after["total_bytes"])
    return {
        "bytes_before": before["total_bytes"],
        "bytes_after": after["total_bytes"],
        "reclaimed_bytes": reclaimed,
        "skipped_in_memory": False,
    }


async def prune_usage_logs(
    session: AsyncSession,
    older_than_days: Optional[int] = None,
) -> int:
    """Deletes aged (or all, when older_than_days is None/0) AI usage logs."""
    stmt = delete(AIUsageLog)
    if older_than_days is not None and older_than_days > 0:
        cutoff_sec = time.time() - (older_than_days * 86_400)
        stmt = stmt.where(AIUsageLog.created_at < cutoff_sec)
    res = await session.execute(stmt)
    await session.commit()
    return int(res.rowcount or 0)


async def _get_active_context_window(session: AsyncSession) -> int:
    default_ctx = get_cached_runtime_settings().default_model_context_window or 12288
    try:
        res = await session.execute(
            select(AIProvider.context_window).where(AIProvider.is_active.is_(True))
        )
        val = res.scalars().first()
        if val and int(val) > 0:
            return int(val)
    except Exception:
        pass
    return int(default_ctx)


async def get_storage_overview(session: AsyncSession) -> Dict[str, Any]:
    """Returns database disk footprint, global counts, and per-project storage summaries."""
    db_metrics = _measure_sqlite_files(_resolve_sqlite_file(session))

    proj_rows = (
        await session.execute(select(Project).order_by(Project.updated_at.desc()))
    ).scalars().all()

    doc_stats = {
        r[0]: (int(r[1] or 0), int(r[2] or 0))
        for r in (
            await session.execute(
                select(
                    WorkspaceDocument.project_id,
                    func.count(WorkspaceDocument.id),
                    func.coalesce(func.sum(func.length(WorkspaceDocument.summary_text)), 0),
                ).group_by(WorkspaceDocument.project_id)
            )
        ).all()
    }
    chunk_stats = {
        r[0]: (int(r[1] or 0), int(r[2] or 0), int(r[3] or 0))
        for r in (
            await session.execute(
                select(
                    DocumentChunk.project_id,
                    func.count(DocumentChunk.id),
                    func.coalesce(func.sum(func.length(DocumentChunk.content)), 0),
                    func.coalesce(func.sum(func.length(DocumentChunk.embedding_blob)), 0),
                ).group_by(DocumentChunk.project_id)
            )
        ).all()
    }
    conv_counts = {
        r[0]: (int(r[1] or 0), int(r[2] or 0))
        for r in (
            await session.execute(
                select(
                    Conversation.project_id,
                    func.count(Conversation.id),
                    func.coalesce(func.sum(func.length(Conversation.rolling_summary)), 0),
                )
                .where(Conversation.project_id.is_not(None))
                .group_by(Conversation.project_id)
            )
        ).all()
    }
    msg_stats = {
        r[0]: (int(r[1] or 0), int(r[2] or 0))
        for r in (
            await session.execute(
                select(
                    Message.project_id,
                    func.count(Message.id),
                    func.coalesce(func.sum(func.length(Message.content)), 0),
                )
                .where(Message.project_id.is_not(None))
                .group_by(Message.project_id)
            )
        ).all()
    }
    mem_stats = {
        r[0]: (int(r[1] or 0), int(r[2] or 0), int(r[3] or 0))
        for r in (
            await session.execute(
                select(
                    ProjectMemory.project_id,
                    func.count(ProjectMemory.id),
                    func.coalesce(func.sum(func.length(ProjectMemory.content)), 0),
                    func.coalesce(func.sum(func.length(ProjectMemory.embedding_blob)), 0),
                ).group_by(ProjectMemory.project_id)
            )
        ).all()
    }
    pin_stats = {
        r[0]: (int(r[1] or 0), int(r[2] or 0))
        for r in (
            await session.execute(
                select(
                    ProjectContextPin.project_id,
                    func.count(ProjectContextPin.id),
                    func.coalesce(func.sum(func.length(ProjectContextPin.external_content)), 0),
                ).group_by(ProjectContextPin.project_id)
            )
        ).all()
    }

    projects_payload: List[Dict[str, Any]] = []
    for p in proj_rows:
        d_cnt, d_sum_bytes = doc_stats.get(p.id, (0, 0))
        c_cnt, c_text_bytes, c_vec_bytes = chunk_stats.get(p.id, (0, 0, 0))
        cv_cnt, cv_sum_bytes = conv_counts.get(p.id, (0, 0))
        m_cnt, m_bytes = msg_stats.get(p.id, (0, 0))
        mem_cnt, mem_text_bytes, mem_vec_bytes = mem_stats.get(p.id, (0, 0, 0))
        pin_cnt, pin_bytes = pin_stats.get(p.id, (0, 0))
        est_bytes = (
            d_sum_bytes
            + c_text_bytes
            + c_vec_bytes
            + cv_sum_bytes
            + m_bytes
            + mem_text_bytes
            + mem_vec_bytes
            + pin_bytes
            + len((p.system_instructions or "").encode("utf-8"))
        )
        projects_payload.append(
            {
                "id": p.id,
                "name": p.name,
                "root_folder_name": p.root_folder_name,
                "workspace_path": p.workspace_path,
                "created_at": p.created_at,
                "updated_at": p.updated_at,
                "document_count": d_cnt,
                "chunk_count": c_cnt,
                "conversation_count": cv_cnt,
                "message_count": m_cnt,
                "memory_count": mem_cnt,
                "pin_count": pin_cnt,
                "estimated_bytes": est_bytes,
            }
        )

    total_usage_logs = int(
        (await session.execute(select(func.count(AIUsageLog.id)))).scalar() or 0
    )
    total_providers = int(
        (await session.execute(select(func.count(AIProvider.id)))).scalar() or 0
    )

    return {
        "database": db_metrics,
        "global_counts": {
            "projects": len(projects_payload),
            "conversations": sum(p["conversation_count"] for p in projects_payload),
            "messages": sum(p["message_count"] for p in projects_payload),
            "memories": sum(p["memory_count"] for p in projects_payload),
            "pins": sum(p["pin_count"] for p in projects_payload),
            "documents": sum(p["document_count"] for p in projects_payload),
            "chunks": sum(p["chunk_count"] for p in projects_payload),
            "usage_logs": total_usage_logs,
            "providers": total_providers,
        },
        "projects": projects_payload,
    }


async def get_project_storage(
    session: AsyncSession,
    project_id: str,
) -> Optional[Dict[str, Any]]:
    """Returns full inspectable project storage breakdown and context-rot health diagnostics."""
    proj = await project_service.get_project(session, project_id)
    if not proj:
        return None

    now_ms = int(time.time() * 1000)
    old_cutoff_ms = now_ms - (30 * 86_400_000)
    context_window = await _get_active_context_window(session)

    # 1. Documents + chunk aggregates
    docs = (
        await session.execute(
            select(WorkspaceDocument)
            .where(WorkspaceDocument.project_id == project_id)
            .order_by(WorkspaceDocument.relative_path.asc())
        )
    ).scalars().all()
    doc_paths = {d.relative_path for d in docs}

    chunk_agg_rows = (
        await session.execute(
            select(
                DocumentChunk.document_id,
                func.count(DocumentChunk.id),
                func.count(DocumentChunk.embedding_blob),
                func.coalesce(func.sum(func.length(DocumentChunk.content)), 0),
                func.coalesce(func.sum(func.length(DocumentChunk.embedding_blob)), 0),
            )
            .where(DocumentChunk.project_id == project_id)
            .group_by(DocumentChunk.document_id)
        )
    ).all()
    chunk_by_doc = {
        r[0]: {
            "chunk_count": int(r[1] or 0),
            "embedded_chunk_count": int(r[2] or 0),
            "content_bytes": int(r[3] or 0),
            "embeddings_bytes": int(r[4] or 0),
        }
        for r in chunk_agg_rows
    }

    documents_payload: List[Dict[str, Any]] = []
    total_chunks = 0
    total_embedded_chunks = 0
    total_doc_bytes = 0
    total_embeddings_bytes = 0
    for d in docs:
        agg = chunk_by_doc.get(
            d.id,
            {
                "chunk_count": 0,
                "embedded_chunk_count": 0,
                "content_bytes": 0,
                "embeddings_bytes": 0,
            },
        )
        summary_txt = (d.summary_text or "").strip()
        summary_bytes = len(summary_txt.encode("utf-8"))
        total_chunks += agg["chunk_count"]
        total_embedded_chunks += agg["embedded_chunk_count"]
        total_doc_bytes += agg["content_bytes"] + summary_bytes
        total_embeddings_bytes += agg["embeddings_bytes"]
        documents_payload.append(
            {
                "id": d.id,
                "relative_path": d.relative_path,
                "filename": d.filename,
                "format_ext": d.format_ext,
                "word_count": d.word_count,
                "chunk_count": agg["chunk_count"],
                "embedded_chunk_count": agg["embedded_chunk_count"],
                "has_summary": bool(summary_txt),
                "summary_text": summary_txt,
                "indexed_at": d.indexed_at,
                "estimated_bytes": agg["content_bytes"] + summary_bytes,
                "embeddings_bytes": agg["embeddings_bytes"],
            }
        )

    # 2. Conversations + message stats
    convs = (
        await session.execute(
            select(Conversation)
            .where(Conversation.project_id == project_id)
            .order_by(Conversation.updated_at.desc())
        )
    ).scalars().all()
    msg_agg_rows = (
        await session.execute(
            select(
                Message.conversation_id,
                func.count(Message.id),
                func.coalesce(func.sum(func.length(Message.content)), 0),
                func.coalesce(func.sum(func.length(Message.context_receipt_json)), 0),
            )
            .where(Message.project_id == project_id)
            .group_by(Message.conversation_id)
        )
    ).all()
    msg_by_conv = {
        r[0]: (int(r[1] or 0), int(r[2] or 0) + int(r[3] or 0))
        for r in msg_agg_rows
    }

    conversations_payload: List[Dict[str, Any]] = []
    total_messages = 0
    total_conv_bytes = 0
    old_conversations_count = 0
    rolling_summary_count = 0
    for c in convs:
        m_cnt, m_bytes = msg_by_conv.get(c.id, (0, 0))
        summary_str = (c.rolling_summary or "").strip()
        summary_bytes = len(summary_str.encode("utf-8"))
        row_bytes = m_bytes + summary_bytes
        total_messages += m_cnt
        total_conv_bytes += row_bytes
        if c.updated_at < old_cutoff_ms:
            old_conversations_count += 1
        if summary_str:
            rolling_summary_count += 1
        conversations_payload.append(
            {
                "id": c.id,
                "title": c.title,
                "message_count": m_cnt,
                "has_rolling_summary": bool(summary_str),
                "rolling_summary_chars": len(summary_str),
                "summarized_up_to_seq": int(c.summarized_up_to_seq or 0),
                "created_at": c.created_at,
                "updated_at": c.updated_at,
                "estimated_bytes": row_bytes,
            }
        )

    # 3. Project Memories + conflict detection
    memories = await project_service.list_memories(
        session, project_id, include_inactive=True
    )
    conflicts = project_service.detect_memory_conflicts(memories)
    memories_payload: List[Dict[str, Any]] = []
    active_mem_count = 0
    always_on_count = 0
    superseded_mem_count = 0
    total_mem_bytes = 0
    for m in memories:
        content_bytes = len((m.content or "").encode("utf-8")) + len(
            (m.subject or "").encode("utf-8")
        )
        vec_bytes = len(m.embedding_blob) if m.embedding_blob else 0
        total_mem_bytes += content_bytes + vec_bytes
        total_embeddings_bytes += vec_bytes
        if m.status == "active":
            active_mem_count += 1
            if getattr(m, "priority", "retrievable") == "always_on":
                always_on_count += 1
        else:
            superseded_mem_count += 1
        memories_payload.append(
            {
                "id": m.id,
                "category": m.category,
                "subject": m.subject,
                "content": m.content,
                "authority": m.authority,
                "priority": getattr(m, "priority", "retrievable") or "retrievable",
                "status": m.status,
                "source_type": m.source_type,
                "supersedes_id": m.supersedes_id,
                "has_embedding": bool(m.embedding_blob),
                "conflict_with_ids": conflicts.get(m.id, []),
                "created_at": m.created_at,
                "updated_at": m.updated_at,
                "estimated_bytes": content_bytes + vec_bytes,
            }
        )

    # 4. Pinned Context + token weight + orphan detection
    pins = await project_service.list_pins(session, project_id)
    pins_payload: List[Dict[str, Any]] = []
    total_pin_bytes = 0
    total_pin_tokens = 0
    orphaned_pins_count = 0
    for p in pins:
        ext_txt = (p.external_content or "").strip()
        if ext_txt:
            toks = estimate_token_count(ext_txt)
            p_bytes = len(ext_txt.encode("utf-8"))
        else:
            # Estimate workspace pin weight from indexed chunks if available
            doc_match = next((d for d in documents_payload if d["relative_path"] == p.relative_path), None)
            p_bytes = doc_match["estimated_bytes"] if doc_match else 0
            toks = max(0, int(p_bytes / 4))
        is_orphaned = (not p.is_external) and (p.relative_path not in doc_paths)
        if is_orphaned:
            orphaned_pins_count += 1
        total_pin_bytes += p_bytes
        total_pin_tokens += toks
        pins_payload.append(
            {
                "id": p.id,
                "relative_path": p.relative_path,
                "is_external": bool(p.is_external),
                "is_orphaned": is_orphaned,
                "estimated_tokens": toks,
                "estimated_bytes": p_bytes,
                "created_at": p.created_at,
            }
        )

    # 5. Context Health diagnostics
    warnings: List[Dict[str, Any]] = []
    pin_pct = round((total_pin_tokens / max(1, context_window)) * 100.0, 1)
    if pin_pct > 25.0:
        warnings.append(
            {
                "code": "pins_heavy",
                "severity": "high" if pin_pct > 35.0 else "medium",
                "title": f"Pinned context uses ~{pin_pct}% of model window",
                "detail": (
                    f"{total_pin_tokens:,} pinned tokens against a {context_window:,}-token context window "
                    "can squeeze out active RAG chunks and slow responses."
                ),
                "action": "pins_all",
            }
        )
    if orphaned_pins_count > 0:
        warnings.append(
            {
                "code": "pins_orphaned",
                "severity": "medium",
                "title": f"{orphaned_pins_count} orphaned workspace pin(s)",
                "detail": "Pinned workspace files no longer exist in the project search index.",
                "action": "pins_orphaned",
            }
        )
    if conflicts:
        conflict_count = len(conflicts)
        warnings.append(
            {
                "code": "memory_conflicts",
                "severity": "high",
                "title": f"{conflict_count} conflicting canon memories detected",
                "detail": "Active memories in the same category share overlapping subjects with differing facts, which can trigger AI contradictions.",
                "action": "inspect_memories",
            }
        )
    if superseded_mem_count >= 5:
        warnings.append(
            {
                "code": "memories_archived",
                "severity": "low",
                "title": f"{superseded_mem_count} archived/superseded memories",
                "detail": "Old superseded memory history can be purged safely without affecting active canon.",
                "action": "memories_superseded",
            }
        )
    if old_conversations_count > 0:
        warnings.append(
            {
                "code": "old_conversations",
                "severity": "high" if old_conversations_count >= 5 else "medium",
                "title": f"{old_conversations_count} conversation(s) older than 30 days",
                "detail": "Aged brainstorm threads can dilute cross-thread search results if left indefinitely.",
                "action": "old_conversations",
            }
        )
    unembedded_chunks = max(0, total_chunks - total_embedded_chunks)
    if total_chunks > 0 and unembedded_chunks > 0:
        warnings.append(
            {
                "code": "unembedded_chunks",
                "severity": "low",
                "title": f"{unembedded_chunks} chunk(s) missing semantic embeddings",
                "detail": "Semantic vector search is partial until embeddings finish or are regenerated.",
                "action": "rebuild_embeddings",
            }
        )

    if any(w["severity"] == "high" for w in warnings):
        health_status = "bloated"
    elif warnings:
        health_status = "attention"
    else:
        health_status = "healthy"

    sys_inst_bytes = len((proj.system_instructions or "").encode("utf-8"))
    total_project_bytes = (
        total_doc_bytes
        + total_conv_bytes
        + total_mem_bytes
        + total_pin_bytes
        + sys_inst_bytes
    )

    return {
        "project": {
            "id": proj.id,
            "name": proj.name,
            "root_folder_name": proj.root_folder_name,
            "workspace_path": proj.workspace_path,
            "has_system_instructions": bool((proj.system_instructions or "").strip()),
            "system_instructions_chars": len((proj.system_instructions or "").strip()),
            "created_at": proj.created_at,
            "updated_at": proj.updated_at,
        },
        "summary": {
            "total_estimated_bytes": total_project_bytes,
            "context_window": context_window,
            "conversations_count": len(conversations_payload),
            "messages_count": total_messages,
            "rolling_summaries_count": rolling_summary_count,
            "old_conversations_count": old_conversations_count,
            "memories_active_count": active_mem_count,
            "memories_always_on_count": always_on_count,
            "memories_archived_count": superseded_mem_count,
            "pins_count": len(pins_payload),
            "pins_orphaned_count": orphaned_pins_count,
            "pins_estimated_tokens": total_pin_tokens,
            "pins_context_percent": pin_pct,
            "documents_count": len(documents_payload),
            "chunks_count": total_chunks,
            "embedded_chunks_count": total_embedded_chunks,
            "embeddings_bytes": total_embeddings_bytes,
            "context_health": {
                "status": health_status,
                "warnings": warnings,
            },
        },
        "conversations": conversations_payload,
        "memories": memories_payload,
        "pins": pins_payload,
        "documents": documents_payload,
    }


async def clear_project_storage(
    session: AsyncSession,
    project_id: str,
    targets: Iterable[str],
    *,
    older_than_days: int = 30,
    compact_after: bool = False,
) -> Optional[Dict[str, Any]]:
    """Selectively clears one or more storage categories for a project without touching disk files."""
    proj = await project_service.get_project(session, project_id)
    if not proj:
        return None

    requested: Set[str] = {t.strip() for t in targets if t and t.strip()}
    unknown = requested - VALID_CLEAR_TARGETS
    if unknown:
        raise ValueError(f"Unsupported storage clear targets: {', '.join(sorted(unknown))}")

    expanded: Set[str] = set(requested)
    if "refresh_ai_brain" in expanded:
        expanded.discard("refresh_ai_brain")
        expanded.update({"conversations", "memories_all", "pins_all"})

    counts: Dict[str, int] = {}

    if "conversations" in expanded:
        m_res = await session.execute(
            delete(Message).where(Message.project_id == project_id)
        )
        c_res = await session.execute(
            delete(Conversation).where(Conversation.project_id == project_id)
        )
        counts["messages_deleted"] = int(m_res.rowcount or 0)
        counts["conversations_deleted"] = int(c_res.rowcount or 0)
    elif "old_conversations" in expanded:
        cutoff_ms = int(time.time() * 1000) - (max(1, int(older_than_days)) * 86_400_000)
        old_ids = (
            await session.execute(
                select(Conversation.id).where(
                    Conversation.project_id == project_id,
                    Conversation.updated_at < cutoff_ms,
                )
            )
        ).scalars().all()
        if old_ids:
            m_res = await session.execute(
                delete(Message).where(Message.conversation_id.in_(list(old_ids)))
            )
            c_res = await session.execute(
                delete(Conversation).where(Conversation.id.in_(list(old_ids)))
            )
            counts["messages_deleted"] = int(m_res.rowcount or 0)
            counts["conversations_deleted"] = int(c_res.rowcount or 0)
        else:
            counts["messages_deleted"] = 0
            counts["conversations_deleted"] = 0

    if "rolling_summaries" in expanded and "conversations" not in expanded:
        r_res = await session.execute(
            update(Conversation)
            .where(Conversation.project_id == project_id)
            .values(rolling_summary="", summarized_up_to_seq=0)
        )
        counts["rolling_summaries_cleared"] = int(r_res.rowcount or 0)

    if "memories_all" in expanded:
        mem_res = await session.execute(
            delete(ProjectMemory).where(ProjectMemory.project_id == project_id)
        )
        counts["memories_deleted"] = int(mem_res.rowcount or 0)
    elif "memories_superseded" in expanded:
        mem_res = await session.execute(
            delete(ProjectMemory).where(
                ProjectMemory.project_id == project_id,
                ProjectMemory.status != "active",
            )
        )
        counts["memories_deleted"] = int(mem_res.rowcount or 0)

    if "pins_all" in expanded:
        pin_res = await session.execute(
            delete(ProjectContextPin).where(ProjectContextPin.project_id == project_id)
        )
        counts["pins_deleted"] = int(pin_res.rowcount or 0)
    elif "pins_orphaned" in expanded:
        doc_paths = set(
            (
                await session.execute(
                    select(WorkspaceDocument.relative_path).where(
                        WorkspaceDocument.project_id == project_id
                    )
                )
            )
            .scalars()
            .all()
        )
        pins = await project_service.list_pins(session, project_id)
        orphan_ids = [
            p.id for p in pins if (not p.is_external) and (p.relative_path not in doc_paths)
        ]
        if orphan_ids:
            pin_res = await session.execute(
                delete(ProjectContextPin).where(ProjectContextPin.id.in_(orphan_ids))
            )
            counts["pins_deleted"] = int(pin_res.rowcount or 0)
        else:
            counts["pins_deleted"] = 0

    if "search_index" in expanded:
        ch_res = await session.execute(
            delete(DocumentChunk).where(DocumentChunk.project_id == project_id)
        )
        doc_res = await session.execute(
            delete(WorkspaceDocument).where(WorkspaceDocument.project_id == project_id)
        )
        counts["chunks_deleted"] = int(ch_res.rowcount or 0)
        counts["documents_deleted"] = int(doc_res.rowcount or 0)
    elif "embeddings_only" in expanded:
        ch_emb_res = await session.execute(
            update(DocumentChunk)
            .where(
                DocumentChunk.project_id == project_id,
                DocumentChunk.embedding_blob.is_not(None),
            )
            .values(embedding_blob=None, embedding_model=None)
        )
        mem_emb_res = await session.execute(
            update(ProjectMemory)
            .where(
                ProjectMemory.project_id == project_id,
                ProjectMemory.embedding_blob.is_not(None),
            )
            .values(embedding_blob=None, embedding_model=None)
        )
        counts["chunk_embeddings_cleared"] = int(ch_emb_res.rowcount or 0)
        counts["memory_embeddings_cleared"] = int(mem_emb_res.rowcount or 0)

    if "system_instructions" in expanded:
        proj.system_instructions = ""
        counts["system_instructions_cleared"] = 1

    await session.commit()
    vector_search_service.invalidate_project_cache(project_id)

    compaction_result: Optional[Dict[str, Any]] = None
    if compact_after:
        compaction_result = await compact_database(session)

    return {
        "success": True,
        "project_id": project_id,
        "cleared_targets": sorted(requested),
        "counts": counts,
        "compaction": compaction_result,
    }
