import json
import time
import uuid
from typing import Any, Dict, List, Optional, Tuple
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from models.conversation import Conversation, Message


def _derive_title(content: str) -> str:
    cleaned = " ".join(content.split()).strip()
    if not cleaned:
        return "New Conversation"
    return f"{cleaned[:42].strip()}..." if len(cleaned) > 42 else cleaned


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
        if conversation_id and conversation_id.strip():
            res = await session.execute(
                select(Conversation).where(Conversation.id == conversation_id.strip())
            )
            conv = res.scalars().first()
            if conv:
                if project_id and not conv.project_id:
                    conv.project_id = project_id
                    conv.updated_at = now_ms
                    await session.commit()
                return conv

        # If no conversation_id provided but project_id exists, check for latest conversation
        if not conversation_id and project_id and project_id.strip():
            res = await session.execute(
                select(Conversation)
                .where(Conversation.project_id == project_id.strip())
                .order_by(Conversation.updated_at.desc())
            )
            existing_conv = res.scalars().first()
            if existing_conv:
                return existing_conv

        new_conv = Conversation(
            id=conversation_id.strip()
            if conversation_id and conversation_id.strip()
            else str(uuid.uuid4()),
            project_id=project_id.strip() if project_id and project_id.strip() else None,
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
        stmt = select(Conversation)
        if project_id and project_id.strip():
            stmt = stmt.where(Conversation.project_id == project_id.strip())
        stmt = stmt.order_by(Conversation.updated_at.desc())
        res = await session.execute(stmt)
        return list(res.scalars().all())

    async def get_conversation(
        self, session: AsyncSession, conversation_id: str
    ) -> Optional[Conversation]:
        res = await session.execute(
            select(Conversation).where(Conversation.id == conversation_id)
        )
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
    ) -> Tuple[Optional[Conversation], List[Message]]:
        """Retrieves the active conversation and recent verbatim turns across the project for universal episodic memory."""
        conv: Optional[Conversation] = None
        if conversation_id and conversation_id.strip():
            res = await session.execute(
                select(Conversation).where(Conversation.id == conversation_id.strip())
            )
            conv = res.scalars().first()
        if not conv and project_id and project_id.strip():
            res = await session.execute(
                select(Conversation)
                .where(Conversation.project_id == project_id.strip())
                .order_by(Conversation.updated_at.desc())
            )
            conv = res.scalars().first()

        recent_desc: List[Message] = []
        seen_msg_ids: set[str] = set()

        if conv:
            res = await session.execute(
                select(Message)
                .where(Message.conversation_id == conv.id)
                .order_by(Message.seq_num.desc())
                .limit(limit)
            )
            for m in res.scalars().all():
                recent_desc.append(m)
                seen_msg_ids.add(m.id)

        # Also include recent project-wide messages from other threads if budget allows
        if project_id and project_id.strip() and len(recent_desc) < limit:
            remaining = limit - len(recent_desc)
            proj_msgs_res = await session.execute(
                select(Message)
                .where(Message.project_id == project_id.strip())
                .order_by(Message.created_at.desc(), Message.seq_num.desc())
                .limit(limit * 2)
            )
            for pm in proj_msgs_res.scalars().all():
                if pm.id not in seen_msg_ids:
                    recent_desc.append(pm)
                    seen_msg_ids.add(pm.id)
                    if len(recent_desc) >= limit + remaining:
                        break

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

        # Maintain rolling summary for older turns when conversation exceeds 10 messages
        if next_seq > 10 and (next_seq - conv.summarized_up_to_seq) >= 6:
            old_msgs_res = await session.execute(
                select(Message)
                .where(
                    Message.conversation_id == conv.id,
                    Message.seq_num > conv.summarized_up_to_seq,
                    Message.seq_num <= next_seq - 6,
                )
                .order_by(Message.seq_num.asc())
            )
            old_msgs = list(old_msgs_res.scalars().all())
            if old_msgs:
                snippets = []
                for om in old_msgs:
                    preview = " ".join(om.content.split())[:160]
                    snippets.append(f"- {om.role.capitalize()} ({om.task_type}): {preview}")
                new_block = "\n".join(snippets)
                conv.rolling_summary = (
                    f"{conv.rolling_summary}\n{new_block}".strip()[-2000:]
                )
                conv.summarized_up_to_seq = old_msgs[-1].seq_num

        await session.commit()
        await session.refresh(msg)
        return msg

    async def delete_conversation(
        self, session: AsyncSession, conversation_id: str
    ) -> bool:
        conv = await self.get_conversation(session, conversation_id)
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
