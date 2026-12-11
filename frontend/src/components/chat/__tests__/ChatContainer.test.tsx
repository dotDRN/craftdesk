import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { ChatContainer } from '../ChatContainer';
import { ChatSidebar } from '../ChatSidebar';
import { useChatStore } from '../../../stores/useChatStore';
import { useContextStore } from '../../../stores/useContextStore';
import { useProposalStore } from '../../../stores/useProposalStore';
import { useWorkspaceStore } from '../../../stores/useWorkspaceStore';
import { workspaceIndexSync } from '../../../core/filesystem/WorkspaceIndexSync';
import { aiClient } from '../../../api/aiClient';
import type { StreamCallbacks } from '../../../api/aiClient';

// @ts-expect-error React act environment configuration
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function changeTextarea(textarea: HTMLTextAreaElement, value: string) {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
  if (descriptor?.set) {
    descriptor.set.call(textarea, value);
  } else {
    textarea.value = value;
  }
  textarea.dispatchEvent(new Event('input', { bubbles: true }));
  textarea.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('ChatContainer Component', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.restoreAllMocks();
    useChatStore.setState({
      conversations: [],
      activeConversationId: null,
      messages: [],
      isChatSidebarOpen: true,
    });
    useChatStore.getState().clearMessages();
    useContextStore.getState().clearContext();
    useProposalStore.getState().reset();

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    // Mock scrollIntoView
    Element.prototype.scrollIntoView = vi.fn();
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it('renders initial empty state with model badge, context indicator, and prompt templates', () => {
    act(() => {
      root.render(<ChatContainer />);
    });

    const modelBadge = container.querySelector('[data-testid="chat-model-badge"]');
    expect(modelBadge).not.toBeNull();

    const contextIndicator = container.querySelector('[data-testid="context-indicator"]');
    expect(contextIndicator).not.toBeNull();
    expect(contextIndicator?.textContent).toContain('0 files');

    expect(container.textContent).toContain('AI Workspace');
    expect(container.textContent).toContain('Brainstorm 3 dramatic plot twists');
  });

  it('updates context indicator when files are attached in useContextStore', () => {
    act(() => {
      useContextStore.getState().attachFile('World.md', 'World.md', 'Map of the continent');
    });

    act(() => {
      root.render(<ChatContainer />);
    });

    const contextIndicator = container.querySelector('[data-testid="context-indicator"]');
    expect(contextIndicator?.textContent).toContain('1 file');
  });

  it('pre-fills input when clicking an empty-state suggestion', () => {
    act(() => {
      root.render(<ChatContainer />);
    });

    const suggestionBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Brainstorm 3 dramatic plot twists'),
    );
    expect(suggestionBtn).toBeDefined();

    act(() => {
      suggestionBtn?.click();
    });

    const textarea = container.querySelector('textarea') as HTMLTextAreaElement;
    expect(textarea.value).toBe('Brainstorm 3 dramatic plot twists for this scene');
  });

  it('sends user message and invokes aiClient.streamChat with compiled context', async () => {
    let capturedPayload: any = null;
    let capturedCallbacks: StreamCallbacks | null = null;
    let resolveStream: () => void = () => {};

    vi.spyOn(aiClient, 'streamChat').mockImplementation((payload, callbacks) => {
      capturedPayload = payload;
      capturedCallbacks = callbacks;
      return new Promise<void>((resolve) => {
        resolveStream = resolve;
      });
    });

    act(() => {
      useContextStore.getState().attachFile('Characters.md', 'Characters.md', 'Evelyn is secretive.');
    });

    act(() => {
      root.render(<ChatContainer />);
    });

    const textarea = container.querySelector('textarea') as HTMLTextAreaElement;
    act(() => {
      changeTextarea(textarea, 'How would Evelyn react?');
    });

    const sendBtn = container.querySelector('[data-testid="send-message-btn"]') as HTMLButtonElement;
    expect(sendBtn).not.toBeNull();

    act(() => {
      sendBtn.click();
    });

    // Check payload passed to streamChat
    expect(capturedPayload).not.toBeNull();
    expect(capturedPayload.messages).toEqual([
      { role: 'user', content: 'How would Evelyn react?' },
    ]);
    expect(capturedPayload.context).toContain('=== FILE: Characters.md ===');
    expect(capturedPayload.context).toContain('Evelyn is secretive.');

    // Simulate streaming token
    act(() => {
      capturedCallbacks?.onToken?.('She pauses and ');
    });

    const streamingBubble = container.querySelector('[data-testid="streaming-bubble"]');
    expect(streamingBubble).not.toBeNull();
    expect(streamingBubble?.textContent).toContain('She pauses and');

    // Simulate done
    await act(async () => {
      capturedCallbacks?.onDone?.('She pauses and lowers her gaze.');
      resolveStream();
    });

    // Stream finished, assistant message now rendered in chat
    const assistantMsg = container.querySelector('[data-testid="chat-message-assistant"]');
    expect(assistantMsg).not.toBeNull();
    expect(assistantMsg?.textContent).toContain('She pauses and');
  });

  it('allows halting generation with the stop button', async () => {
    let capturedSignal: AbortSignal | undefined;

    vi.spyOn(aiClient, 'streamChat').mockImplementation((_payload, _callbacks, signal) => {
      capturedSignal = signal;
      return new Promise<void>((resolve) => {
        signal?.addEventListener('abort', () => resolve());
      });
    });

    act(() => {
      root.render(<ChatContainer />);
    });

    const textarea = container.querySelector('textarea') as HTMLTextAreaElement;
    act(() => {
      changeTextarea(textarea, 'Long question');
    });

    const sendBtn = container.querySelector('[data-testid="send-message-btn"]') as HTMLButtonElement;
    act(() => {
      sendBtn.click();
    });

    expect(useChatStore.getState().isStreaming).toBe(true);

    const stopBtn = container.querySelector('[data-testid="stop-streaming-btn"]') as HTMLButtonElement;
    expect(stopBtn).not.toBeNull();

    act(() => {
      stopBtn.click();
    });

    expect(capturedSignal?.aborted).toBe(true);
    expect(useChatStore.getState().isStreaming).toBe(false);
  });

  it('clears messages when clicking the clear chat button', () => {
    act(() => {
      useChatStore.getState().addMessage({ role: 'user', content: 'Message 1' });
      useChatStore.getState().addMessage({ role: 'assistant', content: 'Reply 1' });
    });

    act(() => {
      root.render(<ChatContainer />);
    });

    expect(container.querySelectorAll('[data-testid^="chat-message-"]')).toHaveLength(2);

    const clearBtn = container.querySelector('[data-testid="clear-chat-btn"]') as HTMLButtonElement;
    expect(clearBtn).not.toBeNull();

    act(() => {
      clearBtn.click();
    });

    expect(useChatStore.getState().messages).toHaveLength(0);
    expect(container.querySelectorAll('[data-testid^="chat-message-"]')).toHaveLength(0);
  });

  it('bridges assistant message to proposal pipeline via Insert as Proposal', () => {
    act(() => {
      useChatStore.getState().addMessage({
        role: 'assistant',
        content: 'Proposed paragraph for the manuscript.',
      });
    });

    act(() => {
      root.render(<ChatContainer />);
    });

    const insertBtn = container.querySelector('button[aria-label="Insert as Proposal"]') as HTMLButtonElement;
    expect(insertBtn).not.toBeNull();

    act(() => {
      insertBtn.click();
    });

    const proposalState = useProposalStore.getState();
    expect(proposalState.isPanelOpen).toBe(true);
    expect(proposalState.proposedText).toBe('Proposed paragraph for the manuscript.');
    expect(proposalState.activeSnapshot).toBeDefined();
  });

  it('renders ChatSidebar with conversation history, switches threads, and deletes conversations', () => {
    let conv1Id = '';
    let conv2Id = '';

    act(() => {
      conv1Id = useChatStore.getState().createNewConversation('Chapter 1 Brainstorm');
      useChatStore.getState().addMessage({ role: 'user', content: 'Plot outline for Chapter 1' });

      conv2Id = useChatStore.getState().createNewConversation('Character Dialogue');
      useChatStore.getState().addMessage({ role: 'user', content: 'Dialogue between Aria and Kael' });
    });

    act(() => {
      root.render(
        <div className="flex">
          <ChatSidebar />
          <ChatContainer />
        </div>,
      );
    });

    const sidebar = container.querySelector('[data-testid="chat-history-sidebar"]');
    expect(sidebar).not.toBeNull();
    expect(sidebar?.className).toContain('w-[260px]');

    // Both conversations are listed in sidebar
    const item1 = container.querySelector(`[data-testid="conversation-item-${conv1Id}"]`) as HTMLElement;
    const item2 = container.querySelector(`[data-testid="conversation-item-${conv2Id}"]`) as HTMLElement;
    expect(item1).not.toBeNull();
    expect(item2).not.toBeNull();
    expect(item1.textContent).toContain('Chapter 1 Brainstorm');
    expect(item2.textContent).toContain('Character Dialogue');

    // Currently active is conv2
    expect(container.textContent).toContain('Dialogue between Aria and Kael');

    // Click conv1 in sidebar -> switches message view to conv1
    act(() => {
      item1.click();
    });
    expect(useChatStore.getState().activeConversationId).toBe(conv1Id);
    expect(container.textContent).toContain('Plot outline for Chapter 1');

    // Click New Chat button in sidebar -> creates empty thread
    const newChatBtn = container.querySelector('[data-testid="new-conversation-btn"]') as HTMLButtonElement;
    act(() => {
      newChatBtn.click();
    });
    expect(useChatStore.getState().conversations).toHaveLength(3);
    expect(useChatStore.getState().messages).toHaveLength(0);

    // Delete conv1
    const deleteConv1Btn = container.querySelector(`[data-testid="delete-conversation-${conv1Id}"]`) as HTMLButtonElement;
    act(() => {
      deleteConv1Btn.click();
    });
    expect(useChatStore.getState().conversations).toHaveLength(2);
    expect(container.querySelector(`[data-testid="conversation-item-${conv1Id}"]`)).toBeNull();

    // Toggle sidebar collapse from ChatContainer header
    const toggleSidebarBtn = container.querySelector('[data-testid="toggle-chat-sidebar-btn"]') as HTMLButtonElement;
    act(() => {
      toggleSidebarBtn.click();
    });
    expect(useChatStore.getState().isChatSidebarOpen).toBe(false);
    expect(sidebar?.className).toContain('w-0');
  });

  it('renders removable context attachment badges in the composer and renders markdown tables and code blocks', () => {
    act(() => {
      useContextStore.getState().attachFile('Lore.md', 'Lore.md', 'Ancient kingdom history');
      useChatStore.getState().addMessage({
        role: 'assistant',
        content:
          '| Character | Role |\n| --- | --- |\n| Aria | Protagonist |\n\n```ts\nconst chapter = 1;\n```',
      });
    });

    act(() => {
      root.render(<ChatContainer />);
    });

    // Verify context badge in composer
    const badgesContainer = container.querySelector('[data-testid="composer-context-badges"]');
    expect(badgesContainer).not.toBeNull();
    const loreBadge = container.querySelector('[data-testid="context-badge-Lore.md"]');
    expect(loreBadge).not.toBeNull();
    expect(loreBadge?.textContent).toContain('Lore.md');

    // Verify markdown table and code block rendered in assistant message
    const mdContent = container.querySelector('[data-testid="assistant-markdown-content"]');
    expect(mdContent).not.toBeNull();
    expect(mdContent?.querySelector('table')).not.toBeNull();
    expect(mdContent?.querySelector('pre code')).not.toBeNull();

    // Detach context file via badge remove button
    const removeBtn = loreBadge?.querySelector('button') as HTMLButtonElement;
    act(() => {
      removeBtn.click();
    });
    expect(useContextStore.getState().attachedFiles).toHaveLength(0);
    expect(container.querySelector('[data-testid="composer-context-badges"]')).toBeNull();
  });

  it('preserves partial assistant response on mid-stream error and retries on Retry click', async () => {
    let callCount = 0;
    vi.spyOn(aiClient, 'streamChat').mockImplementation(async (_payload, callbacks) => {
      callCount += 1;
      if (callCount === 1) {
        callbacks.onToken?.('Partial draft before failure.');
        callbacks.onError?.(new Error('Connection interrupted'));
      } else {
        callbacks.onToken?.('Recovered response.');
        callbacks.onDone?.('Recovered response.');
      }
    });

    act(() => {
      root.render(<ChatContainer />);
    });

    const textarea = container.querySelector('textarea') as HTMLTextAreaElement;
    act(() => {
      changeTextarea(textarea, 'Write an opening hook');
    });

    const sendBtn = container.querySelector('[data-testid="send-message-btn"]') as HTMLButtonElement;
    await act(async () => {
      sendBtn.click();
    });

    // Partial response is committed as an assistant message and error banner with Retry button appears
    expect(useChatStore.getState().messages).toHaveLength(2);
    expect(useChatStore.getState().messages[1].content).toBe('Partial draft before failure.');
    expect(container.textContent).toContain('Connection interrupted');

    const retryBtn = container.querySelector('[data-testid="retry-chat-btn"]') as HTMLButtonElement;
    expect(retryBtn).not.toBeNull();

    await act(async () => {
      retryBtn.click();
    });

    expect(callCount).toBe(2);
    expect(useChatStore.getState().error).toBeNull();
    expect(useChatStore.getState().messages).toHaveLength(3);
    expect(useChatStore.getState().messages[2].content).toBe('Recovered response.');
  });

  it('sends clean prose active_document_excerpt from live canonicalContent for binary .docx tabs instead of raw JSON cleanSnapshot', async () => {
    workspaceIndexSync.setCurrentProjectId('proj-docx-1');
    useWorkspaceStore.setState({
      activeTabPath: 'Novel.docx',
      openTabs: [
        {
          path: 'Novel.docx',
          name: 'Novel.docx',
          handle: {} as any,
          parentHandle: {} as any,
          isDirty: true,
          cleanSnapshot: '{"type":"document","children":[{"type":"paragraph","children":[{"type":"text","text":"Stale JSON AST"}]}]}',
          canonicalContent: {
            type: 'document',
            children: [
              {
                type: 'heading',
                level: 1,
                children: [{ type: 'text', text: 'Prologue' }],
              },
              {
                type: 'paragraph',
                children: [{ type: 'text', text: 'Elena opened the brass locket.' }],
              },
            ],
          },
        },
      ],
    });

    const streamSpy = vi
      .spyOn(aiClient, 'streamChat')
      .mockImplementation(async (_payload, callbacks) => {
        callbacks.onDone?.('Read it.');
      });

    act(() => {
      root.render(<ChatContainer />);
    });

    const textarea = container.querySelector('textarea') as HTMLTextAreaElement;
    act(() => {
      changeTextarea(textarea, 'What is Elena holding?');
    });
    const sendBtn = container.querySelector('[data-testid="send-message-btn"]') as HTMLButtonElement;
    await act(async () => {
      sendBtn.click();
    });

    expect(streamSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        active_doc_path: 'Novel.docx',
        active_document_excerpt: 'Prologue\n\nElena opened the brass locket.',
      }),
      expect.anything(),
      expect.anything(),
    );
    expect(container.querySelector('[data-testid="rag-context-receipt"]')).toBeNull();

    workspaceIndexSync.setCurrentProjectId(null);
    useWorkspaceStore.setState({ activeTabPath: null, openTabs: [] });
  });

  it('sends active_document_excerpt and other open tabs even without project_id, opens context preview, and shows context errors', async () => {
    workspaceIndexSync.setCurrentProjectId(null);
    useWorkspaceStore.setState({
      activeTabPath: 'DocA.md',
      openTabs: [
        {
          path: 'DocA.md',
          name: 'DocA.md',
          isDirty: false,
          cleanSnapshot: 'Active tab content in DocA.',
        },
        {
          path: 'DocB.docx',
          name: 'DocB.docx',
          isDirty: false,
          canonicalContent: {
            type: 'document',
            children: [
              {
                type: 'paragraph',
                children: [{ type: 'text', text: 'Second tab prose in DocB.' }],
              },
            ],
          },
        },
      ],
    });
    useContextStore.getState().attachFile('external://Guide.docx', 'Guide.docx', 'Guide rules.');
    useContextStore.getState().setError('Unsupported file test error');

    const streamSpy = vi
      .spyOn(aiClient, 'streamChat')
      .mockImplementation(async (_payload, callbacks) => {
        callbacks.onDone?.('Read both tabs.', { conversation_id: 'server-conv-55' });
      });

    act(() => {
      root.render(<ChatContainer />);
    });

    // Context error banner is visible
    expect(container.querySelector('[data-testid="chat-context-error"]')?.textContent).toContain(
      'Unsupported file test error',
    );

    // Clicking context-indicator opens ContextPreviewDialog
    const indicator = container.querySelector('[data-testid="context-indicator"]') as HTMLButtonElement;
    act(() => {
      indicator.click();
    });
    const preview = document.querySelector('[data-testid="compiled-context-preview"]');
    expect(preview?.textContent).toContain('=== FILE: Guide.docx ===');
    expect(preview?.textContent).toContain('Guide rules.');

    const textarea = container.querySelector('textarea') as HTMLTextAreaElement;
    act(() => {
      changeTextarea(textarea, 'Compare DocA and DocB');
    });
    const sendBtn = container.querySelector('[data-testid="send-message-btn"]') as HTMLButtonElement;
    await act(async () => {
      sendBtn.click();
    });

    expect(streamSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        active_doc_path: 'DocA.md',
        active_document_excerpt: 'Active tab content in DocA.',
        context: expect.stringContaining('=== OPEN WORKSPACE TAB: DocB.docx ==='),
        include_context_usage: true,
      }),
      expect.anything(),
      expect.anything(),
    );
    expect(useChatStore.getState().activeConversationId).toBe('server-conv-55');
    useWorkspaceStore.setState({ activeTabPath: null, openTabs: [] });
  });

  it('renders compact context usage ring icon beside message bar and opens breakdown popover on click', async () => {
    let capturedCallbacks: StreamCallbacks | null = null;
    vi.spyOn(aiClient, 'streamChat').mockImplementation(async (_payload, callbacks) => {
      capturedCallbacks = callbacks;
      callbacks.onContextUsage?.({
        prompt_tokens: 9200,
        context_tokens: 8600,
        history_tokens: 600,
        context_window: 12288,
        usage_percent: 74.9,
        coverage_percent: 62.0,
        truncated: true,
        file_coverage: [
          {
            name: 'BigNovel.docx',
            included_chars: 12400,
            total_chars: 20000,
            coverage_percent: 62.0,
            truncated: true,
          },
        ],
      });
      callbacks.onDone?.('Verified answer.');
    });

    act(() => {
      useContextStore.getState().attachFile('external://BigNovel.docx', 'BigNovel.docx', 'Story text.');
      root.render(<ChatContainer />);
    });

    // Full-width bar above composer is removed; compact trigger icon + % is beside message bar
    expect(container.querySelector('[data-testid="chat-context-usage-bar"]')).toBeNull();
    const trigger = container.querySelector('[data-testid="chat-context-usage-trigger"]') as HTMLButtonElement;
    const usagePercent = container.querySelector('[data-testid="chat-context-usage-percent"]');
    expect(trigger).not.toBeNull();
    expect(usagePercent?.textContent).toContain('%');

    // Click icon to inspect detailed context breakdown
    act(() => {
      trigger.click();
    });
    const popover = container.querySelector('[data-testid="chat-context-usage-popover"]');
    expect(popover).not.toBeNull();
    expect(container.querySelector('[data-testid="chat-context-readability"]')?.textContent).toContain(
      '100% readable',
    );
    expect(container.querySelector('[data-testid="chat-manage-context-btn"]')).not.toBeNull();

    const textarea = container.querySelector('textarea') as HTMLTextAreaElement;
    act(() => {
      changeTextarea(textarea, 'Summarize BigNovel.docx');
    });
    const sendBtn = container.querySelector('[data-testid="send-message-btn"]') as HTMLButtonElement;
    await act(async () => {
      sendBtn.click();
    });

    expect(capturedCallbacks).not.toBeNull();
    expect(usagePercent?.textContent).toContain('75%');
    expect(popover?.textContent).toContain('9,200 / 12,288 tok');
    expect(container.querySelector('[data-testid="chat-context-readability"]')?.textContent).toContain(
      '62% direct fit',
    );
  });
});

