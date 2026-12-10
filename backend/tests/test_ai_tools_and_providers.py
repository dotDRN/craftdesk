import json
import pytest
from ai.providers.ollama_provider import OllamaProvider
from ai.providers.openai_provider import OpenAICompatibleProvider
from ai.providers.exceptions import ToolCallingUnsupportedError
from ai.tools.registry import tool_registry
from ai.tools.schemas import validate_relative_workspace_path


class FakeAsyncResponse:
    def __init__(self, status_code: int, lines=None, body_bytes: bytes = b""):
        self.status_code = status_code
        self._lines = lines or []
        self._body_bytes = body_bytes

    async def __aenter__(self):
        return self

    async def __aexit__(self, exc_type, exc, tb):
        return False

    async def aread(self):
        return self._body_bytes

    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError(f"HTTP {self.status_code}")

    async def aiter_lines(self):
        for line in self._lines:
            yield line

    async def aclose(self):
        return None


def test_tool_registry_schemas_and_path_safety():
    specs = tool_registry.list_specs()
    names = {s.name for s in specs}
    assert "replace_block" in names
    assert "format_blocks" in names
    assert "create_file" in names
    assert "delete_file" in names
    assert "delete_folder" in names
    for new_tool in [
        "read_file_blocks",
        "rename_folder",
        "move_folder",
        "duplicate_folder",
        "convert_file_format",
        "pin_file_to_context",
        "close_file",
    ]:
        assert new_tool in names

    openai_tools = tool_registry.to_openai_tools(categories=["editor_write"])
    assert all(t["type"] == "function" for t in openai_tools)
    for t in openai_tools:
        params = t["function"]["parameters"]
        assert "title" not in params

    # Valid path normalization
    assert validate_relative_workspace_path("Chapters\\Chapter_01.md") == "Chapters/Chapter_01.md"

    # Reject path traversal, absolute paths, and protected dirs (including .trash)
    for bad in ["../secret.txt", "/etc/passwd", "C:\\Windows\\win.ini", ".git/config", ".studio/db", ".trash/manifest.json"]:
        with pytest.raises(ValueError):
            validate_relative_workspace_path(bad)

    # Validate tool call normalization
    args = tool_registry.validate_call("create_file", {"path": "Notes\\Lore.md", "content_markdown": "# Lore"})
    assert args["path"] == "Notes/Lore.md"
    assert args["content_markdown"] == "# Lore"


def test_fallback_command_extraction_with_think_tags():
    raw = (
        "<think>Let me figure out which block to edit first.</think>\n"
        "I will convert the title to Heading 1.\n"
        '<ai_commands>[{"name": "format_blocks", "arguments": {"block_ids": ["b0"], "block_type": "h1"}}]</ai_commands>'
    )
    prose, calls, err = tool_registry.extract_fallback_commands(raw)
    assert err is False
    assert prose == "I will convert the title to Heading 1."
    assert len(calls) == 1
    assert calls[0]["name"] == "format_blocks"
    assert calls[0]["arguments"] == {"block_ids": ["b0"], "block_type": "h1"}

    # Malformed JSON triggers had_parse_error
    _, bad_calls, bad_err = tool_registry.extract_fallback_commands(
        "<ai_commands>[{broken json</ai_commands>"
    )
    assert bad_err is True
    assert bad_calls == []

    # <tool_call>...</tool_call> tag extraction (single & multiple calls)
    raw_tc = (
        '<tool_call>{"name": "insert_blocks", "arguments": {"anchor_block_id": "b0", "position": "after", "content_markdown": "Summary line"}}</tool_call>\n'
        '<tool_call>{"name": "format_blocks", "arguments": {"block_ids": ["b0"], "block_type": "h1"}}</tool_call>\n'
        "Inserted summary."
    )
    tc_prose, tc_calls, tc_err = tool_registry.extract_fallback_commands(raw_tc)
    assert tc_err is False
    assert tc_prose == "Inserted summary."
    assert len(tc_calls) == 2
    assert tc_calls[0]["name"] == "insert_blocks"
    assert tc_calls[1]["name"] == "format_blocks"


