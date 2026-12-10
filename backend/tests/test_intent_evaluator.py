import pytest

from api.schemas.ai import EditorScopePayload
from services.intent_evaluator import IntentEvaluator


@pytest.mark.asyncio
async def test_intent_read_only_questions_never_mutate():
    evaluator = IntentEvaluator()
    for prompt in [
        "Should I delete paragraph 2?",
        "What does the attached file say about revenue?",
        "Why did the author mention Q3 margins?",
        "Is this conclusion strong enough?",
        "Can you explain the main takeaway of this section?",
    ]:
        packet = await evaluator.evaluate(
            prompt=prompt,
            editor_scope=EditorScopePayload(
                document_path="Draft.md",
                document_blocks=[
                    {"id": "b0", "type": "paragraph", "markdown": "Opening line."},
                    {"id": "b1", "type": "paragraph", "markdown": "Second line."},
                ],
            ),
        )
        assert packet.action_kind == "read_only_qa", f"Failed for: {prompt}"
        assert packet.requires_write_tool is False
        assert "insert_blocks" not in packet.preferred_tools


@pytest.mark.asyncio
async def test_intent_polite_action_requests_trigger_edits():
    evaluator = IntentEvaluator()
    packet = await evaluator.evaluate(
        prompt="Can you rewrite the second paragraph to be more formal?",
        editor_scope=EditorScopePayload(
            document_path="Draft.md",
            document_blocks=[
                {"id": "b0", "type": "paragraph", "markdown": "Hello"},
                {"id": "b1", "type": "paragraph", "markdown": "Stuff happened."},
            ],
        ),
    )
    assert packet.action_kind == "edit_existing"
    assert packet.requires_write_tool is True
    assert "replace_block" in packet.preferred_tools


@pytest.mark.asyncio
async def test_intent_selection_prefers_replace_selection():
    evaluator = IntentEvaluator()
    packet = await evaluator.evaluate(
        prompt="Make this punchier",
        editor_scope=EditorScopePayload(
            document_path="Draft.md",
            selected_text="slightly repetitive phrasing",
            selected_block_ids=["b1"],
            document_blocks=[
                {"id": "b0", "type": "h1", "markdown": "# Title"},
                {"id": "b1", "type": "paragraph", "markdown": "This has slightly repetitive phrasing inside."},
            ],
        ),
    )
    assert packet.action_kind == "edit_existing"
    assert packet.target_scope == "selection"
    assert packet.preferred_tools[0] == "replace_selection"


@pytest.mark.asyncio
async def test_intent_empty_doc_summary_inserts_with_clean_formatting_plan():
    evaluator = IntentEvaluator()
    packet = await evaluator.evaluate(
        prompt="Write a short summary of the attached file",
        has_attachments=True,
        editor_scope=EditorScopePayload(
            document_path="Notes.md",
            is_empty_document=True,
            document_blocks=[{"id": "b0", "type": "paragraph", "markdown": ""}],
        ),
    )
    assert packet.action_kind == "insert_new"
    assert packet.requires_write_tool is True
    assert "insert_blocks" in packet.preferred_tools
    assert "NEVER include raw filenames" in packet.formatting_plan


@pytest.mark.asyncio
async def test_intent_format_only_typography():
    evaluator = IntentEvaluator()
    packet = await evaluator.evaluate(
        prompt="Make the title Heading 1 in Georgia 18pt centered",
        editor_scope=EditorScopePayload(
            document_path="Doc.md",
            document_blocks=[{"id": "b0", "type": "paragraph", "markdown": "Annual Review"}],
        ),
    )
    assert packet.action_kind == "format_only"
    assert packet.requires_write_tool is True
    assert "format_blocks" in packet.preferred_tools


