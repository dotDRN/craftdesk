import json
import pytest

from ai.providers.base import ProviderStreamEvent
from api.schemas.ai import EditorScopePayload, InteractRequest
from services.context_assembler import ContextAssembler
from services.orchestrator_service import orchestrator_service
from services.structured_context import (
    AttachedSourceItem,
    CanonRuleItem,
    IntentPacket,
    RetrievedPassageItem,
    StructuredContextPacket,
    StructuredPromptBuilder,
    format_agent_user_turn,
)


@pytest.mark.asyncio
async def test_context_assembler_builds_structured_packet():
    assembler = ContextAssembler()
    res = await assembler.assemble(
        session=None,
        query="Summarize the revenue drivers",
        explicit_context="=== FILE: Financial_Review.docx ===\nRevenue grew 19% driven by enterprise renewals.",
    )
    assert res.structured is not None
    assert len(res.structured.attached_sources) == 1
    assert res.structured.attached_sources[0].name == "Financial_Review.docx"
    assert "enterprise renewals" in res.structured.attached_sources[0].content


def test_structured_prompt_builder_annotates_cursor_selected_and_style():
    ctx = StructuredContextPacket(
        attached_sources=[AttachedSourceItem(name="Draft.txt", content="Point A.")],
        canon_rules=[CanonRuleItem(category="style", subject="Voice", authority="user_confirmed", content="Use active voice.")],
        retrieved_passages=[RetrievedPassageItem(citation="[Notes.md | Intro]", content="Prior benchmark notes.")],
    )
    intent = IntentPacket(
        action_kind="edit_existing",
        target_scope="selection",
        requires_write_tool=True,
        preferred_tools=["replace_selection", "replace_block"],
        tool_categories=["editor_write", "editor_read"],
        formatting_plan="Edit only selected phrase cleanly.",
        confidence=0.92,
    )
    scope = EditorScopePayload(
        document_path="Chapter1.md",
        cursor_block_id="b1",
        selected_block_ids=["b1"],
        selected_text="stale phrasing",
        is_empty_document=False,
        document_style={
            "word_count": 28,
            "paragraph_count": 2,
            "has_headings": True,
            "heading_levels": [1],
            "has_lists": False,
            "dominant_font_family": "Georgia, serif",
            "dominant_font_size": "12pt",
        },
        document_blocks=[
            {"id": "b0", "type": "h1", "markdown": "# Chapter One"},
            {"id": "b1", "type": "paragraph", "markdown": "This line contains stale phrasing inside."},
        ],
    )
    sys_prompt = StructuredPromptBuilder.build_system_prompt(
        intent=intent,
        structured_ctx=ctx,
        active_doc_path="Chapter1.md",
        editor_scope=scope,
        selected_text="stale phrasing",
    )
    assert "TASK INTENT BRIEF:" in sys_prompt
    assert "ACTION KIND: edit_existing" in sys_prompt
    assert "[CURSOR] [SELECTED] This line contains stale phrasing inside." in sys_prompt
    assert "font=Georgia, serif, size=12pt" in sys_prompt
    assert "[Project Canon & Constraints]" in sys_prompt
    assert "[Retrieved Workspace Passages]" in sys_prompt

    user_turn = format_agent_user_turn("Tighten the selected words", ctx, intent)
    assert "<source_documents>" in user_turn
    assert "NEVER use 'Summary of <filename>'" in user_turn


