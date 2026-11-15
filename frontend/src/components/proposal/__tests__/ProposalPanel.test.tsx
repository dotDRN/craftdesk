import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { WordDiffView } from '../WordDiffView';
import { ProposalPanel } from '../ProposalPanel';
import { useProposalStore } from '../../../stores/useProposalStore';
import { useContextStore } from '../../../stores/useContextStore';
import { aiClient } from '../../../api/aiClient';
import type { SelectionSnapshot } from '../../../types/selection';

// @ts-expect-error React act environment configuration
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

describe('WordDiffView Component', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it('renders additions, deletions, and unchanged spans with appropriate diff markers', () => {
    act(() => {
      root.render(
        <WordDiffView
          original="The red car."
          proposed="The blue sports car."
        />,
      );
    });

    const addedSpans = container.querySelectorAll('[data-diff-type="added"]');
    const removedSpans = container.querySelectorAll('[data-diff-type="removed"]');
    const unchangedSpans = container.querySelectorAll('[data-diff-type="unchanged"]');

    expect(addedSpans.length).toBeGreaterThan(0);
    expect(removedSpans.length).toBeGreaterThan(0);
    expect(unchangedSpans.length).toBeGreaterThan(0);

    const removedWords = Array.from(removedSpans).map((s) => s.textContent);
    expect(removedWords).toEqual(['red']);

    const addedWords = Array.from(addedSpans).map((s) => s.textContent);
    expect(addedWords).toEqual(['blue', 'sports ']);

    expect(container.textContent).toContain('The');
    expect(container.textContent).toContain('car.');
  });
});

