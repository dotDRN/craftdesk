import uuid
from typing import Optional
from sqlalchemy import String, Boolean, select
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker, AsyncSession
from config.settings import settings

# Engine
engine = create_async_engine(settings.database_url, echo=False)

# Session factory
async_session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)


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


async def init_db():
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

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

