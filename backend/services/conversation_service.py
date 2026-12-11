import asyncio
import json
import logging
import time
import uuid
from typing import Any, Dict, List, Optional, Tuple
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ai.providers.base import AIRequestOptions
from models.conversation import Conversation, Message

logger = logging.getLogger(__name__)


def _derive_title(content: str) -> str:
    cleaned = " ".join(content.split()).strip()
    if not cleaned:
        return "New Conversation"
    return f"{cleaned[:42].strip()}..." if len(cleaned) > 42 else cleaned


_SUMMARY_SECTIONS = (
    "### Key Decisions",
    "### Canon & Facts",
    "### Open Questions",
    "### Timeline Summary",
)


def _trim_structured_summary(text: str, max_chars: int = 3600) -> str:
    """Trims a rolling summary to max_chars without slicing mid-line or dropping top canon headings."""
    cleaned = (text or "").strip()
    if len(cleaned) <= max_chars:
        return cleaned

    parsed: Dict[str, List[str]] = {sec: [] for sec in _SUMMARY_SECTIONS}
    extra_lines: List[str] = []
    current_sec: Optional[str] = None

    for raw_line in cleaned.splitlines():
        line = raw_line.rstrip()
        stripped = line.strip()
        if not stripped:
            continue
        matched_header = next(
            (sec for sec in _SUMMARY_SECTIONS if stripped.lower() == sec.lower()),
            None,
        )
        if matched_header:
            current_sec = matched_header
        elif current_sec is not None:
            parsed[current_sec].append(line)
        else:
            extra_lines.append(line)

    def _render() -> str:
        blocks: List[str] = []
        for sec in _SUMMARY_SECTIONS:
            lines = parsed[sec]
            if lines:
                blocks.append(sec + "\n" + "\n".join(lines))
        if not blocks and extra_lines:
            return "\n".join(extra_lines)
        return "\n\n".join(blocks).strip()

    rendered = _render()
    if not rendered:
        # Unstructured text fallback: drop oldest lines cleanly at newline boundaries
        lines = [ln for ln in cleaned.splitlines() if ln.strip()]
        while len("\n".join(lines)) > max_chars and len(lines) > 1:
            lines.pop(0)
        out = "\n".join(lines).strip()
        return out[:max_chars] if len(out) > max_chars else out

    # Trim oldest bullets from lower-priority sections first: Timeline Summary -> Open Questions -> Canon -> Key Decisions
    trim_order = (
        "### Timeline Summary",
        "### Open Questions",
        "### Canon & Facts",
        "### Key Decisions",
    )
    while len(rendered) > max_chars:
        dropped = False
        for sec in trim_order:
            if parsed[sec]:
                parsed[sec].pop(0)
                dropped = True
                break
        if not dropped:
            break
        rendered = _render()

    if len(rendered) > max_chars:
        rendered = rendered[:max_chars].rsplit("\n", 1)[0].strip() or rendered[:max_chars]
    return rendered


