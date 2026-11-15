import pytest
from ai.prompt_builder import PromptBuilder, truncate_context


def test_default_prompts_dir_resolution():
    """Verify PromptBuilder resolves to default prompts directory and loads rewrite template."""
    builder = PromptBuilder()
    assert builder.prompts_dir.exists()
    assert builder.prompts_dir.is_dir()

    template = builder.load_template("rewrite")
    assert len(template) > 0
    assert "{{instruction}}" in template
    assert "{{selection}}" in template
    assert "{{context}}" in template


def test_path_independence_cwd(monkeypatch, tmp_path):
    """Verify PromptBuilder successfully loads templates regardless of process CWD."""
    # Change working directory to an arbitrary temporary directory
    monkeypatch.chdir(tmp_path)

    builder = PromptBuilder()
    content = builder.load_template("rewrite")
    assert "{{selection}}" in content

    # Test loading with .md extension explicitly specified
    content_ext = builder.load_template("rewrite.md")
    assert content == content_ext


def test_custom_prompts_dir(tmp_path):
    """Verify custom prompts directory override works with Path and str."""
    custom_file = tmp_path / "custom_task.md"
    custom_file.write_text("Custom instruction: {{action}} on {{target}}.")

    # With Path object
    builder_path = PromptBuilder(prompts_dir=tmp_path)
    res_path = builder_path.build_prompt("custom_task", action="edit", target="draft")
    assert res_path == "Custom instruction: edit on draft."

    # With string path
    builder_str = PromptBuilder(prompts_dir=str(tmp_path))
    res_str = builder_str.build_prompt("custom_task", action="fix", target="typo")
    assert res_str == "Custom instruction: fix on typo."


def test_template_not_found(tmp_path):
    """Verify FileNotFoundError is raised when template does not exist."""
    builder = PromptBuilder(prompts_dir=tmp_path)
    with pytest.raises(FileNotFoundError, match="not found in"):
        builder.load_template("non_existent_template")


def test_build_prompt_successful_substitution():
    """Verify variable substitution for rewrite template."""
    builder = PromptBuilder()
    result = builder.build_prompt(
        "rewrite",
        instruction="Make it sound poetic and atmospheric.",
        selection="The old house stood on the hill.",
        context="Chapter 1: The Haunted Hill.",
    )

    assert "Make it sound poetic and atmospheric." in result
    assert "The old house stood on the hill." in result
    assert "Chapter 1: The Haunted Hill." in result
    assert "{{instruction}}" not in result
    assert "{{selection}}" not in result
    assert "{{context}}" not in result


def test_build_prompt_optional_context_omitted():
    """Verify context is treated as optional and defaults to empty string."""
    builder = PromptBuilder()
    result = builder.build_prompt(
        "rewrite",
        instruction="Tighten phrasing.",
        selection="She walked slowly down the long street.",
    )

    assert "Tighten phrasing." in result
    assert "She walked slowly down the long street." in result
    assert "{{context}}" not in result


def test_build_prompt_missing_required_variable_raises():
    """Verify missing required prompt variables raise ValueError with variable name."""
    builder = PromptBuilder()

    # Missing instruction
    with pytest.raises(ValueError, match="Missing required prompt variable\\(s\\)"):
        builder.build_prompt("rewrite", selection="Sample text")

    # Missing selection
    with pytest.raises(ValueError, match="Missing required prompt variable\\(s\\)"):
        builder.build_prompt("rewrite", instruction="Sample instruction")


def test_build_prompt_selection_text_alias():
    """Verify text is accepted as an alias when template expects selection."""
    builder = PromptBuilder()
    result = builder.build_prompt(
        "rewrite",
        instruction="Fix style.",
        text="Sample text provided via text keyword.",
    )

    assert "Sample text provided via text keyword." in result


def test_truncate_context_within_budget():
    """Verify context within max_chars is preserved without truncation message."""
    short_text = "Short context under the character limit."
    assert truncate_context(short_text, max_chars=100) == short_text
    assert truncate_context("", max_chars=100) == ""
    assert truncate_context(None, max_chars=100) == ""


def test_truncate_context_exceeding_budget():
    """Verify context exceeding max_chars is cleanly truncated with notification."""
    long_text = "x" * 50
    truncated = truncate_context(long_text, max_chars=20)
    assert len(truncated) > 20
    assert truncated.startswith("x" * 20)
    assert "[...context truncated for length...]" in truncated


def test_build_prompt_auto_truncates_oversized_context():
    """Verify build_prompt automatically truncates oversized context input."""
    builder = PromptBuilder()
    oversized_context = "A" * 15000

    result = builder.build_prompt(
        "rewrite",
        instruction="Fix style.",
        selection="Sample selection.",
        context=oversized_context,
    )

    assert "[...context truncated for length...]" in result
    assert "{{context}}" not in result


def test_dict_build_compatibility(tmp_path):
    """Verify backward-compatible build(template_name, dict) works."""
    test_file = tmp_path / "greeting.md"
    test_file.write_text("Hello {{ user }}, welcome to {{ place }}!")

    builder = PromptBuilder(prompts_dir=tmp_path)
    res = builder.build("greeting", {"user": "Alice", "place": "Wonderland"})
    assert res == "Hello Alice, welcome to Wonderland!"


def test_specialized_editing_operation_templates():
    """Verify all M4-T01 editing operation prompt templates compile correctly."""
    builder = PromptBuilder()
    templates = ["grammar", "improve_description", "expand", "condense"]

    for tmpl in templates:
        prompt = builder.build_prompt(
            tmpl,
            selection="She walked slowly down the corridor.",
            context="Chapter 4 castle interior.",
        )
        assert "She walked slowly down the corridor." in prompt
        assert "Chapter 4 castle interior." in prompt
        assert "{{selection}}" not in prompt
        assert "{{context}}" not in prompt

