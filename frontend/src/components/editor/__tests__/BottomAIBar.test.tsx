import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { BottomAIBar } from '../BottomAIBar';
import { ContextDropdown } from '../../context/ContextDropdown';
import { useProposalStore } from '../../../stores/useProposalStore';
import { useUIStore } from '../../../stores/useUIStore';
import { useWorkspaceStore } from '../../../stores/useWorkspaceStore';
import { useChatStore } from '../../../stores/useChatStore';
import { useContextStore } from '../../../stores/useContextStore';
import { useInteractionBarStore } from '../../../stores/useInteractionBarStore';
import { computeSelectionCharOffsets } from '../../../types/selection';
import { workspaceIndexSync } from '../../../core/filesystem/WorkspaceIndexSync';

// @ts-expect-error React act environment configuration
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function createMockStream(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
}

function setReactInputValue(input: HTMLInputElement, value: string) {
  const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    'value',
  )?.set;
  nativeInputValueSetter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('Universal AI Interaction Bar & 5-Tier Memory UI', () => {
  const originalFetch = globalThis.fetch;
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.restoreAllMocks();
    useProposalStore.getState().reset();
    useProposalStore.getState().setLiveSelection(null);
    useInteractionBarStore.getState().resetSession(null);
    useUIStore.getState().setContextPopoverOpen(true);
    workspaceIndexSync.setCurrentProjectId('proj-test-123');
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    globalThis.fetch = originalFetch;
    workspaceIndexSync.setCurrentProjectId(null);
  });

  it('focuses the interaction bar on Ctrl+K and updates scope pill when selection is active', () => {
    act(() => {
      root.render(<BottomAIBar />);
    });

    const input = container.querySelector('[data-testid="bottom-ai-input"]') as HTMLInputElement;
    expect(document.activeElement).not.toBe(input);

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }));
    });
    expect(document.activeElement).toBe(input);

    const scopePill = container.querySelector('[data-testid="bottom-ai-scope-pill"]');
    expect(scopePill?.textContent).toContain('Workspace');

    // Simulate live editor selection
    act(() => {
      useProposalStore.getState().setLiveSelection({
        id: 'snap-1',
        originalText: 'The clock struck thirteen in the cold square.',
        nodeKeys: ['n1'],
        startOffset: 50,
        endOffset: 95,
        contextBefore: 'Before.',
        contextAfter: 'After.',
        bufferVersion: 1,
        timestamp: Date.now(),
        documentPath: 'Chapters/Chapter1.md',
      });
    });

    expect(scopePill?.textContent).toContain('Selection (8w)');
  });

  it('streams POST /api/ai/interact, renders web citations, and mounts proposal automatically', async () => {
    const sseChunks = [
      'data: {"type": "start", "task_type": "edit"}\n\n',
      'data: {"type": "intent", "capability": "edit", "emits_proposal": true}\n\n',
      'data: {"type": "context_manifest", "sources": [{"source_type": "memory", "label": "Canon: Vance"}], "retrieval_mode": "hybrid", "total_tokens": 120}\n\n',
      'data: {"type": "web_sources", "results": [{"title": "Victorian Horology", "url": "https://example.org/clocks", "snippet": "Turret clocks."}]}\n\n',
      'data: {"type": "token", "content": "The iron bell tolled thirteen across the frostbitten square."}\n\n',
      'data: {"type": "proposal", "operation_type": "replace_selection", "original_text": "The clock struck thirteen in the cold square.", "proposed_text": "The iron bell tolled thirteen across the frostbitten square.", "document_path": "Chapters/Chapter1.md"}\n\n',
      'data: {"type": "done", "conversation_id": "conv-99"}\n\n',
    ];

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(createMockStream(sseChunks), {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      }),
    );

    useProposalStore.getState().setLiveSelection({
      id: 'snap-2',
      originalText: 'The clock struck thirteen in the cold square.',
      nodeKeys: ['n1'],
      startOffset: 10,
      endOffset: 55,
      contextBefore: '',
      contextAfter: '',
      bufferVersion: 2,
      timestamp: Date.now(),
      documentPath: 'Chapters/Chapter1.md',
    });

    act(() => {
      root.render(<BottomAIBar />);
    });

    const webToggle = container.querySelector(
      '[data-testid="bottom-ai-web-toggle"]',
    ) as HTMLButtonElement;
    act(() => {
      webToggle.click();
    });
    expect(webToggle.textContent).toContain('Web On');

    const input = container.querySelector('[data-testid="bottom-ai-input"]') as HTMLInputElement;
    act(() => {
      setReactInputValue(input, 'Rewrite with historically accurate turret clock imagery');
    });

    const submitBtn = container.querySelector(
      '[data-testid="bottom-ai-submit-btn"]',
    ) as HTMLButtonElement;
    await act(async () => {
      submitBtn.click();
    });

    expect(
      container.querySelector('[data-testid="bottom-ai-response-text"]')?.textContent,
    ).toContain('The iron bell tolled thirteen across the frostbitten square.');
    expect(
      container.querySelector('[data-testid="bottom-ai-intent-badge"]')?.textContent,
    ).toContain('edit');
    expect(
      container.querySelector('[data-testid="bottom-ai-manifest-badge"]')?.textContent,
    ).toContain('1 memory sources (120 tok)');
    expect(
      container.querySelector('[data-testid="bottom-ai-web-sources"]')?.textContent,
    ).toContain('Victorian Horology');

    // Verify proposal was automatically mounted into useProposalStore
    const propState = useProposalStore.getState();
    expect(propState.isPanelOpen).toBe(true);
    expect(propState.proposedText).toBe(
      'The iron bell tolled thirteen across the frostbitten square.',
    );
    expect(propState.activeSnapshot?.documentPath).toBe('Chapters/Chapter1.md');
  });

  it('switches to Story Canon tab in ContextDropdown and saves a new canon rule', async () => {
    vi.spyOn(workspaceIndexSync, 'listMemories').mockResolvedValue({
      memories: [
        {
          id: 'mem-1',
          category: 'character',
          subject: 'Captain Vance',
          content: 'Has a mechanical left hand.',
          authority: 'user_confirmed',
          status: 'confirmed',
          source_type: 'manual',
        },
      ],
    });
    const upsertSpy = vi.spyOn(workspaceIndexSync, 'upsertMemory').mockResolvedValue({
      id: 'mem-2',
      category: 'lore',
      subject: 'Oakhaven Currency',
      content: 'Golden crowns.',
      authority: 'user_confirmed',
      status: 'confirmed',
      source_type: 'manual',
    });

    act(() => {
      root.render(<ContextDropdown />);
    });

    const canonTabBtn = container.querySelector(
      '[data-testid="context-dropdown-tab-canon"]',
    ) as HTMLButtonElement;
    await act(async () => {
      canonTabBtn.click();
    });

    expect(container.querySelector('[data-testid="story-canon-panel"]')).toBeTruthy();
    expect(container.textContent).toContain('Captain Vance');

    const subjInput = container.querySelector(
      '[data-testid="canon-subject-input"]',
    ) as HTMLInputElement;
    const contentInput = container.querySelector(
      '[data-testid="canon-content-input"]',
    ) as HTMLInputElement;
    const addBtn = container.querySelector('[data-testid="canon-add-btn"]') as HTMLButtonElement;

    act(() => {
      setReactInputValue(subjInput, 'Oakhaven Currency');
      setReactInputValue(contentInput, 'Golden crowns.');
    });

    await act(async () => {
      addBtn.click();
    });

    expect(upsertSpy).toHaveBeenCalledWith(
      'proj-test-123',
      'character',
      'Oakhaven Currency',
      'Golden crowns.',
      'user_confirmed',
      'retrievable',
    );
  });

  it('computes exact selection character offsets on repeated words across text nodes', () => {
    const mockNodes = [
      { getKey: () => 'k1', getTextContent: () => '"Stop!" she shouted. ' },
      { getKey: () => 'k2', getTextContent: () => 'The guard did not move. ' },
      { getKey: () => 'k3', getTextContent: () => '"Stop!" she whispered.' },
    ];
    const mockRoot = {
      getAllTextNodes: () => mockNodes,
    };
    const fullText = mockNodes.map((n) => n.getTextContent()).join('');
    // Select the SECOND occurrence of '"Stop!"' in node k3 (offset 0..7 inside k3)
    const mockSelection = {
      anchor: { key: 'k3', offset: 0 },
      focus: { key: 'k3', offset: 7 },
    };

    const { startOffset, endOffset } = computeSelectionCharOffsets(
      mockRoot,
      mockSelection,
      fullText,
      '"Stop!"',
    );

    // Node k1 is 21 chars + Node k2 is 24 chars = 45 chars offset for k3!
    expect(startOffset).toBe(45);
    expect(endOffset).toBe(52);
  });

  it('uses valid theme surface variables, ignores cross-document liveSelection, and refreshes StoryCanonPanel reactively', async () => {
    const sseChunks = [
      'data: {"type": "start", "task_type": "qa"}\n\n',
      'data: {"type": "intent", "capability": "qa", "emits_proposal": false}\n\n',
      'data: {"type": "token", "content": "New chapter draft content."}\n\n',
      'data: {"type": "done", "conversation_id": "conv-100"}\n\n',
    ];
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(createMockStream(sseChunks), {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      }),
    );

    useWorkspaceStore.setState({
      activeTabPath: 'Chapter2.docx',
      openTabs: [],
    });

    // Stale liveSelection belongs to a different document
    useProposalStore.getState().setLiveSelection({
      id: 'snap-old',
      originalText: 'Old text from Chapter 1',
      nodeKeys: ['old-k'],
      startOffset: 0,
      endOffset: 23,
      contextBefore: '',
      contextAfter: '',
      bufferVersion: 1,
      timestamp: Date.now(),
      documentPath: 'Chapter1.docx',
    });

    act(() => {
      root.render(<BottomAIBar />);
    });

    // Ensure undefined CSS vars (--bg-elevated / --bg-hover) are not used
    expect(container.innerHTML).not.toContain('--bg-elevated');
    expect(container.innerHTML).not.toContain('--bg-hover');

    const input = container.querySelector('[data-testid="bottom-ai-input"]') as HTMLInputElement;
    act(() => {
      setReactInputValue(input, 'Draft opening lines');
    });
    const submitBtn = container.querySelector('[data-testid="bottom-ai-submit-btn"]') as HTMLButtonElement;
    await act(async () => {
      submitBtn.click();
    });

    const applyBtn = container.querySelector(
      '[data-testid="bottom-ai-mount-proposal-btn"]',
    ) as HTMLButtonElement;
    expect(applyBtn).not.toBeNull();

    act(() => {
      applyBtn.click();
    });

    const mounted = useProposalStore.getState();
    expect(mounted.activeSnapshot?.documentPath).toBe('Chapter2.docx');
    expect(mounted.activeSnapshot?.originalText).not.toBe('Old text from Chapter 1');
  });

  it('refreshes StoryCanonPanel reactively when a canon rule is saved externally via workspaceIndexSync', async () => {
    const listSpy = vi
      .spyOn(workspaceIndexSync, 'listMemories')
      .mockResolvedValueOnce({ memories: [] })
      .mockResolvedValueOnce({
        memories: [
          {
            id: 'mem-new',
            category: 'plot_decision',
            subject: 'Bell Tower',
            content: 'Tolls thirteen times at midnight.',
            authority: 'user_confirmed',
            status: 'confirmed',
            source_type: 'manual',
          },
        ],
      });

    act(() => {
      root.render(<ContextDropdown />);
    });

    const canonTabBtn = container.querySelector('[data-testid="context-dropdown-tab-canon"]') as HTMLButtonElement;
    await act(async () => {
      canonTabBtn.click();
    });

    expect(container.textContent).toContain('No Story Canon rules yet');

    // Simulate external canon update (e.g. from Chat Remember button)
    await act(async () => {
      workspaceIndexSync.notifyChange();
    });

    expect(listSpy).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain('Bell Tower');
  });

  it('minimizes to floating pill and restores with focus on pill click or Ctrl+K', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        createMockStream([
          'data: {"type": "token", "content": "Drafted prose snippet"}\n\n',
          'data: {"type": "done", "conversation_id": "conv-1"}\n\n',
        ]),
        { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
      ),
    );

    act(() => {
      root.render(<BottomAIBar />);
    });

    const input = container.querySelector('[data-testid="bottom-ai-input"]') as HTMLInputElement;
    act(() => {
      setReactInputValue(input, 'Draft a quick line');
    });
    const submitBtn = container.querySelector(
      '[data-testid="bottom-ai-submit-btn"]',
    ) as HTMLButtonElement;
    await act(async () => {
      submitBtn.click();
    });

    expect(container.querySelector('[data-testid="bottom-ai-response-text"]')?.textContent).toBe(
      'Drafted prose snippet',
    );

    const minBtn = container.querySelector('[data-testid="bottom-ai-minimize-btn"]') as HTMLButtonElement;
    act(() => {
      minBtn.click();
    });

    expect(container.querySelector('[data-testid="bottom-ai-input"]')).toBeNull();
    const wrapper = container.querySelector('[data-testid="bottom-ai-bar"]') as HTMLDivElement;
    expect(wrapper.className).toContain('items-center');
    expect(wrapper.className).toContain('left-0');
    expect(wrapper.className).toContain('right-0');
    expect(wrapper.className).not.toContain('right-5');

    const pill = container.querySelector('[data-testid="bottom-ai-minimized-pill"]') as HTMLButtonElement;
    expect(pill).not.toBeNull();
    expect(pill.textContent).not.toContain('Ask AI');
    expect(pill.textContent).toContain('Ctrl+K');
    expect(pill.querySelector('svg')).not.toBeNull();
    expect(pill.className).toContain('animate-gemini-pill-enter');
    const collapseGhost = container.querySelector(
      '[data-testid="bottom-ai-collapse-ghost"]',
    ) as HTMLDivElement;
    expect(collapseGhost).not.toBeNull();
    expect(collapseGhost.className).toContain('animate-gemini-bar-collapse');

    // Restore via pill click -> triggers expand animation, focuses input, and preserves response drawer
    act(() => {
      pill.click();
    });
    const restoredInput = container.querySelector('[data-testid="bottom-ai-input"]') as HTMLInputElement;
    expect(restoredInput).not.toBeNull();
    expect(document.activeElement).toBe(restoredInput);
    const expandedCard = container.querySelector(
      '[data-testid="bottom-ai-container"]',
    ) as HTMLDivElement;
    expect(expandedCard.className).toContain('animate-gemini-bar-expand');
    expect(container.querySelector('[data-testid="bottom-ai-response-text"]')?.textContent).toBe(
      'Drafted prose snippet',
    );

    // Minimize again and restore via Ctrl+K
    act(() => {
      (container.querySelector('[data-testid="bottom-ai-minimize-btn"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="bottom-ai-minimized-pill"]')).not.toBeNull();

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }));
    });
    const restoredViaKey = container.querySelector('[data-testid="bottom-ai-input"]') as HTMLInputElement;
    expect(restoredViaKey).not.toBeNull();
    expect(document.activeElement).toBe(restoredViaKey);
    expect(
      (container.querySelector('[data-testid="bottom-ai-container"]') as HTMLDivElement).className,
    ).toContain('animate-gemini-bar-expand');
  });

  it('maximizes container width, shows inline result inside bar, and restores default on toggle or Escape', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        createMockStream([
          'data: {"type": "token", "content": "Expanded response output"}\n\n',
          'data: {"type": "done", "conversation_id": "conv-2"}\n\n',
        ]),
        { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
      ),
    );

    act(() => {
      root.render(<BottomAIBar />);
    });

    const input = container.querySelector('[data-testid="bottom-ai-input"]') as HTMLInputElement;
    act(() => {
      setReactInputValue(input, 'Analyze chapter pacing');
    });
    const submitBtn = container.querySelector(
      '[data-testid="bottom-ai-submit-btn"]',
    ) as HTMLButtonElement;
    await act(async () => {
      submitBtn.click();
    });

    const card = container.querySelector('[data-testid="bottom-ai-container"]') as HTMLDivElement;
    expect(container.querySelector('[data-testid="bottom-ai-drawer"]')).toBeNull();
    expect(container.querySelector('[data-testid="bottom-ai-inline-result"]')).not.toBeNull();
    expect(card.className).toContain('max-w-3xl');

    const maxBtn = container.querySelector('[data-testid="bottom-ai-maximize-btn"]') as HTMLButtonElement;
    act(() => {
      maxBtn.click();
    });
    expect(card.className).toContain('max-w-5xl');

    // Toggle back to default
    act(() => {
      maxBtn.click();
    });
    expect(card.className).toContain('max-w-3xl');

    // Maximize again, then dismiss inline result with first Escape and restore size with second Escape
    act(() => {
      maxBtn.click();
    });
    expect(card.className).toContain('max-w-5xl');

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(container.querySelector('[data-testid="bottom-ai-inline-result"]')).toBeNull();
    expect(card.className).toContain('max-w-5xl');

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(card.className).toContain('max-w-3xl');
  });

  it('copies response text to clipboard when Copy button is clicked', async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: writeTextMock },
      configurable: true,
    });

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        createMockStream([
          'data: {"type": "token", "content": "Copyable paragraph text."}\n\n',
          'data: {"type": "done", "conversation_id": "conv-3"}\n\n',
        ]),
        { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
      ),
    );

    act(() => {
      root.render(<BottomAIBar />);
    });

    const input = container.querySelector('[data-testid="bottom-ai-input"]') as HTMLInputElement;
    act(() => {
      setReactInputValue(input, 'Write a line');
    });
    const submitBtn = container.querySelector(
      '[data-testid="bottom-ai-submit-btn"]',
    ) as HTMLButtonElement;
    await act(async () => {
      submitBtn.click();
    });

    const copyBtn = container.querySelector('[data-testid="bottom-ai-copy-btn"]') as HTMLButtonElement;
    expect(copyBtn).not.toBeNull();

    await act(async () => {
      copyBtn.click();
    });

    expect(writeTextMock).toHaveBeenCalledWith('Copyable paragraph text.');
    expect(copyBtn.textContent).toContain('Copied');
  });

  it('halts streaming immediately when Stop button is clicked and ignores late stream tokens', async () => {
    const encoder = new TextEncoder();
    let streamController: ReadableStreamDefaultController<Uint8Array> | null = null;
    let capturedSignal: AbortSignal | undefined;

    globalThis.fetch = vi.fn().mockImplementation((_url, init?: RequestInit) => {
      capturedSignal = init?.signal || undefined;
      const stream = new ReadableStream<Uint8Array>({
        start(ctrl) {
          streamController = ctrl;
          ctrl.enqueue(
            encoder.encode(
              'data: {"type": "start"}\n\ndata: {"type": "token", "content": "Partial output before stop."}\n\n',
            ),
          );
        },
      });
      return Promise.resolve(
        new Response(stream, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        }),
      );
    });

    act(() => {
      root.render(<BottomAIBar />);
    });

    const input = container.querySelector('[data-testid="bottom-ai-input"]') as HTMLInputElement;
    act(() => {
      setReactInputValue(input, 'Generate a long chapter');
    });

    const submitBtn = container.querySelector(
      '[data-testid="bottom-ai-submit-btn"]',
    ) as HTMLButtonElement;
    await act(async () => {
      submitBtn.click();
      await Promise.resolve();
    });

    const runningState = container.querySelector('[data-testid="bottom-ai-running-state"]');
    expect(runningState).not.toBeNull();
    // Prompt input is locked out while tasks are running inside the interaction bar
    expect(container.querySelector('[data-testid="bottom-ai-input"]')).toBeNull();
    expect(container.querySelector('[data-testid="bottom-ai-submit-btn"]')).toBeNull();

    const stopBtn = container.querySelector(
      '[data-testid="bottom-ai-stop-btn"]',
    ) as HTMLButtonElement;
    expect(stopBtn).not.toBeNull();
    expect(
      container.querySelector('[data-testid="bottom-ai-response-text"]')?.textContent,
    ).toBe('Partial output before stop.');

    // Click Stop button while stream is still open
    await act(async () => {
      stopBtn.click();
    });

    expect(capturedSignal?.aborted).toBe(true);
    expect(container.querySelector('[data-testid="bottom-ai-stop-btn"]')).toBeNull();
    expect(container.querySelector('[data-testid="bottom-ai-input"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="bottom-ai-submit-btn"]')).not.toBeNull();

    // Even if backend tries to push another token after stop, it is ignored
    await act(async () => {
      try {
        streamController?.enqueue(
          encoder.encode('data: {"type": "token", "content": " IGNORED LATE TOKEN"}\n\n'),
        );
        streamController?.close();
      } catch {
        // Stream already cancelled
      }
    });

    expect(
      container.querySelector('[data-testid="bottom-ai-response-text"]')?.textContent,
    ).toBe('Partial output before stop.');
  });

  it('extracts clean prose from .docx activeTab, includes other open tabs in explicit_context, and stays decoupled from useChatStore', async () => {
    let capturedBody: any = null;
    globalThis.fetch = vi.fn().mockImplementation((_url, init?: RequestInit) => {
      if (init?.body) {
        capturedBody = JSON.parse(String(init.body));
      }
      return Promise.resolve(
        new Response(
          createMockStream([
            'data: {"type": "start"}\n\n',
            'data: {"type": "token", "content": "Cross-document analysis complete."}\n\n',
            'data: {"type": "done", "conversation_id": "conv-shared-77"}\n\n',
          ]),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
        ),
      );
    });

    useChatStore.setState({
      conversations: [],
      activeConversationId: null,
      messages: [],
    });

    useWorkspaceStore.setState({
      activeTabPath: 'Ch 1.docx',
      openTabs: [
        {
          path: 'Ch 1.docx',
          name: 'Ch 1.docx',
          isDirty: false,
          cleanSnapshot: '{"type":"document","children":[{"type":"paragraph","children":[{"type":"text","text":"Raw JSON should not be sent"}]}]}',
          canonicalContent: {
            type: 'document',
            children: [
              {
                type: 'paragraph',
                children: [{ type: 'text', text: 'Clean prose from Ch 1 docx.' }],
              },
            ],
          },
        },
        {
          path: 'New Ch.md',
          name: 'New Ch.md',
          isDirty: false,
          cleanSnapshot: 'The dark forest scene from New Ch.',
        },
      ],
    });

    act(() => {
      root.render(<BottomAIBar />);
    });

    const input = container.querySelector('[data-testid="bottom-ai-input"]') as HTMLInputElement;
    act(() => {
      setReactInputValue(input, 'Compare Ch 1.docx with New Ch.md');
    });

    const submitBtn = container.querySelector(
      '[data-testid="bottom-ai-submit-btn"]',
    ) as HTMLButtonElement;
    await act(async () => {
      submitBtn.click();
    });

    expect(capturedBody).not.toBeNull();
    expect(capturedBody.editor_scope.active_document_excerpt).toBe(
      'Clean prose from Ch 1 docx.',
    );
    expect(capturedBody.explicit_context).toContain('=== OPEN WORKSPACE TAB: New Ch.md ===');
    expect(capturedBody.explicit_context).toContain('The dark forest scene from New Ch.');

    // Verify Interaction Bar stays independent and does NOT mutate useChatStore
    expect(capturedBody.persist_to_chat).toBe(false);
    expect(capturedBody.conversation_id).toBeUndefined();
    const chatState = useChatStore.getState();
    expect(chatState.activeConversationId).toBeNull();
    expect(chatState.messages).toHaveLength(0);
  });

  it('renders attach button & context pill, isolates AI Chat by default, and sends chat_reference_messages when + Chat is toggled on', async () => {
    const capturedBodies: any[] = [];
    globalThis.fetch = vi.fn().mockImplementation((_url, init?: RequestInit) => {
      if (init?.body) {
        capturedBodies.push(JSON.parse(String(init.body)));
      }
      return Promise.resolve(
        new Response(
          createMockStream([
            'data: {"type": "start"}\n\n',
            'data: {"type": "token", "content": "Done."}\n\n',
            'data: {"type": "done"}\n\n',
          ]),
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
        ),
      );
    });

    useContextStore.getState().clearContext();
    useContextStore.getState().attachFile('external://Notes.docx', 'Notes.docx', 'Clockwork spire lore.');
    useChatStore.setState({
      conversations: [],
      activeConversationId: null,
      messages: [
        { id: 'm1', role: 'user', content: 'Remember secret code Emerald-4.', timestamp: 1000 },
        { id: 'm2', role: 'assistant', content: 'Noted Emerald-4.', timestamp: 1001 },
      ],
    });

    act(() => {
      root.render(<BottomAIBar />);
    });

    expect(container.querySelector('[data-testid="bottom-ai-attach-btn"]')).not.toBeNull();
    const ctxPill = container.querySelector('[data-testid="bottom-ai-context-pill"]') as HTMLButtonElement;
    expect(ctxPill).not.toBeNull();
    expect(ctxPill.textContent).toContain('1 file');

    act(() => {
      ctxPill.click();
    });
    expect(document.querySelector('[data-testid="compiled-context-preview"]')?.textContent).toContain(
      'Clockwork spire lore.',
    );

    const input = container.querySelector('[data-testid="bottom-ai-input"]') as HTMLInputElement;
    act(() => {
      setReactInputValue(input, 'Use the spire lore');
    });
    const submitBtn = container.querySelector(
      '[data-testid="bottom-ai-submit-btn"]',
    ) as HTMLButtonElement;
    await act(async () => {
      submitBtn.click();
    });

    // Default run isolates Interaction Bar from ephemeral AI Chat
    expect(capturedBodies[0].explicit_context).toContain('Clockwork spire lore.');
    expect(capturedBodies[0].persist_to_chat).toBe(false);
    expect(capturedBodies[0].include_recent_chat).toBe(false);
    expect(capturedBodies[0].chat_reference_messages).toBeUndefined();

    // Opt-in via + Chat toggle sends chat reference messages
    const chatToggle = container.querySelector(
      '[data-testid="bottom-ai-chat-context-toggle"]',
    ) as HTMLButtonElement;
    expect(chatToggle).not.toBeNull();
    act(() => {
      chatToggle.click();
    });
    expect(chatToggle.textContent).toContain('+ Chat On');

    const inputAfter = container.querySelector('[data-testid="bottom-ai-input"]') as HTMLInputElement;
    act(() => {
      setReactInputValue(inputAfter, 'Use the secret code from chat');
    });
    const submitBtnAfter = container.querySelector(
      '[data-testid="bottom-ai-submit-btn"]',
    ) as HTMLButtonElement;
    await act(async () => {
      submitBtnAfter.click();
    });

    expect(capturedBodies[1].include_recent_chat).toBe(true);
    expect(capturedBodies[1].chat_reference_messages).toEqual([
      { role: 'user', content: 'Remember secret code Emerald-4.' },
      { role: 'assistant', content: 'Noted Emerald-4.' },
    ]);
    useContextStore.getState().clearContext();
  });
});