class ConversationService:
    """Manages persistent project-linked conversations, messages, and rolling summaries."""

    async def get_or_create_conversation(
        self,
        session: AsyncSession,
        conversation_id: Optional[str] = None,
        project_id: Optional[str] = None,
        title: str = "New Conversation",
    ) -> Conversation:
        now_ms = int(time.time() * 1000)
        clean_pid = project_id.strip() if project_id and project_id.strip() else None
        clean_cid = conversation_id.strip() if conversation_id and conversation_id.strip() else None

        if clean_cid:
            res = await session.execute(
                select(Conversation).where(Conversation.id == clean_cid)
            )
            conv = res.scalars().first()
            if conv:
                # Strict isolation: NEVER return or mutate a conversation belonging to another project
                if clean_pid and conv.project_id and conv.project_id != clean_pid:
                    clean_cid = None
                elif not clean_pid and conv.project_id:
                    clean_cid = None
                else:
                    if clean_pid and not conv.project_id:
                        conv.project_id = clean_pid
                        conv.updated_at = now_ms
                        await session.commit()
                    return conv

        # If no conversation_id provided (or rejected due to cross-project mismatch), check latest in THIS project
        if not clean_cid and clean_pid:
            res = await session.execute(
                select(Conversation)
                .where(Conversation.project_id == clean_pid)
                .order_by(Conversation.updated_at.desc())
            )
            existing_conv = res.scalars().first()
            if existing_conv:
                return existing_conv

        new_conv = Conversation(
            id=clean_cid if clean_cid else str(uuid.uuid4()),
            project_id=clean_pid,
            title=title or "New Conversation",
            rolling_summary="",
            summarized_up_to_seq=0,
            created_at=now_ms,
            updated_at=now_ms,
        )
        session.add(new_conv)
        await session.commit()
        await session.refresh(new_conv)
        return new_conv

    async def list_conversations(
        self, session: AsyncSession, project_id: Optional[str] = None
    ) -> List[Conversation]:
        if not project_id or not project_id.strip():
            return []
        stmt = (
            select(Conversation)
            .where(Conversation.project_id == project_id.strip())
            .order_by(Conversation.updated_at.desc())
        )
        res = await session.execute(stmt)
        return list(res.scalars().all())

    async def get_conversation(
        self,
        session: AsyncSession,
        conversation_id: str,
        project_id: Optional[str] = None,
    ) -> Optional[Conversation]:
        stmt = select(Conversation).where(Conversation.id == conversation_id)
        if project_id and project_id.strip():
            stmt = stmt.where(Conversation.project_id == project_id.strip())
        res = await session.execute(stmt)
        return res.scalars().first()

    async def get_messages(
        self, session: AsyncSession, conversation_id: str, limit: int = 100
    ) -> List[Message]:
        res = await session.execute(
            select(Message)
            .where(Message.conversation_id == conversation_id)
            .order_by(Message.seq_num.asc())
            .limit(limit)
        )
        return list(res.scalars().all())

    async def get_recent_project_messages(
        self,
        session: AsyncSession,
        project_id: Optional[str] = None,
        conversation_id: Optional[str] = None,
        limit: int = 8,
        strict_conversation: bool = False,
    ) -> Tuple[Optional[Conversation], List[Message]]:
        """Retrieves the active conversation and recent verbatim turns strictly within one thread."""
        clean_pid = project_id.strip() if project_id and project_id.strip() else None
        clean_cid = conversation_id.strip() if conversation_id and conversation_id.strip() else None

        conv: Optional[Conversation] = None
        if clean_cid:
            stmt = select(Conversation).where(Conversation.id == clean_cid)
            if clean_pid:
                stmt = stmt.where(Conversation.project_id == clean_pid)
            res = await session.execute(stmt)
            conv = res.scalars().first()
            # Reject cross-project conversation access when no project_id was given but conv belongs to a project
            if conv and not clean_pid and conv.project_id:
                conv = None

        if not conv and clean_pid and not (strict_conversation and clean_cid):
            res = await session.execute(
                select(Conversation)
                .where(Conversation.project_id == clean_pid)
                .order_by(Conversation.updated_at.desc())
            )
            conv = res.scalars().first()

        recent_desc: List[Message] = []
        if conv:
            msg_stmt = select(Message).where(Message.conversation_id == conv.id)
            if clean_pid:
                msg_stmt = msg_stmt.where(Message.project_id == clean_pid)
            res = await session.execute(
                msg_stmt.order_by(Message.seq_num.desc()).limit(limit)
            )
            recent_desc = list(res.scalars().all())

        if not conv and not recent_desc:
            return None, []

        recent_desc.sort(key=lambda m: (m.created_at or 0, m.seq_num or 0))
        return conv, recent_desc[-limit:]

    async def append_message(
        self,
        session: AsyncSession,
        conversation_id: str,
        role: str,
        content: str,
        project_id: Optional[str] = None,
        task_type: str = "answer",
        authority_tier: str = "ephemeral_brainstorm",
        active_document_path: Optional[str] = None,
        context_receipt: Optional[Dict[str, Any]] = None,
        proposal: Optional[Dict[str, Any]] = None,
    ) -> Message:
        now_ms = int(time.time() * 1000)
        conv = await self.get_or_create_conversation(
            session=session,
            conversation_id=conversation_id,
            project_id=project_id,
        )

        # Compute next sequence number
        seq_res = await session.execute(
            select(func.max(Message.seq_num)).where(
                Message.conversation_id == conv.id
            )
        )
        max_seq = seq_res.scalar() or 0
        next_seq = max_seq + 1

        if role == "user" and (conv.title == "New Conversation" or not conv.title):
            conv.title = _derive_title(content)

        conv.updated_at = now_ms
        if project_id and not conv.project_id:
            conv.project_id = project_id

        msg = Message(
            id=str(uuid.uuid4()),
            conversation_id=conv.id,
            project_id=conv.project_id,
            seq_num=next_seq,
            role=role,
            task_type=task_type,
            authority_tier=authority_tier,
            content=content,
            active_document_path=active_document_path,
            context_receipt_json=json.dumps(context_receipt or {}),
            proposal_json=json.dumps(proposal) if proposal else None,
            created_at=now_ms,
        )
        session.add(msg)

        await session.commit()
        await session.refresh(msg)
        return msg

    async def compact_conversation_history(
        self,
        session: AsyncSession,
        conversation: Conversation,
        messages_to_compact: List[Any],
        utility_provider: Optional[Any] = None,
        summarized_count_override: Optional[int] = None,
    ) -> str:
        """Semantically compacts older turns into structured headings and updates rolling_summary."""
        if not messages_to_compact:
            return conversation.rolling_summary or ""

        transcript_lines: List[str] = []
        max_seq = conversation.summarized_up_to_seq or 0
        for msg in messages_to_compact:
            role = getattr(msg, "role", None) or (msg.get("role") if isinstance(msg, dict) else "user")
            content = getattr(msg, "content", None) or (msg.get("content") if isinstance(msg, dict) else "")
            seq = getattr(msg, "seq_num", None)
            if isinstance(seq, int) and seq > max_seq:
                max_seq = seq
            cleaned = " ".join(str(content).split())[:600]
            if cleaned:
                transcript_lines.append(f"{str(role).upper()}: {cleaned}")

        if not transcript_lines:
            return conversation.rolling_summary or ""

        existing_summary = (conversation.rolling_summary or "").strip()
        new_summary = ""

        if utility_provider is not None:
            compaction_prompt = (
                "Update the structured rolling memory of this writing/research conversation.\n"
                "Preserve exact character names, plot constraints, decisions, rejected ideas, and open questions.\n"
                "CRITICAL RULES:\n"
                "- If Newly Archived Turns contradict or update Existing Summary, replace the outdated entry with the newer decision.\n"
                "- Never invent or extrapolate facts not explicitly stated in the turns or existing summary.\n"
                "- Keep each section concise (at most 6 short bullets per heading).\n"
                "Respond ONLY using these exact markdown headings (omit empty bullets if none):\n"
                "### Key Decisions\n### Canon & Facts\n### Open Questions\n### Timeline Summary\n\n"
                f"Existing Summary:\n{existing_summary or '(none)'}\n\n"
                f"Newly Archived Turns:\n" + "\n".join(transcript_lines)
            )
            try:
                async def _collect_summary() -> str:
                    chunks: List[str] = []
                    compaction_opts = AIRequestOptions(
                        temperature=0.15, max_tokens=450, think=False
                    )
                    if hasattr(utility_provider, "chat_stream"):
                        async for ev in utility_provider.chat_stream(
                            [
                                {
                                    "role": "system",
                                    "content": "You are a precise narrative & technical conversation compactor. Be concise and factual.",
                                },
                                {"role": "user", "content": compaction_prompt},
                            ],
                            options=compaction_opts,
                        ):
                            if isinstance(ev, str):
                                chunks.append(ev)
                            else:
                                token_text = getattr(ev, "text", "") or getattr(ev, "content", "")
                                if token_text:
                                    chunks.append(str(token_text))
                    elif hasattr(utility_provider, "generate_stream"):
                        async for ev in utility_provider.generate_stream(
                            compaction_prompt,
                            system_prompt="You are a precise narrative & technical conversation compactor. Be concise and factual.",
                            options=compaction_opts,
                        ):
                            if isinstance(ev, str):
                                chunks.append(ev)
                            else:
                                token_text = getattr(ev, "text", "") or getattr(ev, "content", "")
                                if token_text:
                                    chunks.append(str(token_text))
                    return "".join(chunks).strip()

                new_summary = await asyncio.wait_for(_collect_summary(), timeout=20.0)
            except Exception as exc:
                logger.warning("Semantic chat compaction failed; using structured fallback: %s", exc)
                new_summary = ""

        if not new_summary:
            # Deterministic fallback preserving key lines without breaking under provider error
            bullets = [f"- {line[:200]}" for line in transcript_lines[-8:]]
            block = "### Timeline Summary\n" + "\n".join(bullets)
            new_summary = f"{existing_summary}\n\n{block}".strip() if existing_summary else block

        if len(new_summary) > 3600:
            new_summary = _trim_structured_summary(new_summary, max_chars=3600)

        conversation.rolling_summary = new_summary
        if summarized_count_override is not None:
            conversation.summarized_up_to_seq = max(
                int(conversation.summarized_up_to_seq or 0),
                int(summarized_count_override),
            )
        else:
            conversation.summarized_up_to_seq = max(
                int(conversation.summarized_up_to_seq or 0),
                max_seq if max_seq > (conversation.summarized_up_to_seq or 0) else (conversation.summarized_up_to_seq or 0) + len(messages_to_compact),
            )
        conversation.updated_at = int(time.time() * 1000)
        await session.commit()
        return new_summary

    async def rename_conversation(
        self,
        session: AsyncSession,
        conversation_id: str,
        title: str,
        project_id: Optional[str] = None,
    ) -> Optional[Conversation]:
        conv = await self.get_conversation(session, conversation_id, project_id=project_id)
        if not conv:
            return None
        cleaned = " ".join(title.split()).strip()
        if cleaned:
            conv.title = cleaned[:120]
            conv.updated_at = int(time.time() * 1000)
            await session.commit()
            await session.refresh(conv)
        return conv

    async def clear_conversation_messages(
        self,
        session: AsyncSession,
        conversation_id: str,
        project_id: Optional[str] = None,
    ) -> bool:
        conv = await self.get_conversation(session, conversation_id, project_id=project_id)
        if not conv:
            return False
        await session.execute(delete(Message).where(Message.conversation_id == conv.id))
        conv.rolling_summary = ""
        conv.summarized_up_to_seq = 0
        conv.updated_at = int(time.time() * 1000)
        await session.commit()
        return True

    async def reset_rolling_summary(
        self,
        session: AsyncSession,
        conversation_id: str,
        project_id: Optional[str] = None,
    ) -> bool:
        conv = await self.get_conversation(session, conversation_id, project_id=project_id)
        if not conv:
            return False
        conv.rolling_summary = ""
        conv.summarized_up_to_seq = 0
        conv.updated_at = int(time.time() * 1000)
        await session.commit()
        return True

    async def delete_conversation(
        self,
        session: AsyncSession,
        conversation_id: str,
        project_id: Optional[str] = None,
    ) -> bool:
        conv = await self.get_conversation(
            session, conversation_id, project_id=project_id
        )
        if not conv:
            return False
        await session.delete(conv)
        await session.commit()
        return True

    async def import_conversations(
        self,
        session: AsyncSession,
        project_id: Optional[str],
        conversations_data: List[Dict[str, Any]],
    ) -> int:
        imported = 0
        for c_data in conversations_data:
            cid = c_data.get("id") or str(uuid.uuid4())
            existing = await self.get_conversation(session, cid)
            if existing:
                continue
            now_ms = int(time.time() * 1000)
            conv = Conversation(
                id=cid,
                project_id=project_id,
                title=c_data.get("title") or "Imported Conversation",
                rolling_summary="",
                summarized_up_to_seq=0,
                created_at=c_data.get("createdAt") or now_ms,
                updated_at=c_data.get("updatedAt") or now_ms,
            )
            session.add(conv)
            await session.flush()

            messages = c_data.get("messages") or []
            for idx, m_data in enumerate(messages, start=1):
                role = m_data.get("role", "user")
                if role not in ("system", "user", "assistant"):
                    role = "user"
                content = m_data.get("content", "")
                if not content:
                    continue
                msg = Message(
                    id=m_data.get("id") or str(uuid.uuid4()),
                    conversation_id=conv.id,
                    project_id=project_id,
                    seq_num=idx,
                    role=role,
                    task_type="answer",
                    authority_tier="ephemeral_brainstorm",
                    content=content,
                    created_at=m_data.get("timestamp") or now_ms,
                )
                session.add(msg)
            imported += 1

        if imported > 0:
            await session.commit()
        return imported


conversation_service = ConversationService()
