import math
import re
import time
from dataclasses import dataclass, field
from typing import List, Optional
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession


@dataclass
class RetrievedChunk:
    chunk_id: int
    project_id: str
    document_id: str
    relative_path: str
    filename: str
    chunk_index: int
    heading_breadcrumb: str
    content: str
    start_char_offset: int
    end_char_offset: int
    token_count: int
    bm25_score: float
    context_citation: str


@dataclass
class RetrievedMemory:
    id: str
    category: str
    subject: str
    content: str
    authority: str
    status: str
    source_type: str
    priority: str = "retrievable"


@dataclass
class RetrievedChatMessage:
    id: str
    conversation_id: str
    role: str
    content: str
    task_type: str
    authority_tier: str
    created_at: int
    bm25_score: float = 0.0


@dataclass
class SearchResult:
    query: str
    total_matches: int
    chunks: List[RetrievedChunk] = field(default_factory=list)
    memories: List[RetrievedMemory] = field(default_factory=list)
    messages: List[RetrievedChatMessage] = field(default_factory=list)


def sanitize_fts5_query(raw_query: str) -> str:
    """Sanitizes user search query into safe SQLite FTS5 MATCH syntax.

    Removes special operator characters that break FTS5 parsing while
    supporting quoted phrases and stemming terms.
    """
    if not raw_query or not raw_query.strip():
        return ""

    # Check for user-enclosed exact phrase (short search phrase, not dialogue sentence)
    phrase_match = re.search(r'"([^"]+)"', raw_query)
    if phrase_match:
        raw_inner = phrase_match.group(1).strip()
        # Dialogue quotes typically end with comma/period/exclamation inside the quote or exceed 5 words
        if raw_inner and raw_inner[-1] not in ",.!?" and len(raw_inner.split()) <= 5:
            cleaned_phrase = re.sub(r"[^\w\s-]", " ", raw_inner).strip()
            if cleaned_phrase:
                return f'"{cleaned_phrase}"'

    # Extract alphanumeric words
    tokens = re.findall(r"\b[\w'-]+\b", raw_query)
    clean_tokens = []
    stopwords = {
        "the", "a", "an", "is", "was", "were", "and", "or", "in", "on", "at", "to", "for", "of", "with",
        "what", "who", "where", "when", "why", "how", "which", "whose", "whom",
        "does", "do", "did", "done", "can", "could", "would", "should", "will", "shall", "may", "might",
        "about", "from", "this", "that", "these", "those", "have", "has", "had", "are", "been", "being",
        "there", "their", "they", "them", "then", "than", "into", "onto", "over", "under",
        "your", "yours", "you", "me", "my", "mine", "our", "ours", "we", "us", "it", "its",
        "file", "files", "document", "documents", "doc", "attached", "context",
        "please", "tell", "give", "explain", "describe", "summary", "summarize", "read", "check", "find",
        "according", "based", "say", "says", "said", "mention", "mentions", "mentioned",
    }

    for t in tokens:
        cleaned = re.sub(r"[^\w]", "", t).strip()
        if cleaned and len(cleaned) > 1 and cleaned.lower() not in stopwords:
            clean_tokens.append(f'"{cleaned}"*')

    if not clean_tokens:
        # Fallback to single token if all were filtered
        fallback = [re.sub(r"[^\w]", "", t) for t in tokens if re.sub(r"[^\w]", "", t)]
        return f'"{fallback[0]}"*' if fallback else ""

    # Combine with OR so any matching character/term contributes to BM25 ranking
    return " OR ".join(clean_tokens)


