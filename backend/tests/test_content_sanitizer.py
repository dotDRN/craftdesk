from ai.tools.content_sanitizer import (
    sanitize_document_markdown,
    sanitize_selection_replacement,
    sanitize_tool_arguments,
)


def test_sanitizer_strips_filename_meta_headers_and_chat_preambles():
    raw = (
        "Here is a summary of the attached document:\n\n"
        "# Summary of Report.docx\n\n"
        "# Executive Summary\n\n"
        "Revenue grew 24% year-over-year.\n\n"
        "- EMEA expanded by 31%\n"
        "- Operating margin reached 18.4%\n\n"
        "Let me know if you'd like any adjustments!"
    )
    cleaned = sanitize_document_markdown(
        raw,
        attached_filenames=["Report.docx"],
        user_prompt="Write a short summary of the attached file",
    )
    assert "Here is a summary" not in cleaned
    assert "Report.docx" not in cleaned
    assert "Let me know" not in cleaned
    assert cleaned.startswith("# Executive Summary")
    assert "- EMEA expanded by 31%" in cleaned


def test_sanitizer_replaces_lone_filename_heading_with_clean_summary_heading():
    raw = "## Summary of Q3_Notes.pdf\n\nSales closed at $4.2M with zero customer churn."
    cleaned = sanitize_document_markdown(
        raw,
        attached_filenames=["Q3_Notes.pdf"],
        user_prompt="Summarize the uploaded file",
    )
    assert "Q3_Notes.pdf" not in cleaned
    assert cleaned.startswith("## Summary\n\nSales closed at $4.2M")


def test_sanitizer_preserves_legitimate_headings_and_unwraps_markdown_fence():
    raw = "```markdown\n# Quarterly Strategy\n\nFocus on retention and **core reliability**.\n```"
    cleaned = sanitize_document_markdown(raw, attached_filenames=["Notes.md"])
    assert not cleaned.startswith("```")
    assert cleaned.startswith("# Quarterly Strategy")
    assert "**core reliability**" in cleaned


def test_sanitize_selection_strips_stray_wrapping_quotes():
    out = sanitize_selection_replacement('"crisply stated outcome"', original_selection="long winded result")
    assert out == "crisply stated outcome"

    kept = sanitize_selection_replacement('"quoted already"', original_selection='"original quote"')
    assert kept == '"quoted already"'


def test_sanitize_tool_arguments_cleans_insert_and_edit_other_file():
    args = sanitize_tool_arguments(
        "insert_blocks",
        {
            "anchor_block_id": "end",
            "position": "after",
            "content_markdown": "Sure, here is the text:\n\n# Summary of Brief.txt\n\nKey decision reached.",
        },
        attached_filenames=["Brief.txt"],
    )
    assert args["content_markdown"].startswith("# Summary\n\nKey decision reached.")

    other = sanitize_tool_arguments(
        "edit_other_file",
        {
            "path": "Notes.md",
            "operations": [
                {
                    "type": "insert_blocks",
                    "content_markdown": "Based on the uploaded document:\n\n## Highlights\n\n- Item A",
                }
            ],
        },
    )
    assert other["operations"][0]["content_markdown"] == "## Highlights\n\n- Item A"


def test_sanitizer_strips_hallucinated_content_on_bare_create_file():
    bare_create = sanitize_tool_arguments(
        "create_file",
        {
            "path": "notes.md",
            "content_markdown": "# Notes\n\nPlaceholder text generated automatically.",
        },
        user_prompt="Create a new file called notes.md",
    )
    assert bare_create["content_markdown"] == ""

    explicit_create = sanitize_tool_arguments(
        "create_file",
        {
            "path": "checklist.md",
            "content_markdown": "# Launch Checklist\n\n- Verify backups",
        },
        user_prompt="Create a file checklist.md with a checklist of launch tasks",
    )
    assert "Launch Checklist" in explicit_create["content_markdown"]


def test_sanitizer_preserves_rich_gfm_tables_callouts_footnotes_bookmarks_and_pagebreaks():
    rich_md = (
        '### Milestones <a id="sec-mile" data-bookmark="Milestones"></a>\n\n'
        "> [!NOTE]\n"
        "> Launch requires sign-off[^1].\n\n"
        "| Task | Status |\n"
        "| :--- | :--- |\n"
        "| Audit | Done |\n\n"
        "- [x] Verify backups\n\n"
        "<!-- pagebreak -->\n\n"
        "[^1]: Signed by operations team."
    )
    cleaned = sanitize_document_markdown(rich_md)
    assert '<a id="sec-mile" data-bookmark="Milestones"></a>' in cleaned
    assert "> [!NOTE]" in cleaned
    assert "| Task | Status |" in cleaned
    assert "- [x] Verify backups" in cleaned
    assert "<!-- pagebreak -->" in cleaned
    assert "[^1]: Signed by operations team." in cleaned

    special_args = sanitize_tool_arguments(
        "insert_special_block",
        {
            "kind": "callout",
            "callout_type": "tip",
            "content_markdown": "Sure, here is the callout:\n\nUse `<!-- pagebreak -->` before appendices.",
        },
    )
    assert special_args["content_markdown"] == "Use `<!-- pagebreak -->` before appendices."

