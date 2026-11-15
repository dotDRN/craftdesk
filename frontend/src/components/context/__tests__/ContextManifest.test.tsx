import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { ContextManifest } from '../ContextManifest';
import { useContextStore } from '../../../stores/useContextStore';

// @ts-expect-error React act environment configuration
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

describe('ContextManifest Component', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.restoreAllMocks();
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

  it('renders empty state when no files are attached', () => {
    act(() => {
      root.render(<ContextManifest />);
    });

    expect(container.textContent).toContain('No reference files pinned');
    expect(container.textContent).toContain('0 / 8,192 tok');
  });

  it('renders interactive chips for attached files with token counts', () => {
    act(() => {
      useContextStore.getState().attachFile('Lore.md', 'Lore.md', 'The kingdom fell in the year 402.');
    });

    act(() => {
      root.render(<ContextManifest />);
    });

    const chip = container.querySelector('[data-testid="context-chip-Lore.md"]');
    expect(chip).not.toBeNull();
    expect(chip?.textContent).toContain('Lore.md');
    expect(chip?.textContent).toContain('~9t'); // 33 chars / 4 = 9 tokens
  });

  it('removes file chip when clicking its detach button', () => {
    act(() => {
      useContextStore.getState().attachFile('FileA.md', 'FileA.md', 'Short text');
    });

    act(() => {
      root.render(<ContextManifest />);
    });

    expect(useContextStore.getState().attachedFiles.length).toBe(1);

    const removeBtn = container.querySelector('button[aria-label="Unpin FileA.md"]') as HTMLButtonElement;
    expect(removeBtn).not.toBeNull();

    act(() => {
      removeBtn.click();
    });

    expect(useContextStore.getState().attachedFiles.length).toBe(0);
    expect(container.textContent).toContain('No reference files pinned');
  });

  it('displays budget badge and warning when exceeding token limit', () => {
    act(() => {
      useContextStore.getState().setMaxTokenLimit(10);
      useContextStore.getState().attachFile(
        'Heavy.md',
        'Heavy.md',
        'This is a long text that definitely exceeds ten tokens by a very wide margin.',
      );
    });

    act(() => {
      root.render(<ContextManifest />);
    });

    const budgetBadge = container.querySelector('[data-testid="token-budget-badge"]');
    expect(budgetBadge).not.toBeNull();
    expect(budgetBadge?.textContent).toContain('100%');

    expect(container.textContent).toContain('Context budget exceeded');
  });

  it('opens ContextPreviewDialog when Inspect Context button is clicked', () => {
    act(() => {
      useContextStore.getState().attachFile('Outline.md', 'Outline.md', 'Chapter 1: The Arrival');
    });

    act(() => {
      root.render(<ContextManifest />);
    });

    const inspectBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Inspect Context'),
    );
    expect(inspectBtn).toBeDefined();

    act(() => {
      inspectBtn?.click();
    });

    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();
    expect(dialog?.textContent).toContain('Inspect AI Context Manifest');
    expect(dialog?.textContent).toContain('=== FILE: Outline.md ===');
    expect(dialog?.textContent).toContain('Chapter 1: The Arrival');
  });
});
