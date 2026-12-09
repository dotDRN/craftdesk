from dataclasses import dataclass, field
import time
from typing import Any, Dict, List, Optional
import uuid


@dataclass
class AgentRunSession:
    run_id: str
    messages: List[Dict[str, Any]]
    tool_categories: List[str]
    excluded_domains: List[str]
    project_id: Optional[str]
    conversation_id: Optional[str]
    active_doc_path: Optional[str]
    original_prompt: str
    step_count: int = 1
    max_steps: int = 6
    use_fallback_mode: bool = False
    permissions: Dict[str, Any] = field(default_factory=dict)
    pending_call_ids: List[str] = field(default_factory=list)
    attached_filenames: List[str] = field(default_factory=list)
    tool_names: Optional[List[str]] = None
    persist_to_chat: bool = True
    context_window: int = 12288
    provider_id: Optional[str] = None
    model: Optional[str] = None
    created_at: float = field(default_factory=time.time)
    updated_at: float = field(default_factory=time.time)


class AgentSessionService:
    """In-memory TTL store for active multi-step agent tool-calling runs."""

    TTL_SECONDS = 600.0
    HARD_MAX_STEPS = 12

    def __init__(self) -> None:
        self._sessions: Dict[str, AgentRunSession] = {}

    def _prune_expired(self) -> None:
        now = time.time()
        expired = [
            rid
            for rid, sess in self._sessions.items()
            if (now - sess.updated_at) > self.TTL_SECONDS
        ]
        for rid in expired:
            self._sessions.pop(rid, None)

    def create_session(
        self,
        *,
        messages: List[Dict[str, Any]],
        tool_categories: List[str],
        excluded_domains: List[str],
        project_id: Optional[str],
        conversation_id: Optional[str],
        active_doc_path: Optional[str],
        original_prompt: str,
        max_steps: int = 6,
        use_fallback_mode: bool = False,
        permissions: Optional[Dict[str, Any]] = None,
        pending_call_ids: Optional[List[str]] = None,
        attached_filenames: Optional[List[str]] = None,
        tool_names: Optional[List[str]] = None,
        persist_to_chat: bool = True,
        context_window: int = 12288,
        provider_id: Optional[str] = None,
        model: Optional[str] = None,
    ) -> AgentRunSession:
        self._prune_expired()
        clamped_max = max(1, min(self.HARD_MAX_STEPS, int(max_steps or 6)))
        run_id = f"run_{uuid.uuid4().hex[:16]}"
        session = AgentRunSession(
            run_id=run_id,
            messages=messages,
            tool_categories=tool_categories,
            excluded_domains=excluded_domains,
            project_id=project_id,
            conversation_id=conversation_id,
            active_doc_path=active_doc_path,
            original_prompt=original_prompt,
            step_count=1,
            max_steps=clamped_max,
            use_fallback_mode=use_fallback_mode,
            permissions=dict(permissions or {}),
            pending_call_ids=list(pending_call_ids or []),
            attached_filenames=list(attached_filenames or []),
            tool_names=list(tool_names) if tool_names is not None else None,
            persist_to_chat=persist_to_chat,
            context_window=max(4096, int(context_window or 12288)),
            provider_id=provider_id,
            model=model,
        )
        self._sessions[run_id] = session
        return session

    def get_session(self, run_id: str) -> Optional[AgentRunSession]:
        self._prune_expired()
        sess = self._sessions.get(run_id)
        if sess:
            sess.updated_at = time.time()
        return sess

    def save_session(self, session: AgentRunSession) -> None:
        session.updated_at = time.time()
        self._sessions[session.run_id] = session

    def delete_session(self, run_id: str) -> None:
        self._sessions.pop(run_id, None)


agent_session_service = AgentSessionService()
