import asyncio
import logging
from typing import Dict, Optional, Tuple
from sqlalchemy import select

from ai.providers.options import AIRequestOptions
from database.database import async_session
from models.document import DocumentChunk, WorkspaceDocument
from repositories.provider_repository import ProviderRepository
from services.ai_service import AIService
from services.prompt_budgeter import active_stream_tracker

logger = logging.getLogger(__name__)


class BackgroundAbstractWorker:
    """Debounced, hash-gated background worker for Tier 0 document abstracts.

    - Debounces per (project_id, document_id) (45s default) so rapid saves/typing never spam GPU/BYOK.
    - Waits until any active foreground user LLM stream is idle before invoking the Utility Model.
    - Skips generation when `summary_hash == content_hash`.
    """

    def __init__(self, debounce_seconds: float = 45.0) -> None:
        self.debounce_seconds = debounce_seconds
        self._timers: Dict[Tuple[str, str], asyncio.Task] = {}
        self._enabled: bool = True

    def enqueue_document(self, project_id: str, document_id: str) -> None:
        if not self._enabled or not project_id or not document_id:
            return
        key = (project_id, document_id)
        existing = self._timers.get(key)
        if existing and not existing.done():
            existing.cancel()
        try:
            loop = asyncio.get_running_loop()
            self._timers[key] = loop.create_task(self._debounced_generate(key))
        except RuntimeError:
            pass

    async def _debounced_generate(self, key: Tuple[str, str]) -> None:
        try:
            await asyncio.sleep(self.debounce_seconds)
            await active_stream_tracker.wait_until_idle(timeout=60.0)
            await self.generate_abstract_for_document(key[0], key[1])
        except asyncio.CancelledError:
            return
        except Exception as exc:
            logger.debug("Background abstract skipped for %s: %s", key, exc)
        finally:
            if self._timers.get(key) is asyncio.current_task():
                self._timers.pop(key, None)

    async def generate_abstract_for_document(
        self,
        project_id: str,
        document_id: str,
        session_factory=async_session,
        utility_provider=None,
    ) -> Optional[str]:
        async with session_factory() as session:
            doc_res = await session.execute(
                select(WorkspaceDocument).where(
                    WorkspaceDocument.project_id == project_id,
                    WorkspaceDocument.id == document_id,
                )
            )
            doc = doc_res.scalars().first()
            if doc is None:
                return None
            if doc.summary_hash and doc.summary_hash == doc.content_hash:
                return doc.summary_text

            chunk_res = await session.execute(
                select(DocumentChunk.content)
                .where(DocumentChunk.document_id == doc.id)
                .order_by(DocumentChunk.chunk_index.asc())
                .limit(4)
            )
            excerpts = [c.strip() for c in chunk_res.scalars().all() if c and c.strip()]
            if not excerpts:
                return doc.summary_text

            provider = utility_provider
            if provider is None:
                ai_svc = AIService(ProviderRepository(session))
                provider = await ai_svc.get_utility_provider_if_quota_allows(
                    session=session, min_cloud_reserve_pct=15.0
                )
                if provider is None:
                    logger.debug(
                        "Background abstract skipped: cloud utility model below 15%% reserve or exhausted."
                    )
                    return doc.summary_text

            sample = "\n\n".join(excerpts)[:3200]
            messages = [
                {
                    "role": "system",
                    "content": (
                        "Write a factual 1-2 sentence abstract (max 35 words) describing what this document "
                        "contains (key scenes, characters, topics, or notes). Output ONLY the abstract."
                    ),
                },
                {
                    "role": "user",
                    "content": f"File: {doc.relative_path}\n\n{sample}",
                },
            ]
            opts = AIRequestOptions(temperature=0.1, max_tokens=90, think=False)
            raw = await provider.chat(messages, options=opts)
            cleaned = " ".join((raw or "").strip().split())
            if cleaned:
                if len(cleaned) > 260:
                    cleaned = cleaned[:257].rstrip() + "..."
                doc.summary_text = cleaned
                doc.summary_hash = doc.content_hash
                await session.commit()
                return cleaned
            return doc.summary_text


abstract_worker = BackgroundAbstractWorker()
