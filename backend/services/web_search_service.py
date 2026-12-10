import os
import re
from dataclasses import asdict, dataclass
from typing import Any, Awaitable, Callable, Dict, List, Optional
from urllib.parse import quote_plus
import httpx

from services.runtime_settings_service import get_cached_runtime_settings


@dataclass
class WebSearchResultItem:
    title: str
    url: str
    snippet: str
    source: str = "web"

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


WebSearchCallback = Callable[[str, int], Awaitable[List[WebSearchResultItem]]]


class WebSearchService:
    """Privacy-preserving online research service with zero-config Wikipedia/DDG fallback.

    Distills factual search queries from user prompts without leaking manuscript prose,
    and supports optional SearXNG or Tavily backends when configured.
    """

    EDITORIAL_PREFIX_REGEX = re.compile(
        r"^(?:please\s+)?(?:search\s+(?:online|the\s+web)\s+(?:for|about)\s+|"
        r"look\s+up\s+|find\s+(?:out\s+)?(?:online\s+)?(?:information\s+(?:on|about)\s+)?|"
        r"fact[- ]?check\s+|research\s+|what\s+is\s+|who\s+was\s+|when\s+did\s+)",
        re.IGNORECASE,
    )

    def distill_query(self, prompt: str, selection: Optional[str] = None) -> str:
        """Extracts a clean factual search query without sending private manuscript text."""
        raw = (prompt or "").strip()
        if not raw and selection:
            raw = selection.strip()[:120]
        if not raw:
            return ""

        cleaned = self.EDITORIAL_PREFIX_REGEX.sub("", raw).strip()
        # Strip trailing editorial clauses like "and rewrite this paragraph"
        cleaned = re.split(
            r"\b(?:and\s+(?:rewrite|edit|update|apply|make\s+this|use\s+it))\b",
            cleaned,
            flags=re.IGNORECASE,
        )[0].strip(" .,;?!\"'")
        return (cleaned or raw)[:200]

    _mock_search_fn: Optional[WebSearchCallback] = None

    def set_mock_search_fn(self, fn: Optional[WebSearchCallback]) -> None:
        self._mock_search_fn = fn

    async def search(
        self,
        query: str,
        max_results: Optional[int] = None,
        search_fn: Optional[WebSearchCallback] = None,
    ) -> List[WebSearchResultItem]:
        effective_max = (
            max_results
            if max_results is not None
            else get_cached_runtime_settings().web_search_max_results
        )
        distilled = self.distill_query(query)
        if not distilled:
            return []

        effective_fn = search_fn or self._mock_search_fn
        if effective_fn is not None:
            try:
                return await effective_fn(distilled, effective_max)
            except Exception:
                return []

        # 1. Optional SearXNG instance
        searxng_url = os.environ.get("SEARXNG_URL", "").strip()
        if searxng_url:
            res = await self._search_searxng(searxng_url, distilled, effective_max)
            if res:
                return res

        # 2. Optional Tavily API
        tavily_key = os.environ.get("TAVILY_API_KEY", "").strip()
        if tavily_key:
            res = await self._search_tavily(tavily_key, distilled, effective_max)
            if res:
                return res

        # 3. Zero-config DuckDuckGo Instant Answer + Wikipedia REST search
        results: List[WebSearchResultItem] = []
        ddg_items = await self._search_ddg_instant(distilled, effective_max)
        results.extend(ddg_items)

        if len(results) < effective_max:
            wiki_items = await self._search_wikipedia(
                distilled, effective_max - len(results)
            )
            seen_urls = {r.url for r in results}
            for w in wiki_items:
                if w.url not in seen_urls:
                    results.append(w)
                    seen_urls.add(w.url)

        return results[:effective_max]

    async def _search_searxng(
        self, base_url: str, query: str, max_results: int
    ) -> List[WebSearchResultItem]:
        try:
            url = f"{base_url.rstrip('/')}/search?q={quote_plus(query)}&format=json"
            async with httpx.AsyncClient(timeout=5.0) as client:
                resp = await client.get(url)
                resp.raise_for_status()
                data = resp.json()
                items: List[WebSearchResultItem] = []
                for r in (data.get("results") or [])[:max_results]:
                    title = str(r.get("title", "")).strip()
                    href = str(r.get("url", "")).strip()
                    snippet = str(r.get("content", "")).strip()
                    if title and snippet:
                        items.append(
                            WebSearchResultItem(
                                title=title,
                                url=href,
                                snippet=snippet,
                                source="searxng",
                            )
                        )
                return items
        except Exception:
            return []

    async def _search_tavily(
        self, api_key: str, query: str, max_results: int
    ) -> List[WebSearchResultItem]:
        try:
            async with httpx.AsyncClient(timeout=6.0) as client:
                resp = await client.post(
                    "https://api.tavily.com/search",
                    json={
                        "api_key": api_key,
                        "query": query,
                        "max_results": max_results,
                    },
                )
                resp.raise_for_status()
                data = resp.json()
                items: List[WebSearchResultItem] = []
                for r in (data.get("results") or [])[:max_results]:
                    title = str(r.get("title", "")).strip()
                    href = str(r.get("url", "")).strip()
                    snippet = str(r.get("content", "")).strip()
                    if title and snippet:
                        items.append(
                            WebSearchResultItem(
                                title=title,
                                url=href,
                                snippet=snippet,
                                source="tavily",
                            )
                        )
                return items
        except Exception:
            return []

    async def _search_ddg_instant(
        self, query: str, max_results: int
    ) -> List[WebSearchResultItem]:
        try:
            url = f"https://api.duckduckgo.com/?q={quote_plus(query)}&format=json&no_html=1&skip_disambig=1"
            async with httpx.AsyncClient(timeout=4.0) as client:
                resp = await client.get(url)
                resp.raise_for_status()
                data = resp.json()
                items: List[WebSearchResultItem] = []
                abstract = str(data.get("AbstractText") or "").strip()
                abstract_url = str(data.get("AbstractURL") or "").strip()
                heading = str(data.get("Heading") or query).strip()
                if abstract:
                    items.append(
                        WebSearchResultItem(
                            title=heading,
                            url=abstract_url or "https://duckduckgo.com",
                            snippet=abstract,
                            source="duckduckgo",
                        )
                    )
                for topic in (data.get("RelatedTopics") or []):
                    if len(items) >= max_results:
                        break
                    if isinstance(topic, dict) and topic.get("Text"):
                        t_text = str(topic["Text"]).strip()
                        t_url = str(topic.get("FirstURL") or "").strip()
                        items.append(
                            WebSearchResultItem(
                                title=t_text[:60],
                                url=t_url,
                                snippet=t_text,
                                source="duckduckgo",
                            )
                        )
                return items
        except Exception:
            return []

    async def _search_wikipedia(
        self, query: str, max_results: int
    ) -> List[WebSearchResultItem]:
        try:
            url = (
                "https://en.wikipedia.org/w/api.php"
                f"?action=query&list=search&srsearch={quote_plus(query)}"
                f"&srlimit={max_results}&format=json&utf8=1"
            )
            headers = {"User-Agent": "LocalAIWritingStudio/1.0 (Local Research Tool)"}
            async with httpx.AsyncClient(timeout=4.5, headers=headers) as client:
                resp = await client.get(url)
                resp.raise_for_status()
                data = resp.json()
                search_list = data.get("query", {}).get("search", [])
                items: List[WebSearchResultItem] = []
                for entry in search_list[:max_results]:
                    title = str(entry.get("title", "")).strip()
                    raw_snippet = str(entry.get("snippet", ""))
                    clean_snippet = re.sub(r"<[^>]+>", "", raw_snippet).strip()
                    if title and clean_snippet:
                        page_url = f"https://en.wikipedia.org/wiki/{quote_plus(title.replace(' ', '_'))}"
                        items.append(
                            WebSearchResultItem(
                                title=f"Wikipedia: {title}",
                                url=page_url,
                                snippet=clean_snippet,
                                source="wikipedia",
                            )
                        )
                return items
        except Exception:
            return []


web_search_service = WebSearchService()
