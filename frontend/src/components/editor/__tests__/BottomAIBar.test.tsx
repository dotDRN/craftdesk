import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { BottomAIBar } from '../BottomAIBar';
import { RightPanel } from '../../RightPanel';
import { useProposalStore } from '../../../stores/useProposalStore';
import { useUIStore } from '../../../stores/useUIStore';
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
    useUIStore.getState().setRightPanelOpen(true);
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

  it('switches to Story Canon tab in RightPanel and saves a new canon rule', async () => {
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
      root.render(<RightPanel />);
    });

    const canonTabBtn = container.querySelector(
      '[data-testid="right-panel-tab-canon"]',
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
});
