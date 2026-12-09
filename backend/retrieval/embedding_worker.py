import asyncio
import logging
from typing import Optional
from database.database import async_session
from retrieval.vector_service import vector_search_service

logger = logging.getLogger(__name__)


class BackgroundEmbeddingWorker:
    """Non-blocking background queue that embeds unembedded DocumentChunks on CPU.

    Ensures sync_document returns immediately while semantic vectors are populated
    asynchronously without evicting the active generation LLM from GPU VRAM.
    """

    def __init__(self, debounce_seconds: float = 0.5):
        self.debounce_seconds = debounce_seconds
        self._pending_projects: set[str] = set()
        self._task: Optional[asyncio.Task] = None
        self._enabled: bool = True

    def enqueue_project(
        self,
        project_id: str,
        base_url: str = "http://localhost:11434",
        model_name: str = "nomic-embed-text",
    ) -> None:
        if not self._enabled or not project_id:
            return
        self._pending_projects.add(project_id)
        try:
            loop = asyncio.get_running_loop()
            if self._task is None or self._task.done():
                self._task = loop.create_task(
                    self._process_queue(base_url=base_url, model_name=model_name)
                )
        except RuntimeError:
            # No running event loop
            pass

    async def _process_queue(
        self,
        base_url: str = "http://localhost:11434",
        model_name: str = "nomic-embed-text",
    ) -> None:
        await asyncio.sleep(self.debounce_seconds)
        from ai.providers.ollama_provider import OllamaProvider

        while self._pending_projects:
            project_id = self._pending_projects.pop()
            try:
                provider = OllamaProvider(base_url=base_url, model=model_name)

                async def _embed_fn(texts: list[str]) -> list[list[float]]:
                    return await provider.embed(
                        texts, model=model_name, cpu_only=True
                    )

                async with async_session() as session:
                    await vector_search_service.embed_project_chunks(
                        session=session,
                        project_id=project_id,
                        embed_fn=_embed_fn,
                        model_name=model_name,
                        batch_size=16,
                    )
                    await vector_search_service.embed_project_memories(
                        session=session,
                        project_id=project_id,
                        embed_fn=_embed_fn,
                        model_name=model_name,
                        batch_size=16,
                    )
            except Exception as exc:
                logger.debug(
                    "Background embedding skipped for project %s: %s",
                    project_id,
                    exc,
                )


embedding_worker = BackgroundEmbeddingWorker()