@pytest.mark.asyncio
async def test_intent_file_management_and_compound():
    evaluator = IntentEvaluator()
    file_pkt = await evaluator.evaluate(
        prompt="Create a new file Chapters/Chapter2.md",
        has_workspace_tree=True,
    )
    assert file_pkt.action_kind == "file_manage"
    assert "rename_folder" in file_pkt.preferred_tools
    assert "move_folder" in file_pkt.preferred_tools
    assert "convert_file_format" in file_pkt.preferred_tools
    assert "read_file_blocks" in file_pkt.preferred_tools

    convert_pkt = await evaluator.evaluate(
        prompt="Convert Chapter1.md to docx",
        has_workspace_tree=True,
    )
    assert convert_pkt.action_kind == "file_manage"

    comp_pkt = await evaluator.evaluate(
        prompt="Fix the intro paragraph and add a conclusion at the end",
        editor_scope=EditorScopePayload(
            document_path="Doc.md",
            document_blocks=[{"id": "b0", "type": "paragraph", "markdown": "Draft text"}],
        ),
    )
    assert comp_pkt.action_kind == "compound"


@pytest.mark.asyncio
async def test_intent_semantic_router_and_offline_fallback():
    evaluator = IntentEvaluator()

    # Craft simple prototype-separating embeddings so a fuzzy prompt routes cleanly to format_only
    async def mock_embed(texts, cpu_only=True):
        vecs = []
        for t in texts:
            low = t.lower()
            if any(w in low for w in ("format", "heading", "georgia", "bulleted", "bold", "editorial look")):
                vecs.append([0.0, 1.0, 0.0, 0.0])
            elif any(w in low for w in ("should i", "what does", "pacing", "explain")):
                vecs.append([0.0, 0.0, 1.0, 0.0])
            elif any(w in low for w in ("summarize", "add ", "continue", "draft")):
                vecs.append([0.0, 0.0, 0.0, 1.0])
            else:
                vecs.append([1.0, 0.0, 0.0, 0.0])
        return vecs

    pkt = await evaluator.evaluate(
        prompt="Give this section a cleaner editorial look",
        embed_fn=mock_embed,
        editor_scope=EditorScopePayload(
            document_path="Doc.md",
            document_blocks=[{"id": "b0", "type": "paragraph", "markdown": "Draft."}],
        ),
    )
    assert pkt.action_kind == "format_only"
    assert pkt.source == "semantic"

    # Graceful offline fallback if embed_fn fails
    async def broken_embed(texts, cpu_only=True):
        raise RuntimeError("Ollama offline")

    fallback_pkt = await evaluator.evaluate(
        prompt="Adjust the flow slightly",
        embed_fn=broken_embed,
        editor_scope=EditorScopePayload(
            document_path="Doc.md",
            document_blocks=[{"id": "b0", "type": "paragraph", "markdown": "Draft."}],
        ),
    )
    assert fallback_pkt.action_kind in ("edit_existing", "insert_new")


@pytest.mark.asyncio
async def test_intent_stage2_llm_escalation():
    evaluator = IntentEvaluator()

    class MockStage2Provider:
        async def chat(self, messages, options=None):
            assert options is not None
            assert options.json_schema is not None
            assert options.think is False
            return '{"action_kind": "insert_new", "target_scope": "end", "reasoning_hint": "Appends a closing thought"}'

    pkt = await evaluator.evaluate(
        prompt="Wrap things up nicely",
        provider=MockStage2Provider(),
        editor_scope=EditorScopePayload(
            document_path="Doc.md",
            document_blocks=[{"id": "b0", "type": "paragraph", "markdown": "Body text."}],
        ),
    )
    assert pkt.action_kind == "insert_new"
    assert pkt.target_scope == "end"
    assert pkt.source == "llm_stage2"


