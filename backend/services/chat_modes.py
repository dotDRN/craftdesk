from dataclasses import dataclass
from typing import Optional


@dataclass(frozen=True)
class ChatModeSpec:
    name: str
    system_instruction: str
    default_temperature: float
    force_web_search: bool = False
    is_explicit: bool = False


_BRAINSTORM_SPEC = ChatModeSpec(
    name="brainstorm",
    system_instruction=(
        "ASSISTANT MODE: BRAINSTORM\n"
        "You are an imaginative brainstorming partner. Generate 3-5 distinct, concrete angles, "
        "twists, or creative possibilities with brief pros/cons or tonal implications. Keep canon "
        "constraints in mind, ask clarifying follow-ups only when helpful, and avoid locking into a single rigid draft unless asked."
    ),
    default_temperature=0.8,
    force_web_search=False,
)

_RESEARCH_SPEC = ChatModeSpec(
    name="research",
    system_instruction=(
        "ASSISTANT MODE: RESEARCH\n"
        "You are a rigorous research and continuity assistant. Ground every factual claim in the Project Manifest, "
        "retrieved canon, inspected files, or verified web results. Quote short verifiable evidence snippets, call "
        "`get_document_outline` or `read_indexed_document` when deeper document verification is needed, and clearly flag uncertainty or gaps."
    ),
    default_temperature=0.3,
    force_web_search=True,
)

_PLAN_SPEC = ChatModeSpec(
    name="plan",
    system_instruction=(
        "ASSISTANT MODE: PLAN\n"
        "You are a strategic structural planner and outliner. Organize goals into numbered beats, scene dependencies, "
        "chronology checkpoints, and concrete next steps without dumping unrequested full prose chapters."
    ),
    default_temperature=0.5,
    force_web_search=False,
)

_ASK_SPEC = ChatModeSpec(
    name="ask",
    system_instruction=(
        "ASSISTANT MODE: ASK\n"
        "Provide a clear, direct, and grounded response tailored to the user's request."
    ),
    default_temperature=0.25,
    force_web_search=False,
)


def resolve_chat_mode(
    requested_mode: Optional[str],
    prompt: str = "",
    has_attachments: bool = False,
) -> ChatModeSpec:
    mode = (requested_mode or "auto").strip().lower()
    if mode == "brainstorm":
        return ChatModeSpec(
            name=_BRAINSTORM_SPEC.name,
            system_instruction=_BRAINSTORM_SPEC.system_instruction,
            default_temperature=_BRAINSTORM_SPEC.default_temperature,
            force_web_search=_BRAINSTORM_SPEC.force_web_search,
            is_explicit=True,
        )
    if mode == "research":
        return ChatModeSpec(
            name=_RESEARCH_SPEC.name,
            system_instruction=_RESEARCH_SPEC.system_instruction,
            default_temperature=_RESEARCH_SPEC.default_temperature,
            force_web_search=True,
            is_explicit=True,
        )
    if mode == "plan":
        return ChatModeSpec(
            name=_PLAN_SPEC.name,
            system_instruction=_PLAN_SPEC.system_instruction,
            default_temperature=_PLAN_SPEC.default_temperature,
            force_web_search=False,
            is_explicit=True,
        )
    if mode == "ask":
        return ChatModeSpec(
            name=_ASK_SPEC.name,
            system_instruction=_ASK_SPEC.system_instruction,
            default_temperature=_ASK_SPEC.default_temperature,
            force_web_search=False,
            is_explicit=True,
        )

    lowered = prompt.lower()
    if any(
        kw in lowered
        for kw in (
            "brainstorm",
            "ideas for",
            "what if",
            "give me options",
            "alternatives",
            "possibilities",
            "plot twist",
        )
    ):
        return _BRAINSTORM_SPEC
    if any(
        kw in lowered
        for kw in (
            "plan ",
            "outline",
            "beat sheet",
            "roadmap",
            "chapter breakdown",
            "structure this",
            "step-by-step plan",
        )
    ):
        return _PLAN_SPEC
    if any(
        kw in lowered
        for kw in (
            "research ",
            "fact check",
            "fact-check",
            "verify ",
            "find sources",
            "search the web",
            "continuity check",
        )
    ):
        return ChatModeSpec(
            name="research",
            system_instruction=_RESEARCH_SPEC.system_instruction,
            default_temperature=0.3,
            force_web_search=any(
                w in lowered for w in ("search the web", "find sources", "latest", "real-world")
            ),
            is_explicit=False,
        )
    if has_attachments:
        return _ASK_SPEC

    return ChatModeSpec(
        name="ask",
        system_instruction=_ASK_SPEC.system_instruction,
        default_temperature=0.7,
        force_web_search=False,
        is_explicit=False,
    )
