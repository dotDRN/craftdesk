import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import App from '../../App';
import { useUIStore } from '../../stores/useUIStore';
import { useThemeStore } from '../../stores/useThemeStore';
import { useChatStore } from '../../stores/useChatStore';
import { useContextStore } from '../../stores/useContextStore';
import { useProviderStore } from '../../stores/useProviderStore';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';

// @ts-expect-error React act environment configuration
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const makeTab = (name: string, text: string) => ({
  path: name,
  name,
  handle: {} as any,
  parentHandle: {} as any,
  isDirty: false,
  cleanSnapshot: text,
  canonicalContent: {
    type: 'document' as const,
    children: [{ type: 'paragraph' as const, children: [{ type: 'text' as const, text }] }],
  },
});

const press = (key: string, target: EventTarget = document.body) => {
  act(() => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  });
};

describe('Phase 6: Cross-phase integration & regression', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeAll(async () => {
    await Promise.all([
      import('../EditorWorkspace'),
      import('../chat/ChatContainer'),
      import('../chat/ChatSidebar'),
      import('../WorkspaceMenuBar'),
      import('../WorkspaceOverlays'),
      import('../proposal/ProposalPanel'),
      import('../settings/SettingsView'),
    ]);
  });

  beforeEach(async () => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    Element.prototype.scrollIntoView = vi.fn();
    useUIStore.getState().resetUILayout();
    useThemeStore.setState({ theme: 'light' });
    useChatStore.setState({
      conversations: [],
      activeConversationId: null,
      messages: [],
      isStreaming: false,
      activeResponse: '',
    });
    useContextStore.getState().clearContext();
    useProviderStore.setState({ providers: [], loading: false, error: null });
    useWorkspaceStore.setState({
      activeProjectId: 'proj-phase6',
      rootFolder: {
        path: '',
        name: 'Phase6Novel',
        handle: {} as any,
        parentHandle: null,
        children: [],
      },
      rootHandle: {} as any,
      openTabs: [makeTab('Chapter 1.md', 'Alpha beta gamma'), makeTab('Chapter 2.md', 'Delta')],
      activeTabPath: 'Chapter 1.md',
      loading: false,
      error: null,
      pendingConflict: null,
      pendingDraftRecovery: null,
    });

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(<App />);
    });
    await vi.waitFor(
      () => {
        expect(container.querySelector('[data-testid="paper-sheet"]')).not.toBeNull();
        expect(container.querySelector('[data-testid="chat-input"]')).not.toBeNull();
      },
      { timeout: 8000 },
    );
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    useThemeStore.setState({ theme: 'light' });
  });

  const click = (testId: string) => {
    const el = container.querySelector(`[data-testid="${testId}"]`) as HTMLElement;
    expect(el, `missing ${testId}`).not.toBeNull();
    act(() => {
      el.click();
    });
  };

  // Matches the standalone `hidden` utility (not `overflow-hidden`)
  const isHidden = (testId: string) =>
    /(^|\s)hidden(\s|$)/.test(
      container.querySelector(`[data-testid="${testId}"]`)?.className ?? '',
    );

  it('keeps the Lexical editor mounted (same DOM node) across Workspace <-> AI Chat <-> Settings', () => {
    const sheetBefore = container.querySelector('[data-testid="paper-sheet"]');
    expect(sheetBefore).not.toBeNull();

    click('nav-chat-btn');
    expect(isHidden('destination-workspace')).toBe(true);
    expect(isHidden('destination-chat')).toBe(false);

    click('nav-settings-btn');
    click('nav-workspace-btn');

    const sheetAfter = container.querySelector('[data-testid="paper-sheet"]');
    expect(sheetAfter).toBe(sheetBefore);
    expect(isHidden('destination-workspace')).toBe(false);
  });

  it('preserves chat history and an in-flight stream while navigating away and back', () => {
    act(() => {
      useChatStore.getState().addMessage({ role: 'user', content: 'Outline chapter three' });
      useChatStore.getState().appendStreamToken('Streaming partial');
    });
    click('nav-chat-btn');
    expect(container.textContent).toContain('Outline chapter three');
    expect(container.querySelector('[data-testid="streaming-bubble"]')?.textContent).toContain('Streaming partial');

    click('nav-workspace-btn');
    click('nav-chat-btn');
    expect(container.textContent).toContain('Outline chapter three');
    expect(container.querySelector('[data-testid="streaming-bubble"]')?.textContent).toContain('Streaming partial');
    expect(useChatStore.getState().isStreaming).toBe(true);
  });

  it('F11 toggles Focus Mode, hides the header, restores layout on exit, and survives theme changes', () => {
    expect(container.querySelector('[data-testid="global-header"]')).not.toBeNull();

    press('F11');
    expect(useUIStore.getState().isFocusMode).toBe(true);
    expect(container.querySelector('[data-testid="global-header"]')).toBeNull();
    expect(useUIStore.getState().isLeftSidebarOpen).toBe(false);

    act(() => {
      useThemeStore.getState().setTheme('sepia');
    });
    expect(document.documentElement.getAttribute('data-theme')).toBe('sepia');
    expect(useUIStore.getState().isFocusMode).toBe(true);

    press('Escape');
    expect(useUIStore.getState().isFocusMode).toBe(false);
    expect(useUIStore.getState().isLeftSidebarOpen).toBe(true);
    expect(container.querySelector('[data-testid="global-header"]')).not.toBeNull();
    // Theme switching never touches manuscript content
    expect(useWorkspaceStore.getState().openTabs[0].isDirty).toBe(false);
  });

  it('Escape closes an open menu first and only then exits Focus Mode', () => {
    click('toggle-focus-mode-btn');
    expect(useUIStore.getState().isFocusMode).toBe(true);

    click('status-zoom-dropdown');
    expect(container.querySelector('[data-testid="zoom-menu-dropdown"]')).not.toBeNull();

    press('Escape');
    expect(container.querySelector('[data-testid="zoom-menu-dropdown"]')).toBeNull();
    expect(useUIStore.getState().isFocusMode).toBe(true);

    press('Escape');
    expect(useUIStore.getState().isFocusMode).toBe(false);
  });

  it('closes the theme menu with Escape', () => {
    click('header-theme-selector');
    expect(container.querySelector('[data-testid="theme-menu-dropdown"]')).not.toBeNull();
    press('Escape');
    expect(container.querySelector('[data-testid="theme-menu-dropdown"]')).toBeNull();
  });

  it('resets status-bar stats and cursor when switching documents (no stale data)', async () => {
    act(() => {
      useUIStore.getState().setLiveStats({ wordCount: 999, charCount: 5000 });
      useUIStore.getState().setCursorPosition({ line: 7, column: 9 });
    });
    expect(container.querySelector('[data-testid="status-cursor-position"]')?.textContent).toBe('Ln 7, Col 9');

    await act(async () => {
      useWorkspaceStore.getState().setActiveTab('Chapter 2.md');
    });

    expect(useUIStore.getState().liveStats.wordCount).not.toBe(999);
    expect(container.querySelector('[data-testid="status-cursor-position"]')?.textContent).not.toBe('Ln 7, Col 9');
    expect(container.querySelector('[data-testid="status-document-name"]')?.textContent).toBe('Chapter 2.md');
  });

  it('document tabs are keyboard operable (arrows move, Enter activates, Delete closes)', async () => {
    const tabs = () => Array.from(container.querySelectorAll('[role="tab"]')) as HTMLElement[];
    expect(tabs()).toHaveLength(2);
    expect(tabs()[0].getAttribute('tabindex')).toBe('0');
    expect(tabs()[1].getAttribute('tabindex')).toBe('-1');

    await act(async () => {
      tabs()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    expect(useWorkspaceStore.getState().activeTabPath).toBe('Chapter 2.md');

    await act(async () => {
      tabs()[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
    });
    expect(useWorkspaceStore.getState().activeTabPath).toBe('Chapter 1.md');

    await act(async () => {
      tabs()[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
    });
    expect(useWorkspaceStore.getState().openTabs.map((t) => t.path)).toEqual(['Chapter 1.md']);
  });

  it('conflict resolution dialog stays reachable in every sidebar/panel layout combination', async () => {
    await act(async () => {
      useWorkspaceStore.getState().setPendingConflict({
        file: useWorkspaceStore.getState().openTabs[0],
        currentContent: 'local edits',
        diskModified: 2000,
        expectedModified: 1000,
      });
    });

    for (const left of [true, false]) {
      for (const popoverOpen of [true, false]) {
        await act(async () => {
          useUIStore.getState().setLeftSidebarOpen(left);
          useUIStore.getState().setContextPopoverOpen(popoverOpen);
        });
        const dialog = container.querySelector('.fixed.inset-0.z-50');
        expect(dialog, `dialog missing for left=${left} popover=${popoverOpen}`).not.toBeNull();
        // Dialog must outrank the header (z-40) so it is never hidden underneath it
        expect(dialog?.className).toContain('z-50');
      }
    }
  });

  it('theme switching across all four palettes never mutates document state', () => {
    const before = JSON.stringify(useWorkspaceStore.getState().openTabs.map((t) => t.canonicalContent));
    for (const theme of ['dark', 'sepia', 'sage', 'light'] as const) {
      act(() => {
        useThemeStore.getState().setTheme(theme);
      });
      expect(document.documentElement.getAttribute('data-theme')).toBe(theme);
    }
    const after = JSON.stringify(useWorkspaceStore.getState().openTabs.map((t) => t.canonicalContent));
    expect(after).toBe(before);
  });
});
