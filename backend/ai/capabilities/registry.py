from dataclasses import dataclass, field
import re
from typing import Dict, List, Optional, Protocol, Tuple
from api.schemas.ai import InteractRequest
from ai.operations import get_operation


@dataclass
class CapabilityPlan:
    capability_id: str  # "edit", "create", "remember", "research", "retrieve", "analyze", "brainstorm", "answer"
    operation_id: Optional[str] = None
    needs_workspace_rag: bool = True
    needs_web_search: bool = False
    web_search_query: Optional[str] = None
    needs_recent_chat: bool = True
    needs_project_canon: bool = True
    emits_proposal: bool = False
    proposal_operation: Optional[str] = None  # "replace_selection" | "insert_at_cursor"
    temperature: float = 0.7
    allow_auto_proposal_tag: bool = False
    extracted_memory: Optional[Tuple[str, str, str]] = None  # (category, subject, content)
    tools_used: List[str] = field(default_factory=list)


class CapabilityHandler(Protocol):
    """Protocol for pluggable AI capabilities in the Universal Orchestrator."""

    id: str
    priority: int
    description: str

    def match(self, req: InteractRequest) -> Optional[CapabilityPlan]:
        """Returns a CapabilityPlan if this handler matches the request, else None."""
        ...


WEB_SEARCH_TRIGGER_REGEX = re.compile(
    r"\b(?:search\s+(?:online|the\s+web|internet)|look\s+up\s+online|"
    r"fact[- ]?check|historically\s+accurate|real[- ]world\s+facts?|"
    r"search\s+for\s+information\s+on|find\s+online)\b",
    re.IGNORECASE,
)

REMEMBER_PREFIX_REGEX = re.compile(
    r"^(?:remember(?:\s+that|\s+this|\s+decision)?|save\s+(?:to\s+)?canon|canon|rule)\s*[:\-]\s*(.+)$",
    re.IGNORECASE | re.DOTALL,
)

IMPERATIVE_EDIT_REGEX = re.compile(
    r"^(?:please\s+)?(?:make|rewrite|tighten|shorten|expand|fix|change|replace|rephrase|"
    r"polish|add|cut|adjust|keep|improve|condense|revise|update|include|incorporate|use|"
    r"turn\s+this|translate|intensify|soften)\b",
    re.IGNORECASE,
)

INTERROGATIVE_REGEX = re.compile(
    r"^(?:what|why|how|when|where|who|which|does|do|did|is|are|was|were|can\s+you\s+explain|tell\s+me)\b",
    re.IGNORECASE,
)

CREATE_INSERT_REGEX = re.compile(
    r"^(?:please\s+)?(?:write\s+a|draft\s+a|insert\s+a|continue\s+(?:the\s+)?(?:scene|story|chapter)|"
    r"generate\s+a\s+(?:paragraph|scene|dialogue|opening|ending)|compose\s+a)\b",
    re.IGNORECASE,
)


def parse_memory_statement(raw_text: str) -> Tuple[str, str, str]:
    """Parses 'Category - Subject: Content' or 'Subject: Content' or freeform statement into (category, subject, content)."""
    cleaned = raw_text.strip()
    match = REMEMBER_PREFIX_REGEX.match(cleaned)
    if match:
        cleaned = match.group(1).strip()

    category = "lore"
    lower = cleaned.lower()
    if any(k in lower for k in ("pov", "tense", "style", "tone", "voice", "rule", "never", "always")):
        category = "style_preference"
    elif any(k in lower for k in ("eyes", "hair", "wears", "born", "character", "personality", "fears", "voice")):
        category = "character"
    elif any(k in lower for k in ("city", "kingdom", "magic", "engine", "world", "law", "empire")):
        category = "worldbuilding"
    elif any(k in lower for k in ("plot", "chapter", "scene", "ending", "twist", "decided")):
        category = "plot_decision"

    if ":" in cleaned:
        parts = cleaned.split(":", 1)
        subj_candidate = parts[0].strip()
        body_candidate = parts[1].strip()
        if 1 <= len(subj_candidate) <= 60 and body_candidate:
            return category, subj_candidate, body_candidate

    # Extract leading noun/subject (first 1-4 words)
    words = cleaned.split()
    subject = " ".join(words[:3]).strip(" .,;:") if words else "General Rule"
    return category, subject, cleaned


