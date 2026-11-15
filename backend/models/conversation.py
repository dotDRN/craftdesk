import time
import uuid
from typing import TYPE_CHECKING, List, Optional
from sqlalchemy import ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship
from database.database import Base

if TYPE_CHECKING:
    from models.project import Project


class Conversation(Base):
    __tablename__ = "conversations"

    id: Mapped[str] = mapped_column(
        String, primary_key=True, default=lambda: str(uuid.uuid4())
    )
    project_id: Mapped[Optional[str]] = mapped_column(
        String, ForeignKey("projects.id", ondelete="SET NULL"), nullable=True, index=True
    )
    title: Mapped[str] = mapped_column(String, default="New Conversation")
    rolling_summary: Mapped[str] = mapped_column(Text, default="")
    summarized_up_to_seq: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[int] = mapped_column(
        Integer, default=lambda: int(time.time() * 1000)
    )
    updated_at: Mapped[int] = mapped_column(
        Integer, default=lambda: int(time.time() * 1000)
    )

    project: Mapped[Optional["Project"]] = relationship(
        "Project", back_populates="conversations"
    )
    messages: Mapped[List["Message"]] = relationship(
        "Message", back_populates="conversation", cascade="all, delete-orphan", order_by="Message.seq_num"
    )


class Message(Base):
    __tablename__ = "messages"

    id: Mapped[str] = mapped_column(
        String, primary_key=True, default=lambda: str(uuid.uuid4())
    )
    conversation_id: Mapped[str] = mapped_column(
        String, ForeignKey("conversations.id", ondelete="CASCADE"), nullable=False, index=True
    )
    project_id: Mapped[Optional[str]] = mapped_column(
        String, ForeignKey("projects.id", ondelete="SET NULL"), nullable=True, index=True
    )
    seq_num: Mapped[int] = mapped_column(Integer, nullable=False)
    role: Mapped[str] = mapped_column(String, nullable=False)  # 'system', 'user', 'assistant'
    task_type: Mapped[str] = mapped_column(String, default="answer")
    authority_tier: Mapped[str] = mapped_column(String, default="ephemeral_brainstorm")
    content: Mapped[str] = mapped_column(Text, nullable=False)
    active_document_path: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    context_receipt_json: Mapped[str] = mapped_column(Text, default="{}")
    proposal_json: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[int] = mapped_column(
        Integer, default=lambda: int(time.time() * 1000)
    )

    conversation: Mapped["Conversation"] = relationship("Conversation", back_populates="messages")
