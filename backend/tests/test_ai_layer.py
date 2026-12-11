import pytest
from unittest.mock import AsyncMock, patch, MagicMock
from ai.prompt_builder import PromptBuilder
from ai.providers.ollama_provider import OllamaProvider
from ai.providers.openai_provider import OpenAICompatibleProvider
from services.ai_service import AIService
from database.database import AIProvider


def test_prompt_builder(tmp_path):
    # Create a temporary prompt file
    prompt_file = tmp_path / "test_prompt.md"
    prompt_file.write_text("Hello {{ name }}, you are in {{ location }}.")

    builder = PromptBuilder(prompts_dir=str(tmp_path))
    result = builder.build("test_prompt", {"name": "Alice", "location": "Wonderland"})

    assert result == "Hello Alice, you are in Wonderland."


@pytest.mark.asyncio
async def test_ollama_provider_generate():
    provider = OllamaProvider(base_url="http://test", model="test-model")

    # Mock httpx response
    mock_response = MagicMock()
    mock_response.json.return_value = {"response": "Mocked Ollama Output"}
    mock_response.raise_for_status.return_value = None

    mock_client_instance = AsyncMock()
    mock_client_instance.post.return_value = mock_response

    with patch(
        "httpx.AsyncClient", return_value=mock_client_instance
    ) as mock_client_cls:
        # We also need to mock __aenter__ because httpx.AsyncClient is an async context manager
        mock_client_cls.return_value.__aenter__.return_value = mock_client_instance

        result = await provider.generate("Test prompt")
        assert result == "Mocked Ollama Output"
        mock_client_instance.post.assert_called_once_with(
            "http://test/api/generate",
            json={"model": "test-model", "prompt": "Test prompt", "stream": False},
        )


@pytest.mark.asyncio
async def test_openai_provider_generate():
    provider = OpenAICompatibleProvider(
        base_url="http://test", api_key="sk-test", model="test-model"
    )

    mock_response = MagicMock()
    mock_response.json.return_value = {
        "choices": [{"message": {"content": "Mocked OpenAI Output"}}]
    }
    mock_response.raise_for_status.return_value = None

    mock_client_instance = AsyncMock()
    mock_client_instance.post.return_value = mock_response

    with patch(
        "httpx.AsyncClient", return_value=mock_client_instance
    ) as mock_client_cls:
        mock_client_cls.return_value.__aenter__.return_value = mock_client_instance

        result = await provider.generate("Test prompt")
        assert result == "Mocked OpenAI Output"
        mock_client_instance.post.assert_called_once_with(
            "http://test/chat/completions",
            headers={
                "Authorization": "Bearer sk-test",
                "Content-Type": "application/json",
            },
            json={
                "model": "test-model",
                "messages": [{"role": "user", "content": "Test prompt"}],
                "stream": False,
            },
        )


@pytest.mark.asyncio
async def test_ai_service_factory():
    mock_repo = AsyncMock()
    mock_repo.get_active.return_value = AIProvider(
        id="123",
        name="Test",
        provider_type="ollama",
        base_url="http://local",
        default_model="llama",
    )

    service = AIService(mock_repo)
    provider_instance = await service._get_active_provider_instance()

    assert isinstance(provider_instance, OllamaProvider)
    assert provider_instance.base_url == "http://local"
    assert provider_instance.model == "llama"