describe('ProposalPanel Component', () => {
  let container: HTMLDivElement;
  let root: Root;

  const mockSnapshot: SelectionSnapshot = {
    id: 'snap-1',
    originalText: 'Original rough sentence.',
    nodeKeys: ['node-1'],
    startOffset: 0,
    endOffset: 24,
    contextBefore: 'Context before. ',
    contextAfter: ' Context after.',
    bufferVersion: 1,
    timestamp: 1000,
  };

  beforeEach(() => {
    vi.restoreAllMocks();
    useProposalStore.getState().reset();
    useContextStore.getState().clearContext();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it('renders nothing when isPanelOpen is false', () => {
    act(() => {
      root.render(<ProposalPanel />);
    });

    expect(container.innerHTML).toBe('');
  });

  it('renders dialog and triggers streaming when snapshot is active', () => {
    const streamSpy = vi
      .spyOn(aiClient, 'streamRewrite')
      .mockImplementation(() => new Promise(() => {}));

    act(() => {
      useProposalStore.getState().setSnapshot(mockSnapshot);
    });

    act(() => {
      root.render(<ProposalPanel />);
    });

    const dialog = container.querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();
    expect(dialog?.textContent).toContain('AI Proposal Review');
    expect(streamSpy).toHaveBeenCalled();
  });

  it('renders active operation badge and passes operation parameter to streamRewrite', () => {
    const streamSpy = vi
      .spyOn(aiClient, 'streamRewrite')
      .mockImplementation(() => new Promise(() => {}));

    act(() => {
      useProposalStore.getState().setSnapshot(mockSnapshot, 'grammar');
    });

    act(() => {
      root.render(<ProposalPanel />);
    });

    const badge = container.querySelector('[data-testid="operation-badge"]');
    expect(badge).not.toBeNull();
    expect(badge?.textContent).toBe('Fix Grammar');

    expect(streamSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: 'grammar',
        selection: mockSnapshot.originalText,
      }),
      expect.anything(),
      expect.anything(),
    );
  });

  it('includes attached reference files from useContextStore in streamRewrite payload', () => {
    const streamSpy = vi
      .spyOn(aiClient, 'streamRewrite')
      .mockImplementation(() => new Promise(() => {}));

    useContextStore.getState().attachFile('Characters.md', 'Characters.md', 'Evelyn: archivist.');

    act(() => {
      useProposalStore.getState().setSnapshot(mockSnapshot);
    });

    act(() => {
      root.render(<ProposalPanel />);
    });

    expect(streamSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        context: expect.stringContaining('=== FILE: Characters.md ==='),
      }),
      expect.anything(),
      expect.anything(),
    );
  });

  it('allows switching operations to re-generate proposal on the same snapshot', () => {
    const streamSpy = vi
      .spyOn(aiClient, 'streamRewrite')
      .mockImplementation(() => new Promise(() => {}));

    act(() => {
      useProposalStore.getState().setSnapshot(mockSnapshot, 'rewrite');
    });

    act(() => {
      root.render(<ProposalPanel />);
    });

    expect(streamSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ operation: 'rewrite' }),
      expect.anything(),
      expect.anything(),
    );

    const select = container.querySelector('select[aria-label="Select editing operation"]') as HTMLSelectElement;
    expect(select).not.toBeNull();

    act(() => {
      select.value = 'expand';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });

    expect(useProposalStore.getState().activeOperationId).toBe('expand');
    const badge = container.querySelector('[data-testid="operation-badge"]');
    expect(badge?.textContent).toBe('Expand');

    expect(streamSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ operation: 'expand' }),
      expect.anything(),
      expect.anything(),
    );
  });

  it('shows Stop Generating button during streaming and stops on click', () => {
    vi.spyOn(aiClient, 'streamRewrite').mockImplementation(() => new Promise(() => {}));

    act(() => {
      useProposalStore.getState().setSnapshot(mockSnapshot);
      useProposalStore.getState().setGenerating(true);
      useProposalStore.getState().appendToken('Drafting text...');
    });

    act(() => {
      root.render(<ProposalPanel />);
    });

    const stopButton = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Stop Generating'),
    );
    expect(stopButton).toBeDefined();

    act(() => {
      stopButton?.click();
    });

    expect(useProposalStore.getState().isGenerating).toBe(false);
  });

  it('renders diff tabs and accept/reject controls when generation completes', () => {
    act(() => {
      useProposalStore.getState().setSnapshot(mockSnapshot);
      useProposalStore.getState().setProposedText('Polished smooth sentence.');
      useProposalStore.getState().setGenerating(false);
    });

    const onAccept = vi.fn();
    const onReject = vi.fn();

    act(() => {
      root.render(
        <ProposalPanel
          onAcceptProposal={onAccept}
          onRejectProposal={onReject}
        />,
      );
    });

    expect(container.textContent).toContain('Diff View');
    expect(container.textContent).toContain('Clean Proposal');

    const acceptBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Accept'),
    );
    expect(acceptBtn).toBeDefined();
    expect(acceptBtn?.hasAttribute('disabled')).toBe(false);

    act(() => {
      acceptBtn?.click();
    });

    expect(onAccept).toHaveBeenCalledWith('Polished smooth sentence.', mockSnapshot);
  });

  it('dismisses panel on Escape key', () => {
    vi.spyOn(aiClient, 'streamRewrite').mockImplementation(() => new Promise(() => {}));
    const onReject = vi.fn();

    act(() => {
      useProposalStore.getState().setSnapshot(mockSnapshot);
    });

    act(() => {
      root.render(<ProposalPanel onRejectProposal={onReject} />);
    });

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });

    expect(useProposalStore.getState().isPanelOpen).toBe(false);
    expect(onReject).toHaveBeenCalled();
  });

  it('displays partial proposedText alongside error alert when stream fails mid-way', () => {
    act(() => {
      useProposalStore.getState().setSnapshot(mockSnapshot);
      useProposalStore.getState().setProposedText('Partial rewritten paragraph...');
      useProposalStore.getState().setError('Ollama stream timed out');
      useProposalStore.getState().setGenerating(false);
    });

    act(() => {
      root.render(<ProposalPanel />);
    });

    expect(container.textContent).toContain('Generation Failed');
    expect(container.textContent).toContain('Ollama stream timed out');
    expect(container.textContent).toContain('Partial rewritten paragraph...');
  });

  it('supports multi-hunk paragraph review with individual hunk checkboxes on Accept', () => {
    const multiParaSnapshot: SelectionSnapshot = {
      ...mockSnapshot,
      originalText: 'Para 1 old.\n\nPara 2 old.\n\nPara 3 old.',
    };
    const onAccept = vi.fn();

    act(() => {
      useProposalStore.getState().setSnapshot(multiParaSnapshot);
      useProposalStore
        .getState()
        .setProposedText('Para 1 new.\n\nPara 2 new.\n\nPara 3 new.');
      useProposalStore.getState().setGenerating(false);
    });

    act(() => {
      root.render(<ProposalPanel onAcceptProposal={onAccept} />);
    });

    const hunkList = container.querySelector('[data-testid="multi-hunk-diff-list"]');
    expect(hunkList).not.toBeNull();

    // Uncheck Paragraph 2 (index 1)
    const checkbox1 = container.querySelector(
      '[data-testid="hunk-checkbox-1"]',
    ) as HTMLInputElement;
    expect(checkbox1).not.toBeNull();
    expect(checkbox1.checked).toBe(true);

    act(() => {
      checkbox1.click();
    });

    const acceptBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Accept'),
    );
    act(() => {
      acceptBtn?.click();
    });

    // Paragraph 1 and 3 should be new; Paragraph 2 should remain old
    expect(onAccept).toHaveBeenCalledWith(
      'Para 1 new.\n\nPara 2 old.\n\nPara 3 new.',
      multiParaSnapshot,
    );
  });
});