class RememberCanonHandler:
    id = "remember"
    priority = 10
    description = "Saves or updates a confirmed rule, character trait, or plot decision in Project Canon."

    def match(self, req: InteractRequest) -> Optional[CapabilityPlan]:
        prompt = req.prompt.strip()
        if req.mode == "remember" or REMEMBER_PREFIX_REGEX.match(prompt):
            cat, subj, content = parse_memory_statement(prompt)
            return CapabilityPlan(
                capability_id="remember",
                needs_workspace_rag=False,
                needs_web_search=False,
                needs_recent_chat=False,
                needs_project_canon=True,
                emits_proposal=False,
                temperature=0.2,
                extracted_memory=(cat, subj, content),
                tools_used=["canon_memory"],
            )
        return None


class EditSelectionHandler:
    id = "edit"
    priority = 20
    description = "Rewrites, polishes, fixes grammar, expands, or condenses selected manuscript text."

    def match(self, req: InteractRequest) -> Optional[CapabilityPlan]:
        has_selection = bool(
            req.editor_scope
            and req.editor_scope.selected_text
            and req.editor_scope.selected_text.strip()
        )
        prompt = req.prompt.strip()

        # 1. Explicit operation_id or mode='edit'
        if req.operation_id or req.mode == "edit":
            op_id = req.operation_id or "rewrite"
            op_def = get_operation(op_id)
            temp = (
                req.temperature
                if req.temperature is not None
                else (op_def.default_temperature if op_def else 0.7)
            )
            return CapabilityPlan(
                capability_id="edit",
                operation_id=op_id,
                emits_proposal=True,
                proposal_operation="replace_selection",
                temperature=temp,
                tools_used=["workspace_rag", "proposal_engine"],
            )

        # 2. Auto mode with active selection and imperative edit instruction
        if req.mode == "auto" and has_selection:
            is_question = bool(INTERROGATIVE_REGEX.match(prompt)) or prompt.endswith("?")
            is_edit_verb = bool(IMPERATIVE_EDIT_REGEX.match(prompt)) or any(
                phrase in prompt.lower()
                for phrase in (
                    "this paragraph",
                    "this scene",
                    "this sentence",
                    "the selection",
                    "more tense",
                    "more atmospheric",
                    "more concise",
                )
            )
            if is_edit_verb and not is_question:
                return CapabilityPlan(
                    capability_id="edit",
                    operation_id="rewrite",
                    emits_proposal=True,
                    proposal_operation="replace_selection",
                    temperature=req.temperature if req.temperature is not None else 0.7,
                    tools_used=["workspace_rag", "proposal_engine"],
                )
        return None


class CreateSceneHandler:
    id = "create"
    priority = 30
    description = "Drafts new prose or scenes and proposes an insertion at the active editor cursor."

    def match(self, req: InteractRequest) -> Optional[CapabilityPlan]:
        has_selection = bool(
            req.editor_scope
            and req.editor_scope.selected_text
            and req.editor_scope.selected_text.strip()
        )
        prompt = req.prompt.strip()

        if req.mode == "create" or (
            req.mode == "auto"
            and not has_selection
            and req.editor_scope is not None
            and CREATE_INSERT_REGEX.match(prompt)
        ):
            return CapabilityPlan(
                capability_id="create",
                emits_proposal=True,
                proposal_operation="insert_at_cursor",
                temperature=req.temperature if req.temperature is not None else 0.75,
                tools_used=["workspace_rag", "proposal_engine"],
            )
        return None