@pytest.mark.asyncio
async def test_intent_formatting_elevation_clear_document_and_file_management():
    evaluator = IntentEvaluator()

    # General formatting improvement stays format_only (never edit_existing/compound simplification)
    for fmt_prompt in [
        "Improve the formatting of this document",
        "Make the fonts and headings look better",
        "Upgrade typography and visual hierarchy",
    ]:
        pkt = await evaluator.evaluate(
            prompt=fmt_prompt,
            editor_scope=EditorScopePayload(
                document_path="Draft.md",
                document_blocks=[{"id": "b0", "type": "paragraph", "markdown": "Overview."}],
            ),
        )
        assert pkt.action_kind == "format_only", f"Expected format_only for: {fmt_prompt}"
        assert "format_blocks" in pkt.preferred_tools

    # Clear / delete all written content uses clear_document
    for clr_prompt in [
        "Delete everything written",
        "Clear all text in this file",
        "Wipe the whole document",
    ]:
        pkt = await evaluator.evaluate(
            prompt=clr_prompt,
            editor_scope=EditorScopePayload(
                document_path="Draft.md",
                document_blocks=[{"id": "b0", "type": "paragraph", "markdown": "Some prose."}],
            ),
        )
        assert pkt.action_kind == "replace_all", f"Expected replace_all for: {clr_prompt}"
        assert "clear_document" in pkt.preferred_tools

    # Demonstratives & file management route strictly to file_manage without editor_write
    for file_prompt in [
        "Delete this file",
        "Rename this file to final.md",
        "Create a file called notes.md",
    ]:
        pkt = await evaluator.evaluate(
            prompt=file_prompt,
            has_workspace_tree=True,
            editor_scope=EditorScopePayload(
                document_path="Draft.md",
                document_blocks=[{"id": "b0", "type": "paragraph", "markdown": "Some prose."}],
            ),
        )
        assert pkt.action_kind == "file_manage", f"Expected file_manage for: {file_prompt}"
        assert pkt.requires_write_tool is True
        assert "editor_write" not in pkt.tool_categories


@pytest.mark.asyncio
async def test_intent_delete_with_workspace_tree_quotes_and_bare_stems():
    evaluator = IntentEvaluator()
    ws_tree = [
        {"path": "test.md", "type": "file"},
        {"path": "Notes/My Notes.md", "type": "file"},
        {"path": "Ch 1.docx", "type": "file"},
    ]
    scope = EditorScopePayload(
        document_path="test.md",
        document_blocks=[{"id": "b0", "type": "paragraph", "markdown": "Hello"}],
    )
    for p in [
        "delete test",
        "delete My Notes",
        'delete "Ch 1.docx"',
        "delete a file called test.md",
        "delete all files",
    ]:
        pkt = await evaluator.evaluate(
            prompt=p,
            editor_scope=scope,
            workspace_tree=ws_tree,
        )
        assert pkt.action_kind == "file_manage", f"Expected file_manage for: {p}"
        assert "file_destructive" in pkt.tool_categories
        assert "editor_write" not in pkt.tool_categories


@pytest.mark.asyncio
async def test_intent_phase5_rich_docs_tools_routing():
    evaluator = IntentEvaluator()
    scope = EditorScopePayload(
        document_path="Report.md",
        document_blocks=[
            {"id": "b0", "type": "h1", "markdown": "# Quarterly Report"},
            {"id": "b1", "type": "paragraph", "markdown": "Launch metrics improved."},
        ],
    )

    for p, expected_tool in [
        ("Insert a 3-column metrics table at the end", "insert_table"),
        ("Update the second row of the table in b1", "update_table"),
        ("Add a bookmark called intro to b0", "manage_bookmark"),
        ("Insert a callout warning after b1", "insert_special_block"),
        ("Insert a page break and table of contents", "insert_special_block"),
        ("Toggle checklist item 0 in b1", "toggle_checklist_item"),
    ]:
        pkt = await evaluator.evaluate(prompt=p, editor_scope=scope)
        assert pkt.requires_write_tool is True, f"Expected write action for: {p} (got {pkt.action_kind})"
        assert pkt.action_kind != "file_manage", f"Misrouted to file_manage: {p}"
        assert expected_tool in pkt.preferred_tools, f"Expected {expected_tool} in {pkt.preferred_tools} for: {p}"

    for fmt_prompt in [
        "Set line spacing to 1.5 and highlight key metrics in yellow",
        "Make the selected phrase superscript and set text color to blue",
        "Clear formatting on b1 and convert it to h4",
    ]:
        pkt = await evaluator.evaluate(prompt=fmt_prompt, editor_scope=scope)
        assert pkt.action_kind == "format_only", f"Expected format_only for: {fmt_prompt}"
        assert "format_blocks" in pkt.preferred_tools


