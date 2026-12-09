import uuid
from typing import Optional
from sqlalchemy import String, Boolean, Integer, Float, select, text, event
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker, AsyncSession
from config.settings import settings

# Engine
engine = create_async_engine(settings.database_url, echo=False)

# Session factory
async_session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)


# Enable SQLite WAL mode, foreign keys, and 5000ms busy timeout
@event.listens_for(engine.sync_engine, "connect")
def set_sqlite_pragma(dbapi_connection, connection_record):
    cursor = dbapi_connection.cursor()
    try:
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.execute("PRAGMA synchronous=NORMAL")
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.execute("PRAGMA busy_timeout=5000")
    finally:
        cursor.close()


class Base(DeclarativeBase):
    pass


class AIProvider(Base):
    __tablename__ = "ai_providers"
    id: Mapped[str] = mapped_column(
        String, primary_key=True, default=lambda: str(uuid.uuid4())
    )
    name: Mapped[str] = mapped_column(String, nullable=False)
    provider_type: Mapped[str] = mapped_column(
        String, nullable=False
    )  # e.g. 'ollama', 'openai_compatible'
    base_url: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    api_key: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    default_model: Mapped[str] = mapped_column(String, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=False)
    context_window: Mapped[Optional[int]] = mapped_column(
        Integer, nullable=True, default=12288
    )
    utility_model: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    is_utility: Mapped[bool] = mapped_column(Boolean, default=False)
    enabled_models: Mapped[Optional[str]] = mapped_column(String, nullable=True)
    fallback_priority: Mapped[int] = mapped_column(Integer, default=100)
    budget_type: Mapped[str] = mapped_column(String, default="none")
    budget_limit: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    budget_period: Mapped[str] = mapped_column(String, default="monthly")


FTS5_INITIALIZATION_STATEMENTS = [
    """
    CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(
        heading_breadcrumb,
        content,
        content='document_chunks',
        content_rowid='id',
        tokenize='porter unicode61'
    )
    """,
    """
    CREATE TRIGGER IF NOT EXISTS chunks_ai AFTER INSERT ON document_chunks BEGIN
        INSERT INTO chunks_fts(rowid, heading_breadcrumb, content)
        VALUES (new.id, new.heading_breadcrumb, new.content);
    END
    """,
    """
    CREATE TRIGGER IF NOT EXISTS chunks_ad AFTER DELETE ON document_chunks BEGIN
        INSERT INTO chunks_fts(chunks_fts, rowid, heading_breadcrumb, content)
        VALUES ('delete', old.id, old.heading_breadcrumb, old.content);
    END
    """,
    """
    CREATE TRIGGER IF NOT EXISTS chunks_au AFTER UPDATE ON document_chunks BEGIN
        INSERT INTO chunks_fts(chunks_fts, rowid, heading_breadcrumb, content)
        VALUES ('delete', old.id, old.heading_breadcrumb, old.content);
        INSERT INTO chunks_fts(rowid, heading_breadcrumb, content)
        VALUES (new.id, new.heading_breadcrumb, new.content);
    END
    """,
    """
    CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
        content,
        tokenize='porter unicode61'
    )
    """,
    """
    CREATE TRIGGER IF NOT EXISTS messages_ai AFTER INSERT ON messages BEGIN
        INSERT INTO messages_fts(rowid, content)
        VALUES (new.rowid, new.content);
    END
    """,
    """
    CREATE TRIGGER IF NOT EXISTS messages_ad AFTER DELETE ON messages BEGIN
        DELETE FROM messages_fts WHERE rowid = old.rowid;
    END
    """,
    """
    CREATE TRIGGER IF NOT EXISTS messages_au AFTER UPDATE ON messages BEGIN
        DELETE FROM messages_fts WHERE rowid = old.rowid;
        INSERT INTO messages_fts(rowid, content)
        VALUES (new.rowid, new.content);
    END
    """,
    """
    CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(
        subject,
        content,
        tokenize='porter unicode61'
    )
    """,
    """
    CREATE TRIGGER IF NOT EXISTS memories_ai AFTER INSERT ON project_memories BEGIN
        INSERT INTO memories_fts(rowid, subject, content)
        VALUES (new.rowid, new.subject, new.content);
    END
    """,
    """
    CREATE TRIGGER IF NOT EXISTS memories_ad AFTER DELETE ON project_memories BEGIN
        DELETE FROM memories_fts WHERE rowid = old.rowid;
    END
    """,
    """
    CREATE TRIGGER IF NOT EXISTS memories_au AFTER UPDATE ON project_memories BEGIN
        DELETE FROM memories_fts WHERE rowid = old.rowid;
        INSERT INTO memories_fts(rowid, subject, content)
        VALUES (new.rowid, new.subject, new.content);
    END
    """,
]


_COLUMN_MIGRATIONS = {
    "ai_providers": [
        ("context_window", "INTEGER DEFAULT 12288"),
        ("utility_model", "TEXT"),
        ("is_utility", "BOOLEAN DEFAULT 0"),
        ("enabled_models", "TEXT"),
        ("fallback_priority", "INTEGER DEFAULT 100"),
        ("budget_type", "TEXT DEFAULT 'none'"),
        ("budget_limit", "REAL"),
        ("budget_period", "TEXT DEFAULT 'monthly'"),
    ],
    "workspace_documents": [
        ("summary_text", "TEXT DEFAULT ''"),
        ("summary_hash", "TEXT DEFAULT ''"),
    ],
    "project_memories": [
        ("priority", "TEXT DEFAULT 'retrievable'"),
        ("content_hash", "TEXT DEFAULT ''"),
        ("embedding_blob", "BLOB"),
        ("embedding_model", "TEXT"),
    ],
}


async def _apply_column_migrations(conn) -> None:
    """Idempotently adds new columns to existing SQLite tables on startup."""
    for table_name, columns in _COLUMN_MIGRATIONS.items():
        res = await conn.execute(text(f"PRAGMA table_info({table_name})"))
        existing_cols = {row[1] for row in res.fetchall()}
        if not existing_cols:
            continue
        for col_name, col_def in columns:
            if col_name not in existing_cols:
                await conn.execute(
                    text(f"ALTER TABLE {table_name} ADD COLUMN {col_name} {col_def}")
                )


async def _backfill_memories_fts(conn) -> None:
    """Backfills memories_fts from existing project_memories rows when empty."""
    try:
        fts_cnt_res = await conn.execute(text("SELECT COUNT(*) FROM memories_fts"))
        fts_cnt = int(fts_cnt_res.scalar() or 0)
        if fts_cnt == 0:
            await conn.execute(
                text(
                    "INSERT INTO memories_fts(rowid, subject, content) "
                    "SELECT rowid, subject, content FROM project_memories"
                )
            )
    except Exception:
        pass


async def init_db():
    # Import all models to register them on Base.metadata
    import models  # noqa: F401

    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        await _apply_column_migrations(conn)
        # Execute FTS5 and trigger statements
        for stmt in FTS5_INITIALIZATION_STATEMENTS:
            clean_stmt = stmt.strip()
            if clean_stmt:
                await conn.execute(text(clean_stmt))
        await _backfill_memories_fts(conn)

    async with async_session() as session:
        result = await session.execute(select(AIProvider))
        existing = result.scalars().first()
        if existing is None:
            default_provider = AIProvider(
                name="Local Ollama",
                provider_type="ollama",
                base_url=settings.ollama_url
                or settings.ollama_base_url
                or "http://localhost:11434",
                default_model=settings.model_name or "qwen3:8b",
                is_active=True,
            )
            session.add(default_provider)
            await session.commit()
