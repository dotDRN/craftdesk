import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  useProviderStore,
  type AIProvider,
  type ModelQuotaStatus,
} from '../../../stores/useProviderStore';
import { ModelPickerPopover } from '../ModelPickerPopover';
import { BottomAIBar } from '../../editor/BottomAIBar';
import { ChatContainer } from '../../chat/ChatContainer';
import { FloatingActionMenu } from '../../editor/FloatingActionMenu';
import { useChatStore } from '../../../stores/useChatStore';
import { useWorkspaceStore } from '../../../stores/useWorkspaceStore';
import { useUIStore } from '../../../stores/useUIStore';

// @ts-expect-error React act environment configuration
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function makeProviders(): AIProvider[] {
  return [
    {
      id: 'prov-claude',
      name: 'Anthropic',
      provider_type: 'anthropic',
      default_model: 'claude-sonnet-4-20250514',
      is_active: true,
      context_window: 200000,
      has_api_key: true,
      api_key_hint: 'sk-...1234',
      enabled_models: [
        { id: 'claude-sonnet-4-20250514', label: 'Claude Sonnet 4', context_window: 200000 },
        { id: 'claude-3-5-haiku-latest', label: 'Claude 3.5 Haiku', context_window: 200000 },
      ],
    },
    {
      id: 'prov-ollama',
      name: 'Local Ollama',
      provider_type: 'ollama',
      base_url: 'http://localhost:11434',
      default_model: 'qwen3:8b',
      is_active: false,
      context_window: 32768,
      enabled_models: [
        { id: 'qwen3:8b', label: 'Qwen 3 8B', context_window: 32768 },
        { id: 'llama3.1:8b', label: 'Llama 3.1 8B', context_window: 131072 },
      ],
    },
  ];
}

function makeQuotaMap(): Record<string, ModelQuotaStatus> {
  const futureReset = Math.floor(Date.now() / 1000) + 900;
  return {
    'prov-claude::claude-sonnet-4-20250514': {
      provider_id: 'prov-claude',
      provider_name: 'Anthropic',
      provider_type: 'anthropic',
      model: 'claude-sonnet-4-20250514',
      label: 'Claude Sonnet 4',
      is_local: false,
      status: 'available',
      remaining_percent: 72,
      percent_source: 'user_budget',
      reset_at: futureReset,
      usage_today: { requests: 4, prompt_tokens: 1200, completion_tokens: 400, cost_usd: 0.01 },
      usage_period: {
        requests: 4,
        tokens: 1600,
        cost_usd: 0.01,
        budget_type: 'usd',
        budget_limit: 5,
        budget_period: 'monthly',
      },
      context_window: 200000,
    },
    'prov-claude::claude-3-5-haiku-latest': {
      provider_id: 'prov-claude',
      provider_name: 'Anthropic',
      provider_type: 'anthropic',
      model: 'claude-3-5-haiku-latest',
      label: 'Claude 3.5 Haiku',
      is_local: false,
      status: 'cooldown',
      remaining_percent: 0,
      percent_source: 'rate_limit',
      reset_at: futureReset,
      reason: 'RPM exceeded',
      usage_today: { requests: 10, prompt_tokens: 2000, completion_tokens: 500, cost_usd: 0.004 },
      usage_period: {
        requests: 10,
        tokens: 2500,
        cost_usd: 0.004,
        budget_type: 'none',
        budget_limit: null,
        budget_period: 'monthly',
      },
      context_window: 200000,
    },
    'prov-ollama::qwen3:8b': {
      provider_id: 'prov-ollama',
      provider_name: 'Local Ollama',
      provider_type: 'ollama',
      model: 'qwen3:8b',
      label: 'Qwen 3 8B',
      is_local: true,
      status: 'available',
      remaining_percent: 100,
      percent_source: 'local',
      reset_at: null,
      usage_today: { requests: 2, prompt_tokens: 300, completion_tokens: 100, cost_usd: 0 },
      usage_period: {
        requests: 2,
        tokens: 400,
        cost_usd: 0,
        budget_type: 'none',
        budget_limit: null,
        budget_period: 'monthly',
      },
      context_window: 32768,
    },
    'prov-ollama::llama3.1:8b': {
      provider_id: 'prov-ollama',
      provider_name: 'Local Ollama',
      provider_type: 'ollama',
      model: 'llama3.1:8b',
      label: 'Llama 3.1 8B',
      is_local: true,
      status: 'available',
      remaining_percent: 100,
      percent_source: 'local',
      reset_at: null,
      usage_today: { requests: 0, prompt_tokens: 0, completion_tokens: 0, cost_usd: 0 },
      usage_period: {
        requests: 0,
        tokens: 0,
        cost_usd: 0,
        budget_type: 'none',
        budget_limit: null,
        budget_period: 'monthly',
      },
      context_window: 131072,
    },
  };
}

function setInputValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('Multi-Model Picker, Quota Display, VRAM Warning & Lockout', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    window.localStorage.clear();
    Element.prototype.scrollIntoView = vi.fn();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    useUIStore.setState({ activeDestination: 'workspace' });
    useWorkspaceStore.setState({ activeTabPath: 'ch1.md', openTabs: [], rootPath: '/proj' } as any);
    useChatStore.setState({
      messages: [],
      conversations: [],
      activeConversationId: null,
      isStreaming: false,
      activeResponse: '',
      error: null,
    });
    useProviderStore.setState({
      providers: makeProviders(),
      quotaStatuses: makeQuotaMap(),
      hasAnyAvailableModel: true,
      earliestResetAt: null,
      earliestResetModel: null,
      chatSelection: { providerId: 'prov-claude', model: 'claude-sonnet-4-20250514' },
      interactionBarSelection: { providerId: 'prov-ollama', model: 'qwen3:8b' },
      setActiveProvider: vi.fn(),
    });
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it('keeps Chat and Interaction Bar selections strictly independent without mutating global is_active', () => {
    const setActiveSpy = useProviderStore.getState().setActiveProvider;

    act(() => {
      root.render(<ModelPickerPopover surface="chat" />);
    });

    const badge = container.querySelector('[data-testid="chat-model-badge"]') as HTMLButtonElement;
    expect(badge.textContent).toContain('Claude Sonnet 4');
    expect(badge.textContent).toContain('72%');

    act(() => {
      badge.click();
    });
    const menu = container.querySelector('[data-testid="chat-model-menu"]') as HTMLElement;
    expect(menu).toBeTruthy();
    expect(menu.textContent).toContain('Resets');

    // Switch Chat to Local Llama 3.1 8B -> Interaction Bar remains Qwen 3 8B
    const llamaOption = container.querySelector(
      '[data-testid="model-option-prov-ollama-llama3.1:8b"]',
    ) as HTMLButtonElement;
    act(() => {
      llamaOption.click();
    });
    expect(setActiveSpy).not.toHaveBeenCalled();
    expect(useProviderStore.getState().chatSelection).toEqual({
      providerId: 'prov-ollama',
      model: 'llama3.1:8b',
    });
    expect(useProviderStore.getState().interactionBarSelection).toEqual({
      providerId: 'prov-ollama',
      model: 'qwen3:8b',
    });

    // Re-open picker to verify local VRAM concurrency warning appears for two different Ollama models
    act(() => {
      badge.click();
    });
    const vramWarn = container.querySelector('[data-testid="local-vram-warning"]');
    expect(vramWarn).toBeTruthy();
    expect(vramWarn?.textContent).toContain('swap VRAM');
  });

  it('locks AI-intensive controls when all models are exhausted while preserving Remember and history', () => {
    const futureReset = Math.floor(Date.now() / 1000) + 600;
    useProviderStore.setState({
      hasAnyAvailableModel: false,
      earliestResetAt: futureReset,
      earliestResetModel: 'claude-3-5-haiku-latest',
    });
    useChatStore.setState({
      messages: [
        { id: 'm1', role: 'user', content: 'Previous plot question', timestamp: Date.now() },
        { id: 'm2', role: 'assistant', content: 'Previous plot answer', timestamp: Date.now() },
      ],
    });

    // 1. BottomAIBar locks Run on normal prompts, unlocks on "Remember: ..."
    act(() => {
      root.render(<BottomAIBar docked />);
    });
    expect(container.querySelector('[data-testid="bottom-ai-exhausted-banner"]')).toBeTruthy();
    const barInput = container.querySelector('[data-testid="bottom-ai-input"]') as HTMLInputElement;
    const barSubmit = container.querySelector('[data-testid="bottom-ai-submit-btn"]') as HTMLButtonElement;

    act(() => {
      setInputValue(barInput, 'Rewrite this paragraph');
    });
    expect(barSubmit.disabled).toBe(true);

    act(() => {
      setInputValue(barInput, 'Remember: Elena has green eyes');
    });
    expect(barSubmit.disabled).toBe(false);

    // 2. ChatContainer keeps history readable and locks Send
    act(() => {
      root.render(<ChatContainer />);
    });
    expect(container.querySelector('[data-testid="chat-exhausted-banner"]')).toBeTruthy();
    expect(container.textContent).toContain('Previous plot question');
    const chatInput = container.querySelector('[data-testid="chat-input"]') as HTMLTextAreaElement;
    const sendBtn = container.querySelector('[data-testid="send-message-btn"]') as HTMLButtonElement;
    act(() => {
      setInputValue(chatInput, 'Brainstorm ending');
    });
    expect(sendBtn.disabled).toBe(true);

    // 3. FloatingActionMenu disables Rewrite and Fix Grammar
    act(() => {
      root.render(
        <FloatingActionMenu position={{ top: 100, left: 200 }} onClose={() => {}} />,
      );
    });
    const rewriteBtn = container.querySelector(
      'button[title*="All AI models reached their limit"]',
    ) as HTMLButtonElement;
    expect(rewriteBtn).toBeTruthy();
    expect(rewriteBtn.disabled).toBe(true);
  });
});