@pytest.mark.asyncio
async def test_orchestrator_sanitizes_tool_output_and_guards_read_only_qa():
    class ScriptedProvider:
        def __init__(self, events):
            self._events = events
            self.calls = []

        async def chat_with_tools_stream(self, messages, tools, options=None):
            self.calls.append({"messages": messages, "tools": tools})
            for ev in self._events:
                yield ev

    # 1. Write call with noisy filename header & preamble gets sanitized cleanly before SSE emission
    write_provider = ScriptedProvider(
        [
            ProviderStreamEvent(
                type="tool_call",
                tool_call_id="c1",
                tool_name="insert_blocks",
                arguments={
                    "anchor_block_id": "b0",
                    "position": "after",
                    "content_markdown": "Here is a summary:\n\n# Summary of Upload.docx\n\n# Overview\n\nClean content.",
                },
            )
        ]
    )

    class AISvc1:
        async def get_active_provider(self):
            return write_provider

    req1 = InteractRequest(
        prompt="Write a short summary of the attached file",
        mode="agent",
        explicit_context="=== FILE: Upload.docx ===\nClean content from report.",
        editor_scope=EditorScopePayload(
            document_path="Summary.md",
            is_empty_document=True,
            document_blocks=[{"id": "b0", "type": "paragraph", "markdown": ""}],
        ),
    )
    sse_lines = []
    async for line in orchestrator_service.stream_interaction(None, req1, AISvc1()):
        if line.startswith("data: "):
            sse_lines.append(json.loads(line[6:]))

    tc = next(e for e in sse_lines if e["type"] == "tool_call")
    assert tc["arguments"]["content_markdown"].startswith("# Overview\n\nClean content.")
    assert "Upload.docx" not in tc["arguments"]["content_markdown"]
    assert "Here is a summary" not in tc["arguments"]["content_markdown"]

    # 2. Read-only advisory question exposes ONLY read tools and does NOT coerce a write retry
    qa_provider = ScriptedProvider(
        [ProviderStreamEvent(type="text", text="Yes, trimming paragraph 2 improves flow.")]
    )

    class AISvc2:
        async def get_active_provider(self):
            return qa_provider

    req2 = InteractRequest(
        prompt="Should I delete paragraph 2?",
        mode="agent",
        editor_scope=EditorScopePayload(
            document_path="Essay.md",
            is_empty_document=False,
            document_blocks=[
                {"id": "b0", "type": "paragraph", "markdown": "Intro."},
                {"id": "b1", "type": "paragraph", "markdown": "Second paragraph."},
            ],
        ),
    )
    qa_events = []
    async for line in orchestrator_service.stream_interaction(None, req2, AISvc2()):
        if line.startswith("data: "):
            qa_events.append(json.loads(line[6:]))

    assert len(qa_provider.calls) == 1
    exposed_tools = {t["function"]["name"] for t in qa_provider.calls[0]["tools"]}
    assert "delete_blocks" not in exposed_tools
    assert "insert_blocks" not in exposed_tools
    assert not any(e["type"] == "tool_call" for e in qa_events)


@pytest.mark.asyncio
async def test_orchestrator_file_manage_excludes_editor_write_and_reads_chat_ref_readonly():
    class CaptureProvider:
        def __init__(self):
            self.calls = []

        async def chat_with_tools_stream(self, messages, tools, options=None):
            self.calls.append({"messages": messages, "tools": tools})
            yield ProviderStreamEvent(
                type="tool_call",
                tool_call_id="ren_1",
                tool_name="rename_file",
                arguments={"path": "Draft.md", "new_name": "Final.md"},
            )

    provider = CaptureProvider()

    class AISvc:
        async def get_active_provider(self):
            return provider

    req = InteractRequest(
        prompt="Rename this file to Final.md using context from chat",
        mode="agent",
        persist_to_chat=False,
        chat_reference_messages=[
            {"role": "user", "content": "Call our final milestone Final."},
            {"role": "assistant", "content": "Got it, we will use Final.md."},
        ],
        workspace_tree=[{"path": "Draft.md", "type": "file"}],
        editor_scope=EditorScopePayload(
            document_path="Draft.md",
            document_blocks=[{"id": "b0", "type": "paragraph", "markdown": "Draft body."}],
        ),
    )
    events = []
    async for line in orchestrator_service.stream_interaction(None, req, AISvc()):
        if line.startswith("data: "):
            events.append(json.loads(line[6:]))

    assert len(provider.calls) == 1
    exposed_tools = {t["function"]["name"] for t in provider.calls[0]["tools"]}
    assert "rename_file" in exposed_tools
    assert "delete_file" in exposed_tools
    assert "insert_blocks" not in exposed_tools
    assert "replace_block" not in exposed_tools

    sys_msg = provider.calls[0]["messages"][0]["content"]
    assert "[AI Chat Reference Context (Read-Only)]" in sys_msg
    assert "Call our final milestone Final." in sys_msg
    assert "ACTIVE DOCUMENT BLOCKS:" not in sys_msg

