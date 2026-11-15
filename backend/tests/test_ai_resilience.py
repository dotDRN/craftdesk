import json
from unittest.mock import AsyncMock, patch, MagicMock
import httpx
import pytest

from ai.providers.options import AIRequestOptions
from ai.providers.exceptions import (
    AIProviderError,
    AIProviderConnectionError,
    AIProviderTimeoutError,
)
from ai.providers.ollama_provider import OllamaProvider
from ai.providers.openai_provider import OpenAICompatibleProvider


def test_ai_request_options_defaults():
    options = AIRequestOptions()
    assert options.temperature == 0.7
    assert options.top_p == 0.9
    assert options.max_tokens is None
    assert options.stop_sequences == []


def test_ai_request_options_custom():
    options = AIRequestOptions(
        temperature=0.2,
        top_p=0.95,
        max_tokens=256,
        stop_sequences=["\n\n", "User:"],
    )
    assert options.temperature == 0.2
    assert options.top_p == 0.95
    assert options.max_tokens == 256
    assert options.stop_sequences == ["\n\n", "User:"]


def test_ai_provider_error_hierarchy():
    assert issubclass(AIProviderConnectionError, AIProviderError)
    assert issubclass(AIProviderTimeoutError, AIProviderError)
    assert issubclass(AIProviderError, Exception)


@pytest.mark.asyncio
async def test_ollama_options_serialization():
    provider = OllamaProvider(base_url="http://localhost:11434", model="llama3")
    options = AIRequestOptions(
        temperature=0.3,
        top_p=0.85,
        max_tokens=500,
        stop_sequences=["###", "End"],
    )

    mock_response = MagicMock()
    mock_response.json.return_value = {"response": "Generated output"}
    mock_response.raise_for_status.return_value = None

    mock_client = AsyncMock()
    mock_client.post.return_value = mock_response

    with patch("httpx.AsyncClient", return_value=mock_client) as mock_cls:
        mock_cls.return_value.__aenter__.return_value = mock_client

        result = await provider.generate(
            prompt="Write a scene",
            system_prompt="You are a novelist.",
            options=options,
        )

        assert result == "Generated output"
        mock_client.post.assert_called_once_with(
            "http://localhost:11434/api/generate",
            json={
                "model": "llama3",
                "prompt": "Write a scene",
                "system": "You are a novelist.",
                "stream": False,
                "options": {
                    "temperature": 0.3,
                    "top_p": 0.85,
                    "num_predict": 500,
                    "stop": ["###", "End"],
                },
            },
        )


@pytest.mark.asyncio
async def test_openai_options_serialization():
    provider = OpenAICompatibleProvider(
        base_url="https://api.openai.com/v1",
        api_key="sk-testkey",
        model="gpt-4o",
    )
    options = AIRequestOptions(
        temperature=0.5,
        top_p=0.8,
        max_tokens=1000,
        stop_sequences=["STOP"],
    )

    mock_response = MagicMock()
    mock_response.json.return_value = {
        "choices": [{"message": {"content": "OpenAI generated prose"}}]
    }
    mock_response.raise_for_status.return_value = None

    mock_client = AsyncMock()
    mock_client.post.return_value = mock_response

    with patch("httpx.AsyncClient", return_value=mock_client) as mock_cls:
        mock_cls.return_value.__aenter__.return_value = mock_client

        result = await provider.generate(
            prompt="Continue the narrative",
            system_prompt="Master of prose",
            options=options,
        )

        assert result == "OpenAI generated prose"
        mock_client.post.assert_called_once_with(
            "https://api.openai.com/v1/chat/completions",
            headers={
                "Authorization": "Bearer sk-testkey",
                "Content-Type": "application/json",
            },
            json={
                "model": "gpt-4o",
                "messages": [
                    {"role": "system", "content": "Master of prose"},
                    {"role": "user", "content": "Continue the narrative"},
                ],
                "stream": False,
                "temperature": 0.5,
                "top_p": 0.8,
                "max_tokens": 1000,
                "stop": ["STOP"],
            },
        )


@pytest.mark.asyncio
async def test_ollama_timeout_raises_ai_provider_timeout_error():
    provider = OllamaProvider(base_url="http://localhost:11434", model="llama3")

    mock_client = AsyncMock()
    mock_client.post.side_effect = httpx.ReadTimeout("Ollama read timed out")

    with patch("httpx.AsyncClient", return_value=mock_client) as mock_cls:
        mock_cls.return_value.__aenter__.return_value = mock_client

        with pytest.raises(AIProviderTimeoutError) as exc_info:
            await provider.generate("Test prompt")

        assert "timed out" in str(exc_info.value).lower()


@pytest.mark.asyncio
async def test_ollama_connect_error_raises_ai_provider_connection_error():
    provider = OllamaProvider(base_url="http://localhost:11434", model="llama3")

    mock_client = AsyncMock()
    mock_client.post.side_effect = httpx.ConnectError("Connection refused")

    with patch("httpx.AsyncClient", return_value=mock_client) as mock_cls:
        mock_cls.return_value.__aenter__.return_value = mock_client

        with pytest.raises(AIProviderConnectionError) as exc_info:
            await provider.generate("Test prompt")

        assert "failed to connect" in str(exc_info.value).lower()