@pytest.mark.asyncio
async def test_ollama_chat_with_tools_stream_and_unsupported_error(monkeypatch):
    lines = [
        json.dumps({"message": {"role": "assistant", "content": "Updating heading."}, "done": False}),
        json.dumps(
            {
                "message": {
                    "role": "assistant",
                    "content": "",
                    "tool_calls": [
                        {"function": {"name": "format_blocks", "arguments": {"block_ids": ["b0"], "block_type": "h1"}}}
                    ],
                },
                "done": True,
            }
        ),
    ]

    class FakeClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

        def stream(self, method, url, **kwargs):
            assert url.endswith("/api/chat")
            assert "tools" in kwargs["json"]
            return FakeAsyncResponse(200, lines=lines)

    monkeypatch.setattr("ai.providers.ollama_provider.httpx.AsyncClient", FakeClient)

    provider = OllamaProvider("http://localhost:11434", "qwen3:8b")
    events = []
    async for ev in provider.chat_with_tools_stream(
        [{"role": "user", "content": "Format title"}],
        tool_registry.to_openai_tools(categories=["editor_write"]),
    ):
        events.append(ev)

    assert [e.type for e in events] == ["text", "tool_call"]
    assert events[0].text == "Updating heading."
    assert events[1].tool_name == "format_blocks"
    assert events[1].arguments == {"block_ids": ["b0"], "block_type": "h1"}

    # Unsupported model error maps cleanly to ToolCallingUnsupportedError
    class UnsupportedClient(FakeClient):
        def stream(self, method, url, **kwargs):
            return FakeAsyncResponse(
                400,
                body_bytes=json.dumps({"error": "registry.ollama.ai/library/tiny:latest does not support tools"}).encode(),
            )

    monkeypatch.setattr("ai.providers.ollama_provider.httpx.AsyncClient", UnsupportedClient)
    with pytest.raises(ToolCallingUnsupportedError):
        async for _ in provider.chat_with_tools_stream(
            [{"role": "user", "content": "Hi"}],
            tool_registry.to_openai_tools(categories=["editor_write"]),
        ):
            pass


@pytest.mark.asyncio
async def test_openai_chat_with_tools_stream_assembles_deltas(monkeypatch):
    sse_lines = [
        'data: {"choices":[{"delta":{"content":"Sure. "}}]}',
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"replace_","arguments":"{\\"block_id\\":"}}]}}]}',
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"name":"block","arguments":"\\"b1\\",\\"content_markdown\\":\\"New\\"}"}}]}}]}',
        "data: [DONE]",
    ]

    class FakeClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

        def stream(self, method, url, **kwargs):
            assert url.endswith("/chat/completions")
            return FakeAsyncResponse(200, lines=sse_lines)

    monkeypatch.setattr("ai.providers.openai_provider.httpx.AsyncClient", FakeClient)

    provider = OpenAICompatibleProvider("https://api.openai.com/v1", "sk-test", "gpt-4o")
    events = []
    async for ev in provider.chat_with_tools_stream(
        [{"role": "user", "content": "Edit b1"}],
        tool_registry.to_openai_tools(categories=["editor_write"]),
    ):
        events.append(ev)

    assert [e.type for e in events] == ["text", "tool_call"]
    assert events[1].tool_call_id == "call_1"
    assert events[1].tool_name == "replace_block"
    assert events[1].arguments == {"block_id": "b1", "content_markdown": "New"}


def test_phase5_rich_editor_tools_registered_and_validated():
    write_tools = {t["function"]["name"] for t in tool_registry.to_openai_tools(categories=["editor_write"])}
    read_tools = {t["function"]["name"] for t in tool_registry.to_openai_tools(categories=["editor_read"])}

    for expected in (
        "insert_table",
        "update_table",
        "manage_bookmark",
        "insert_link",
        "insert_special_block",
        "toggle_checklist_item",
    ):
        assert expected in write_tools, f"Missing write tool schema: {expected}"
    assert "list_bookmarks" in read_tools

    # Validate table insertion & update schemas
    tbl_args = tool_registry.validate_call(
        "insert_table",
        {"headers": ["Metric", "Value"], "rows": [["Revenue", "$2M"]], "alignments": ["left", "right"]},
    )
    assert tbl_args["headers"] == ["Metric", "Value"]

    upd_args = tool_registry.validate_call(
        "update_table",
        {"block_id": "b1", "action": "set_cell", "row_index": 1, "col_index": 1, "cell_value": "$3M"},
    )
    assert upd_args["action"] == "set_cell"

    # Extended format_blocks (H4, callout, line_height, indent, clear_formatting) & format_inline colors/sub/sup
    fmt_args = tool_registry.validate_call(
        "format_blocks",
        {"block_ids": ["b0"], "block_type": "callout", "callout_type": "warning", "line_height": 1.5, "indent": 1},
    )
    assert fmt_args["callout_type"] == "warning"

    inl_args = tool_registry.validate_call(
        "format_inline",
        {"block_id": "b1", "target_text": "H2O", "marks": ["subscript", "highlight"], "text_color": "#dc2626"},
    )
    assert inl_args["text_color"] == "#dc2626"

    bkm_args = tool_registry.validate_call(
        "manage_bookmark",
        {"action": "add", "bookmark_id": "sec-overview", "block_id": "b0", "label": "Overview"},
    )
    assert bkm_args["bookmark_id"] == "sec-overview"

    lnk_args = tool_registry.validate_call(
        "insert_link",
        {"block_id": "b1", "target_text": "Overview", "url": "#sec-overview"},
    )
    assert lnk_args["url"] == "#sec-overview"

    spc_args = tool_registry.validate_call(
        "insert_special_block",
        {"kind": "page_break", "anchor_block_id": "b1", "position": "after"},
    )
    assert spc_args["kind"] == "page_break"

    chk_args = tool_registry.validate_call(
        "toggle_checklist_item",
        {"block_id": "b2", "item_index": 0, "checked": True},
    )
    assert chk_args["checked"] is True

    assert tool_registry.validate_call("list_bookmarks", {}) == {}
