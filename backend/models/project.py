import time
import uuid
from typing import TYPE_CHECKING, List, Optional
from sqlalchemy import Boolean, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship
from database.database import Base

if TYPE_CHECKING:
    from models.document import WorkspaceDocument
    from models.conversation import Conversation
    from models.memory import ProjectMemory, ProjectContextPin


class Project(Base):
    __tablename__ = "projects"

    id: Mapped[str] = mapped_column(
        String, primary_key=True, default=lambda: str(uuid.uuid4())
    )
    name: Mapped[str] = mapped_column(String, nullable=False)
    root_folder_name: Mapped[str] = mapped_column(String, nullable=False)
    workspace_path: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    system_instructions: Mapped[str] = mapped_column(Text, default="")
    default_active_doc_context: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[int] = mapped_column(
        Integer, default=lambda: int(time.time() * 1000)
    )
    updated_at: Mapped[int] = mapped_column(
        Integer, default=lambda: int(time.time() * 1000)
    )

    documents: Mapped[List["WorkspaceDocument"]] = relationship(
        "WorkspaceDocument", back_populates="project", cascade="all, delete-orphan"
    )
    conversations: Mapped[List["Conversation"]] = relationship(
        "Conversation", back_populates="project", cascade="all, delete-orphan"
    )
    memories: Mapped[List["ProjectMemory"]] = relationship(
        "ProjectMemory", back_populates="project", cascade="all, delete-orphan"
    )
    context_pins: Mapped[List["ProjectContextPin"]] = relationship(
        "ProjectContextPin", back_populates="project", cascade="all, delete-orphan"
    )