class FTS5SearchService:
    """Executes full-text lexical search and ranking via SQLite FTS5 with BM25."""

    async def search_chunks(
        self,
        session: AsyncSession,
        project_id: str,
        query: str,
        limit: int = 8,
        active_doc_path: Optional[str] = None,
        active_range: Optional[tuple[int, int]] = None,
    ) -> List[RetrievedChunk]:
        if not project_id or not project_id.strip():
            return []
        project_id = project_id.strip()
        safe_query = sanitize_fts5_query(query)
        if not safe_query:
            return []

        sql = text(
            """
            SELECT 
                c.id,
                c.project_id,
                c.document_id,
                c.chunk_index,
                c.heading_breadcrumb,
                c.content,
                c.start_char_offset,
                c.end_char_offset,
                c.token_count,
                d.relative_path,
                d.filename,
                bm25(chunks_fts, 10.0, 1.0) AS rank
            FROM chunks_fts f
            JOIN document_chunks c ON f.rowid = c.id
            JOIN workspace_documents d ON c.document_id = d.id
            WHERE chunks_fts MATCH :match_query
              AND c.project_id = :project_id
            ORDER BY rank
            LIMIT :limit;
            """
        )

        result = await session.execute(
            sql,
            {
                "match_query": safe_query,
                "project_id": project_id,
                "limit": limit * 2,  # fetch buffer for deduplication & overlap filtering
            },
        )
        rows = result.fetchall()

        retrieved: List[RetrievedChunk] = []
        seen_chunk_ids: set[int] = set()
        for r in rows:
            rel_path = r[9]
            start_char = r[6]
            end_char = r[7]

            # Overlap suppression: ignore if chunk falls within immediate active editor selection
            if (
                active_doc_path
                and active_range
                and active_range[1] > active_range[0]
                and rel_path == active_doc_path
            ):
                sel_start, sel_end = active_range
                if not (end_char < sel_start or start_char > sel_end):
                    continue

            breadcrumb = r[4] or "Document"
            citation = f"[{rel_path} | {breadcrumb}]"
            seen_chunk_ids.add(r[0])
            retrieved.append(
                RetrievedChunk(
                    chunk_id=r[0],
                    project_id=r[1],
                    document_id=r[2],
                    relative_path=rel_path,
                    filename=r[10],
                    chunk_index=r[3],
                    heading_breadcrumb=breadcrumb,
                    content=r[5],
                    start_char_offset=start_char,
                    end_char_offset=end_char,
                    token_count=r[8],
                    bm25_score=float(r[11]),
                    context_citation=citation,
                )
            )

        # Also check if query explicitly references any workspace document by filename or stem
        # First query lightweight document metadata instead of scanning all document_chunks.
        query_lower = query.lower()
        meta_sql = text(
            """
            SELECT id, relative_path, filename
            FROM workspace_documents
            WHERE project_id = :project_id
            ORDER BY relative_path ASC;
            """
        )
        doc_meta_rows = (await session.execute(meta_sql, {"project_id": project_id})).fetchall()
        matched_doc_ids: List[str] = []
        for doc_id, rel_path, fname in doc_meta_rows:
            rel_path = rel_path or ""
            fname = fname or ""
            stem = fname.rsplit(".", 1)[0].lower() if "." in fname else fname.lower()
            if (
                (fname and fname.lower() in query_lower)
                or (rel_path and rel_path.lower() in query_lower)
                or (len(stem) >= 3 and stem in query_lower)
            ):
                matched_doc_ids.append(doc_id)

        filename_matched: List[RetrievedChunk] = []
        if matched_doc_ids:
            placeholders = ", ".join(f":doc_{i}" for i in range(len(matched_doc_ids)))
            chunk_params = {
                "project_id": project_id,
                **{f"doc_{i}": did for i, did in enumerate(matched_doc_ids)},
            }
            doc_sql = text(
                f"""
                SELECT
                    c.id,
                    c.project_id,
                    c.document_id,
                    c.chunk_index,
                    c.heading_breadcrumb,
                    c.content,
                    c.start_char_offset,
                    c.end_char_offset,
                    c.token_count,
                    d.relative_path,
                    d.filename
                FROM document_chunks c
                JOIN workspace_documents d ON c.document_id = d.id
                WHERE c.project_id = :project_id
                  AND c.document_id IN ({placeholders})
                  AND c.chunk_index < 6
                ORDER BY d.relative_path ASC, c.chunk_index ASC;
                """
            )
            doc_rows = (await session.execute(doc_sql, chunk_params)).fetchall()
            for r in doc_rows:
                if r[0] in seen_chunk_ids:
                    continue
                rel_path = r[9] or ""
                fname = r[10] or ""
                breadcrumb = r[4] or "Document"
                citation = f"[{rel_path} | {breadcrumb}]"
                seen_chunk_ids.add(r[0])
                filename_matched.append(
                    RetrievedChunk(
                        chunk_id=r[0],
                        project_id=r[1],
                        document_id=r[2],
                        relative_path=rel_path,
                        filename=fname,
                        chunk_index=r[3],
                        heading_breadcrumb=breadcrumb,
                        content=r[5],
                        start_char_offset=r[6],
                        end_char_offset=r[7],
                        token_count=r[8],
                        bm25_score=-10.0,
                        context_citation=citation,
                    )
                )

        if filename_matched:
            retrieved = filename_matched + retrieved

        # Merge adjacent chunks from the same document section
        merged = self._merge_adjacent_chunks(retrieved)
        return merged[:limit]

    async def search_memories(
        self, session: AsyncSession, project_id: str, query: str, limit: int = 8
    ) -> List[RetrievedMemory]:
        if not project_id or not project_id.strip():
            return []
        project_id = project_id.strip()

        safe_query = sanitize_fts5_query(query)
        rows = []
        if safe_query:
            try:
                fts_sql = text(
                    """
                    SELECT pm.id, pm.category, pm.subject, pm.content, pm.authority, pm.status, pm.source_type, pm.priority
                    FROM memories_fts f
                    JOIN project_memories pm ON f.rowid = pm.rowid
                    WHERE memories_fts MATCH :match_query
                      AND pm.project_id = :project_id
                      AND pm.status = 'active'
                    ORDER BY CASE WHEN pm.authority = 'user_confirmed' THEN 1 ELSE 2 END, bm25(memories_fts, 5.0, 1.0)
                    LIMIT :limit;
                    """
                )
                res = await session.execute(
                    fts_sql,
                    {"match_query": safe_query, "project_id": project_id, "limit": limit},
                )
                rows = res.fetchall()
            except Exception:
                rows = []

        if not rows:
            # Stopword-filtered LIKE fallback (e.g. if memories_fts not initialized in an ad-hoc test DB)
            raw_tokens = re.findall(r"\b[\w]+\b", query or "")
            meaningful = [t for t in raw_tokens if len(t) >= 3][:6]
            if not meaningful:
                return []
            conditions = []
            params = {"project_id": project_id, "limit": limit}
            for i, t in enumerate(meaningful):
                p_name = f"t_{i}"
                params[p_name] = f"%{t}%"
                conditions.append(f"(subject LIKE :{p_name} OR content LIKE :{p_name})")
            sql = text(
                f"""
                SELECT id, category, subject, content, authority, status, source_type, priority
                FROM project_memories
                WHERE project_id = :project_id
                  AND status = 'active'
                  AND ({' OR '.join(conditions)})
                ORDER BY CASE WHEN authority = 'user_confirmed' THEN 1 ELSE 2 END, updated_at DESC
                LIMIT :limit;
                """
            )
            res = await session.execute(sql, params)
            rows = res.fetchall()

        return [
            RetrievedMemory(
                id=r[0],
                category=r[1],
                subject=r[2],
                content=r[3],
                authority=r[4],
                status=r[5],
                source_type=r[6],
                priority=r[7] or "retrievable",
            )
            for r in rows
        ]

    async def get_always_on_canon(
        self, session: AsyncSession, project_id: str, limit: int = 25
    ) -> List[RetrievedMemory]:
        """Retrieves active always-on project canon rules ordered deterministically for prefix stability."""
        if not project_id or not project_id.strip():
            return []
        project_id = project_id.strip()
        sql = text(
            """
            SELECT id, category, subject, content, authority, status, source_type, priority
            FROM project_memories
            WHERE project_id = :project_id
              AND status = 'active'
              AND priority = 'always_on'
            ORDER BY category ASC, subject ASC, id ASC
            LIMIT :limit;
            """
        )
        res = await session.execute(sql, {"project_id": project_id, "limit": limit})
        rows = res.fetchall()
        return [
            RetrievedMemory(
                id=r[0],
                category=r[1],
                subject=r[2],
                content=r[3],
                authority=r[4],
                status=r[5],
                source_type=r[6],
                priority=r[7] or "always_on",
            )
            for r in rows
        ]

    async def get_confirmed_canon(
        self, session: AsyncSession, project_id: str, limit: int = 12
    ) -> List[RetrievedMemory]:
        """Retrieves active user-confirmed project canon rules regardless of keyword match."""
        if not project_id or not project_id.strip():
            return []
        project_id = project_id.strip()
        sql = text(
            """
            SELECT id, category, subject, content, authority, status, source_type, priority
            FROM project_memories
            WHERE project_id = :project_id
              AND status = 'active'
              AND authority = 'user_confirmed'
            ORDER BY updated_at DESC
            LIMIT :limit;
            """
        )
        res = await session.execute(sql, {"project_id": project_id, "limit": limit})
        rows = res.fetchall()
        return [
            RetrievedMemory(
                id=r[0],
                category=r[1],
                subject=r[2],
                content=r[3],
                authority=r[4],
                status=r[5],
                source_type=r[6],
                priority=r[7] or "retrievable",
            )
            for r in rows
        ]

    async def search_messages(
        self,
        session: AsyncSession,
        project_id: str,
        query: str,
        exclude_conversation_id: Optional[str] = None,
        limit: int = 4,
        max_age_days: Optional[int] = None,
    ) -> List[RetrievedChatMessage]:
        """Searches past project messages via SQLite FTS5 messages_fts with recency decay & paired turns."""
        if not project_id or not project_id.strip():
            return []
        project_id = project_id.strip()
        safe_query = sanitize_fts5_query(query)
        if not safe_query:
            return []

        exclude_clause = (
            "AND m.conversation_id != :exclude_conv_id"
            if exclude_conversation_id
            else ""
        )
        age_clause = ""
        now_ms = int(time.time() * 1000)
        params: dict = {
            "match_query": safe_query,
            "project_id": project_id,
            "limit": max(limit * 3, 12),
        }
        if max_age_days is not None and max_age_days > 0:
            cutoff_ms = now_ms - (int(max_age_days) * 86_400_000)
            age_clause = "AND m.created_at >= :cutoff_ms"
            params["cutoff_ms"] = cutoff_ms

        sql = text(
            f"""
            SELECT
                m.id,
                m.conversation_id,
                m.role,
                m.content,
                m.task_type,
                m.authority_tier,
                m.created_at,
                bm25(messages_fts) AS rank,
                m.seq_num
            FROM messages_fts f
            JOIN messages m ON f.rowid = m.rowid
            WHERE messages_fts MATCH :match_query
              AND m.project_id = :project_id
              AND m.task_type != 'remember'
              {exclude_clause}
              {age_clause}
            ORDER BY rank
            LIMIT :limit;
            """
        )
        if exclude_conversation_id:
            params["exclude_conv_id"] = exclude_conversation_id

        try:
            res = await session.execute(sql, params)
            rows = res.fetchall()
        except Exception:
            return []

        # Re-rank candidate hits by combining lexical relevance (negative BM25 in SQLite)
        # with exponential recency decay (half-life ~14 days) so recent turns beat stale brainstorms.
        ranked_rows = []
        for r in rows:
            created_ms = int(r[6] or 0)
            bm25_raw = float(r[7] or 0.0)
            age_days = max(0.0, (now_ms - created_ms) / 86_400_000.0) if created_ms > 0 else 0.0
            recency_boost = math.exp(-age_days / 21.0)
            # Lower combined score is better (SQLite bm25 is negative for stronger matches)
            combined_rank = bm25_raw - (1.5 * recency_boost)
            ranked_rows.append((combined_rank, r))

        ranked_rows.sort(key=lambda item: item[0])

        out: List[RetrievedChatMessage] = []
        seen_ids: set[str] = set()

        for _combined, r in ranked_rows:
            if len(out) >= limit:
                break
            msg_id = r[0]
            conv_id = r[1]
            role = r[2]
            content = r[3]
            task_type = r[4]
            auth_tier = r[5]
            created_at = r[6]
            score = float(r[7])
            seq_num = int(r[8]) if r[8] is not None else 0

            if msg_id not in seen_ids:
                seen_ids.add(msg_id)
                out.append(
                    RetrievedChatMessage(
                        id=msg_id,
                        conversation_id=conv_id,
                        role=role,
                        content=content,
                        task_type=task_type,
                        authority_tier=auth_tier,
                        created_at=created_at,
                        bm25_score=score,
                    )
                )

            if len(out) >= limit:
                break

            # Fetch the paired turn (assistant reply if user prompt matched, or user prompt if assistant matched)
            partner_seq = seq_num + 1 if role == "user" else seq_num - 1
            if partner_seq >= 1:
                try:
                    partner_sql = text(
                        """
                        SELECT id, conversation_id, role, content, task_type, authority_tier, created_at
                        FROM messages
                        WHERE conversation_id = :conv_id
                          AND project_id = :project_id
                          AND seq_num = :seq_num
                        LIMIT 1;
                        """
                    )
                    p_res = await session.execute(
                        partner_sql,
                        {
                            "conv_id": conv_id,
                            "project_id": project_id,
                            "seq_num": partner_seq,
                        },
                    )
                    p_row = p_res.fetchone()
                    if p_row and p_row[0] not in seen_ids:
                        seen_ids.add(p_row[0])
                        out.append(
                            RetrievedChatMessage(
                                id=p_row[0],
                                conversation_id=p_row[1],
                                role=p_row[2],
                                content=p_row[3],
                                task_type=p_row[4],
                                authority_tier=p_row[5],
                                created_at=p_row[6],
                                bm25_score=score,
                            )
                        )
                except Exception:
                    pass

        return out[:limit]

    def _merge_adjacent_chunks(self, chunks: List[RetrievedChunk]) -> List[RetrievedChunk]:
        """Merges adjacent chunks from the same document into continuous passages."""
        if len(chunks) <= 1:
            return chunks

        merged: List[RetrievedChunk] = []
        skip_indices = set()

        for i in range(len(chunks)):
            if i in skip_indices:
                continue

            current = chunks[i]
            # Look ahead for adjacent chunk from same document
            if i + 1 < len(chunks):
                next_chunk = chunks[i + 1]
                if (
                    current.document_id == next_chunk.document_id
                    and next_chunk.chunk_index == current.chunk_index + 1
                    and current.heading_breadcrumb == next_chunk.heading_breadcrumb
                ):
                    combined_content = f"{current.content}\n\n{next_chunk.content}"
                    combined = RetrievedChunk(
                        chunk_id=current.chunk_id,
                        project_id=current.project_id,
                        document_id=current.document_id,
                        relative_path=current.relative_path,
                        filename=current.filename,
                        chunk_index=current.chunk_index,
                        heading_breadcrumb=current.heading_breadcrumb,
                        content=combined_content,
                        start_char_offset=current.start_char_offset,
                        end_char_offset=next_chunk.end_char_offset,
                        token_count=current.token_count + next_chunk.token_count,
                        bm25_score=min(current.bm25_score, next_chunk.bm25_score),
                        context_citation=current.context_citation,
                    )
                    merged.append(combined)
                    skip_indices.add(i + 1)
                    continue

            merged.append(current)

        return merged


fts5_search_service = FTS5SearchService()