class OnlineResearchHandler:
    id = "research"
    priority = 40
    description = "Searches online sources to answer factual, historical, or technical questions."

    def match(self, req: InteractRequest) -> Optional[CapabilityPlan]:
        prompt = req.prompt.strip()
        if req.mode == "research" or (
            req.allow_web_search and WEB_SEARCH_TRIGGER_REGEX.search(prompt)
        ):
            return CapabilityPlan(
                capability_id="research",
                needs_workspace_rag=True,
                needs_web_search=True,
                web_search_query=prompt,
                emits_proposal=False,
                temperature=req.temperature if req.temperature is not None else 0.5,
                tools_used=["web_search", "workspace_rag"],
            )
        return None


class ConversationalHandler:
    id = "answer"
    priority = 100
    description = "Answers manuscript questions, brainstorms plot ideas, or analyzes consistency."

    def match(self, req: InteractRequest) -> Optional[CapabilityPlan]:
        prompt = req.prompt.strip()
        lower = prompt.lower()

        cap_id = "answer"
        default_temp = 0.7
        if req.mode in ("brainstorm", "analyze", "retrieve", "ask"):
            cap_id = "answer" if req.mode == "ask" else req.mode
            if cap_id == "brainstorm":
                default_temp = 0.8
            elif cap_id in ("analyze", "retrieve"):
                default_temp = 0.4
        else:
            if any(w in lower for w in ("brainstorm", "what if", "ideas for", "possibilities")):
                cap_id = "brainstorm"
                default_temp = 0.8
            elif any(w in lower for w in ("find where", "when did", "which chapter", "where is")):
                cap_id = "retrieve"
                default_temp = 0.3
            elif any(w in lower for w in ("analyze", "critique", "consistency", "pacing", "contradiction")):
                cap_id = "analyze"
                default_temp = 0.4

        has_selection = bool(
            req.editor_scope
            and req.editor_scope.selected_text
            and req.editor_scope.selected_text.strip()
        )
        return CapabilityPlan(
            capability_id=cap_id,
            needs_workspace_rag=True,
            needs_web_search=bool(req.allow_web_search),
            web_search_query=prompt if req.allow_web_search else None,
            emits_proposal=False,
            allow_auto_proposal_tag=has_selection and req.mode == "auto",
            temperature=req.temperature if req.temperature is not None else default_temp,
            tools_used=["workspace_rag"] + (["web_search"] if req.allow_web_search else []),
        )


class CapabilityRegistry:
    """Extensible registry of AI capabilities.

    New capabilities can be registered at runtime via `register()` without modifying
    the core OrchestratorService or API routes.
    """

    def __init__(self) -> None:
        self._handlers: Dict[str, CapabilityHandler] = {}
        self.register(RememberCanonHandler())
        self.register(EditSelectionHandler())
        self.register(CreateSceneHandler())
        self.register(OnlineResearchHandler())
        self.register(ConversationalHandler())

    def register(self, handler: CapabilityHandler) -> None:
        self._handlers[handler.id] = handler

    def unregister(self, capability_id: str) -> None:
        self._handlers.pop(capability_id, None)

    def list_capabilities(self) -> List[Dict[str, str]]:
        sorted_handlers = sorted(self._handlers.values(), key=lambda h: h.priority)
        return [
            {"id": h.id, "description": h.description} for h in sorted_handlers
        ]

    def resolve(self, req: InteractRequest) -> CapabilityPlan:
        sorted_handlers = sorted(self._handlers.values(), key=lambda h: h.priority)
        plan: Optional[CapabilityPlan] = None
        for handler in sorted_handlers:
            matched = handler.match(req)
            if matched is not None:
                plan = matched
                break

        if plan is None:
            plan = ConversationalHandler().match(req)  # type: ignore

        # Cross-cutting tool enrichment: if allow_web_search is explicitly enabled or
        # web search trigger words appear in an edit/create prompt, enable web search tool!
        if (
            not plan.needs_web_search
            and plan.capability_id != "remember"
            and (req.allow_web_search or WEB_SEARCH_TRIGGER_REGEX.search(req.prompt))
        ):
            plan.needs_web_search = True
            plan.web_search_query = req.prompt
            if "web_search" not in plan.tools_used:
                plan.tools_used.append("web_search")

        return plan


capability_registry = CapabilityRegistry()
