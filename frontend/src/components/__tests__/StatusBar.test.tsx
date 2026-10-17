import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { StatusBar } from '../StatusBar';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { useProviderStore } from '../../store/useProviderStore';
import { useUIStore } from '../../stores/useUIStore';

// @ts-expect-error React act environment configuration
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

describe('Phase 5: Status Bar & Writing Productivity', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.restoreAllMocks();
    useUIStore.getState().resetUILayout();
    useWorkspaceStore.setState({
      openTabs: [
        {
          path: 'Chapter 1.md',
          name: 'Chapter 1.md',
          handle: {} as any,
          parentHandle: {} as any,
          isDirty: false,
          isSaving: false,
          saveError: null,
          canonicalContent: {
            type: 'document',
            children: [
              {
                type: 'paragraph',
                children: [
                  {
                    type: 'text',
                    text: 'The rain fell relentlessly on the silent cobblestone streets of the old city.',
                  },
                ],
              },
            ],
          },
        },
      ],
      activeTabPath: 'Chapter 1.md',
      loading: false,
      error: null,
    });

    useProviderStore.setState({
      providers: [
        {
          id: 'ollama-1',
          name: 'Ollama Local',
          provider_type: 'ollama',
          default_model: 'qwen2.5:1.5b',
          is_active: true,
        },
      ],
      loading: false,
      error: null,
    });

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

  it('renders fixed 26px status bar with document name, encoding, and active AI model', () => {
    act(() => {
      root.render(<StatusBar />);
    });

    const statusBar = container.querySelector('[data-testid="status-bar"]');
    expect(statusBar).not.toBeNull();
    expect(statusBar?.className).toContain('h-[26px]');

    const docName = container.querySelector('[data-testid="status-document-name"]');
    expect(docName?.textContent).toContain('Chapter 1.md');

    expect(container.textContent).toContain('UTF-8');

    const modelBadge = container.querySelector('[data-testid="status-model-badge"]');
    expect(modelBadge?.textContent).toContain('qwen2.5:1.5b');
  });

  it('displays accurate live statistics and calculates estimated reading time (~200 words/min)', () => {
    act(() => {
      // 12 words in baseline text
      root.render(<StatusBar />);
    });

    const wordCount = container.querySelector('[data-testid="status-word-count"]');
    expect(wordCount?.textContent).toContain('13 words');

    const readingTime = container.querySelector('[data-testid="status-reading-time"]');
    expect(readingTime?.textContent).toBe('~1 min read');

    // Simulate typing 450 words in liveStats
    act(() => {
      useUIStore.getState().setLiveStats({ wordCount: 450, charCount: 2700 });
    });

    expect(wordCount?.textContent).toContain('450 words');
    expect(readingTime?.textContent).toBe('~2 min read');
  });

  it('tracks real-time cursor coordinates (Ln X, Col Y)', () => {
    act(() => {
      root.render(<StatusBar />);
    });

    const cursorEl = container.querySelector('[data-testid="status-cursor-position"]');
    expect(cursorEl).not.toBeNull();
    expect(cursorEl?.textContent).toBe('Ln 1, Col 1');

    // Simulate moving cursor to line 14, column 22
    act(() => {
      useUIStore.getState().setCursorPosition({ line: 14, column: 22 });
    });

    expect(cursorEl?.textContent).toBe('Ln 14, Col 22');
  });

  it('displays correct disk save state transitions: Saved -> Unsaved -> Saving... -> Save Failed', () => {
    act(() => {
      root.render(<StatusBar />);
    });

    const saveState = container.querySelector('[data-testid="status-save-state"]');
    // 1. Initially saved and clean
    expect(saveState?.textContent).toContain('Saved');

    // 2. Modified -> Unsaved
    act(() => {
      useWorkspaceStore.getState().markDirty('Chapter 1.md', true);
    });
    expect(saveState?.textContent).toContain('Unsaved');

    // 3. Saving in progress
    act(() => {
      useWorkspaceStore.getState().setTabSaving('Chapter 1.md', true);
    });
    expect(saveState?.textContent).toContain('Saving...');

    // 4. Save failed with error
    act(() => {
      useWorkspaceStore.getState().setTabSaving('Chapter 1.md', false, 'Permission denied');
    });
    expect(saveState?.textContent).toContain('Save Failed');

    // 5. Successful save -> Saved
    act(() => {
      useWorkspaceStore.getState().updateCleanSnapshot('Chapter 1.md', 'Clean text');
    });
    expect(saveState?.textContent).toContain('Saved');
  });

  it('allows adjusting zoom level via zoom control dropdown (90%, 100%, 110%, 125%)', () => {
    act(() => {
      root.render(<StatusBar />);
    });

    const zoomBtn = container.querySelector('[data-testid="status-zoom-dropdown"]') as HTMLButtonElement;
    expect(zoomBtn).not.toBeNull();
    expect(zoomBtn.textContent).toContain('100%');

    // Open zoom menu
    act(() => {
      zoomBtn.click();
    });

    const zoomMenu = container.querySelector('[data-testid="zoom-menu-dropdown"]');
    expect(zoomMenu).not.toBeNull();

    // Select 125%
    const option125 = Array.from(zoomMenu!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('125%'),
    ) as HTMLButtonElement;
    expect(option125).not.toBeNull();

    act(() => {
      option125.click();
    });

    expect(useUIStore.getState().zoomLevel).toBe(125);
    expect(zoomBtn.textContent).toContain('125%');
    expect(container.querySelector('[data-testid="zoom-menu-dropdown"]')).toBeNull();
  });

  it('toggles Distraction-Free Focus Mode and restores layout on exit', () => {
    act(() => {
      root.render(<StatusBar />);
    });

    // Initial layout: Left sidebar open, Right closed, Focus off
    expect(useUIStore.getState().isLeftSidebarOpen).toBe(true);
    expect(useUIStore.getState().isFocusMode).toBe(false);

    const focusBtn = container.querySelector('[data-testid="toggle-focus-mode-btn"]') as HTMLButtonElement;
    expect(focusBtn).not.toBeNull();
    expect(focusBtn.textContent).toContain('Focus');

    // Enter Focus Mode -> collapses sidebars
    act(() => {
      focusBtn.click();
    });

    expect(useUIStore.getState().isFocusMode).toBe(true);
    expect(useUIStore.getState().isLeftSidebarOpen).toBe(false);
    expect(useUIStore.getState().isRightPanelOpen).toBe(false);
    expect(focusBtn.textContent).toContain('Focus On');

    // Exit Focus Mode -> restores sidebars
    act(() => {
      focusBtn.click();
    });

    expect(useUIStore.getState().isFocusMode).toBe(false);
    expect(useUIStore.getState().isLeftSidebarOpen).toBe(true);
    expect(useUIStore.getState().isRightPanelOpen).toBe(false);
  });
});