@pytest.mark.asyncio
async def test_openai_timeout_raises_ai_provider_timeout_error():
    provider = OpenAICompatibleProvider(
        base_url="https://api.openai.com/v1", api_key="sk-test", model="gpt-4"
    )

    mock_client = AsyncMock()
    mock_client.post.side_effect = httpx.ConnectTimeout("OpenAI connect timed out")

    with patch("httpx.AsyncClient", return_value=mock_client) as mock_cls:
        mock_cls.return_value.__aenter__.return_value = mock_client

        with pytest.raises(AIProviderTimeoutError) as exc_info:
            await provider.generate("Test prompt")

        assert "timed out" in str(exc_info.value).lower()


@pytest.mark.asyncio
async def test_ollama_streaming_cancellation_closes_response():
    provider = OllamaProvider(base_url="http://localhost:11434", model="llama3")

    async def mock_aiter_lines():
        yield json.dumps({"response": "Token 1", "done": False})
        yield json.dumps({"response": "Token 2", "done": False})
        yield json.dumps({"response": "Token 3", "done": False})
        yield json.dumps({"response": "", "done": True})

    mock_response = MagicMock()
    mock_response.raise_for_status.return_value = None
    mock_response.aiter_lines = mock_aiter_lines
    mock_response.aclose = AsyncMock()

    mock_client = AsyncMock()
    mock_stream_context = MagicMock()
    mock_stream_context.__aenter__ = AsyncMock(return_value=mock_response)
    mock_stream_context.__aexit__ = AsyncMock(return_value=None)
    mock_client.stream = MagicMock(return_value=mock_stream_context)

    with patch("httpx.AsyncClient", return_value=mock_client) as mock_cls:
        mock_cls.return_value.__aenter__.return_value = mock_client

        collected_tokens = []
        gen = provider.generate_stream("Tell a story")
        # Consume only 2 tokens and abort early via aclose()
        async for token in gen:
            collected_tokens.append(token)
            if len(collected_tokens) == 2:
                break
        await gen.aclose()

        assert collected_tokens == ["Token 1", "Token 2"]
        mock_response.aclose.assert_awaited()


@pytest.mark.asyncio
async def test_openai_streaming_cancellation_closes_response():
    provider = OpenAICompatibleProvider(
        base_url="https://api.openai.com/v1", api_key="sk-test", model="gpt-4"
    )

    async def mock_aiter_lines():
        yield 'data: {"choices": [{"delta": {"content": "Chunk A"}}]}'
        yield 'data: {"choices": [{"delta": {"content": "Chunk B"}}]}'
        yield 'data: {"choices": [{"delta": {"content": "Chunk C"}}]}'
        yield "data: [DONE]"

    mock_response = MagicMock()
    mock_response.raise_for_status.return_value = None
    mock_response.aiter_lines = mock_aiter_lines
    mock_response.aclose = AsyncMock()

    mock_client = AsyncMock()
    mock_stream_context = MagicMock()
    mock_stream_context.__aenter__ = AsyncMock(return_value=mock_response)
    mock_stream_context.__aexit__ = AsyncMock(return_value=None)
    mock_client.stream = MagicMock(return_value=mock_stream_context)

    with patch("httpx.AsyncClient", return_value=mock_client) as mock_cls:
        mock_cls.return_value.__aenter__.return_value = mock_client

        collected_chunks = []
        gen = provider.generate_stream("Write dialogue")
        async for chunk in gen:
            collected_chunks.append(chunk)
            if len(collected_chunks) == 2:
                break
        await gen.aclose()

        assert collected_chunks == ["Chunk A", "Chunk B"]
        mock_response.aclose.assert_awaited()


@pytest.mark.asyncio
async def test_ollama_think_option_serialization():
    provider = OllamaProvider(base_url="http://localhost:11434", model="qwen3:8b")
    options = AIRequestOptions(temperature=0.4, think=False)

    mock_response = MagicMock()
    mock_response.json.return_value = {"response": "Direct output"}
    mock_response.raise_for_status.return_value = None

    mock_client = AsyncMock()
    mock_client.post.return_value = mock_response

    with patch("httpx.AsyncClient", return_value=mock_client) as mock_cls:
        mock_cls.return_value.__aenter__.return_value = mock_client
        result = await provider.generate("Hello", options=options)
        assert result == "Direct output"
        sent_json = mock_client.post.call_args.kwargs["json"]
        assert sent_json["think"] is False
        assert sent_json["options"]["temperature"] == 0.4


@pytest.mark.asyncio
async def test_ollama_malformed_response_raises_ai_provider_error():
    provider = OllamaProvider(base_url="http://localhost:11434", model="qwen3:8b")

    mock_response = MagicMock()
    mock_response.raise_for_status.return_value = None
    mock_response.json.side_effect = ValueError("Invalid JSON")

    mock_client = AsyncMock()
    mock_client.post.return_value = mock_response

    with patch("httpx.AsyncClient", return_value=mock_client) as mock_cls:
        mock_cls.return_value.__aenter__.return_value = mock_client
        with pytest.raises(AIProviderError) as exc_info:
            await provider.generate("Hello")
        assert "malformed response" in str(exc_info.value).lower()
