import time
import uuid
from typing import TYPE_CHECKING, Optional
from sqlalchemy import Boolean, ForeignKey, Integer, LargeBinary, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship
from database.database import Base

if TYPE_CHECKING:
    from models.project import Project


class ProjectMemory(Base):
    __tablename__ = "project_memories"

    id: Mapped[str] = mapped_column(
        String, primary_key=True, default=lambda: str(uuid.uuid4())
    )
    project_id: Mapped[str] = mapped_column(
        String, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True
    )
    category: Mapped[str] = mapped_column(String, nullable=False)
    # Categories: 'constraint', 'character', 'worldbuilding', 'plot_decision', 'terminology', 'research_fact', 'style_preference'
    subject: Mapped[str] = mapped_column(String, nullable=False, index=True)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    authority: Mapped[str] = mapped_column(String, default="user_confirmed")
    # Authority: 'user_confirmed', 'ai_proposed'
    priority: Mapped[str] = mapped_column(String, default="retrievable")
    # Priority: 'always_on', 'retrievable'
    status: Mapped[str] = mapped_column(String, default="active")
    # Status: 'active', 'superseded', 'rejected'
    content_hash: Mapped[str] = mapped_column(String, default="")
    embedding_blob: Mapped[Optional[bytes]] = mapped_column(LargeBinary, nullable=True)
    embedding_model: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    source_type: Mapped[str] = mapped_column(String, default="manual")
    # Source: 'message', 'document', 'manual'
    source_id: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    source_quote: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    supersedes_id: Mapped[Optional[str]] = mapped_column(
        String, ForeignKey("project_memories.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[int] = mapped_column(
        Integer, default=lambda: int(time.time() * 1000)
    )
    updated_at: Mapped[int] = mapped_column(
        Integer, default=lambda: int(time.time() * 1000)
    )

    project: Mapped["Project"] = relationship("Project", back_populates="memories")


class ProjectContextPin(Base):
    __tablename__ = "project_context_pins"
    __table_args__ = (
        UniqueConstraint("project_id", "relative_path", name="uq_project_pin_path"),
    )

    id: Mapped[str] = mapped_column(
        String, primary_key=True, default=lambda: str(uuid.uuid4())
    )
    project_id: Mapped[str] = mapped_column(
        String, ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True
    )
    relative_path: Mapped[str] = mapped_column(String, nullable=False)
    is_external: Mapped[bool] = mapped_column(Boolean, default=False)
    external_content: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[int] = mapped_column(
        Integer, default=lambda: int(time.time() * 1000)
    )

    project: Mapped["Project"] = relationship("Project", back_populates="context_pins")
