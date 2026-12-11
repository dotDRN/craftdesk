import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { Header } from '../Header';
import { DocumentTabBar } from '../DocumentTabBar';
import { Sidebar } from '../Sidebar';
import { useUIStore } from '../../stores/useUIStore';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { useContextStore } from '../../stores/useContextStore';

// @ts-expect-error React act environment configuration
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

describe('Phase 1: Application Shell & Layout Architecture', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    window.localStorage.clear();
    useUIStore.getState().resetUILayout();
    useContextStore.getState().clearContext();
    useWorkspaceStore.setState({
      rootFolder: {
        path: '',
        name: 'My Novel',
        handle: {} as any,
        parentHandle: null,
        children: [],
      },
      rootHandle: {} as any,
      openTabs: [
        {
          path: 'Chapter 1.md',
          name: 'Chapter 1.md',
          handle: {} as any,
          parentHandle: {} as any,
          isDirty: true,
        },
      ],
      activeTabPath: 'Chapter 1.md',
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

  it('renders 48px (h-12) Global Header and switches destinations between Workspace, AI Chat, and Settings', () => {
    act(() => {
      root.render(<Header />);
    });

    const header = container.querySelector('[data-testid="global-header"]');
    expect(header).not.toBeNull();
    expect(header?.className).toContain('h-12');

    // Breadcrumb shows active workspace & document
    const breadcrumb = container.querySelector('[data-testid="header-breadcrumb"]');
    expect(breadcrumb?.textContent).toContain('My Novel');
    expect(breadcrumb?.textContent).toContain('Chapter 1.md');

    // Switch to AI Chat
    const chatBtn = container.querySelector('[data-testid="nav-chat-btn"]') as HTMLButtonElement;
    act(() => {
      chatBtn.click();
    });
    expect(useUIStore.getState().activeDestination).toBe('chat');

    // Switch to Settings
    const settingsBtn = container.querySelector(
      '[data-testid="nav-settings-btn"]',
    ) as HTMLButtonElement;
    act(() => {
      settingsBtn.click();
    });
    expect(useUIStore.getState().activeDestination).toBe('settings');

    // Switch back to Workspace
    const workspaceBtn = container.querySelector(
      '[data-testid="nav-workspace-btn"]',
    ) as HTMLButtonElement;
    act(() => {
      workspaceBtn.click();
    });
    expect(useUIStore.getState().activeDestination).toBe('workspace');
  });

  it('opens global Context & Canon dropdown from the top bar across destinations and keeps it open during Inspect Context', () => {
    act(() => {
      useContextStore.getState().attachFile('Lore.md', 'Lore.md', 'Ancient citadel lore.');
      root.render(<Header />);
    });

    const header = container.querySelector('[data-testid="global-header"]');
    const contextBtn = container.querySelector('[data-testid="header-context-btn"]') as HTMLButtonElement;
    expect(header).not.toBeNull();
    expect(contextBtn).not.toBeNull();
    expect(contextBtn.textContent).toContain('Context');
    expect(contextBtn.textContent).toContain('1');

    // Context button sits on the right side near theme & settings buttons
    const rightGroup = contextBtn.parentElement?.parentElement;
    expect(rightGroup?.querySelector('[data-testid="header-theme-selector"]')).not.toBeNull();
    expect(rightGroup?.querySelector('[data-testid="nav-settings-btn"]')).not.toBeNull();

    // Open from Workspace destination
    act(() => {
      contextBtn.click();
    });
    expect(useUIStore.getState().isContextPopoverOpen).toBe(true);
    const dropdown = container.querySelector('[data-testid="context-dropdown-panel"]');
    expect(dropdown).not.toBeNull();
    expect(dropdown?.querySelector('[data-testid="context-dropdown-tab-context"]')?.textContent).toContain('Context');
    expect(dropdown?.querySelector('[data-testid="context-dropdown-tab-canon"]')?.textContent).toContain('Canon');
    expect(dropdown?.textContent).toContain('Lore.md');

    // Open Inspect Context dialog and ensure Escape closes dialog first without closing dropdown
    const inspectBtn = Array.from(dropdown?.querySelectorAll('button') ?? []).find((b) =>
      b.textContent?.includes('Inspect Context'),
    );
    expect(inspectBtn).toBeDefined();
    act(() => {
      inspectBtn?.click();
    });
    const dialog = document.querySelector('[role="dialog"][aria-modal="true"]');
    expect(dialog).not.toBeNull();
    expect(useUIStore.getState().isContextPopoverOpen).toBe(true);

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(document.querySelector('[role="dialog"][aria-modal="true"]')).toBeNull();
    expect(useUIStore.getState().isContextPopoverOpen).toBe(true);

    // Switch to Canon tab
    const canonTab = dropdown?.querySelector('[data-testid="context-dropdown-tab-canon"]') as HTMLButtonElement;
    act(() => {
      canonTab.click();
    });
    expect(dropdown?.querySelector('[data-testid="story-canon-panel"]')).not.toBeNull();

    // Close via Escape when modal is closed
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(useUIStore.getState().isContextPopoverOpen).toBe(false);

    // Accessible from AI Chat and Settings destinations too
    act(() => {
      useUIStore.getState().setActiveDestination('chat');
      contextBtn.click();
    });
    expect(useUIStore.getState().isContextPopoverOpen).toBe(true);

    const closeBtn = container.querySelector('[data-testid="close-context-dropdown-btn"]') as HTMLButtonElement;
    act(() => {
      closeBtn.click();
    });
    expect(useUIStore.getState().isContextPopoverOpen).toBe(false);
  });

  it('toggles Left Sidebar from DocumentTabBar without rendering legacy RightPanel context triggers', () => {
    act(() => {
      root.render(
        <div>
          <DocumentTabBar />
          <Sidebar />
        </div>,
      );
    });

    const leftSidebar = container.querySelector('[data-testid="left-sidebar"]');
    const leftToggleBtn = container.querySelector(
      '[data-testid="toggle-left-sidebar-btn"]',
    ) as HTMLButtonElement;

    expect(container.querySelector('[data-testid="toggle-right-panel-btn"]')).toBeNull();
    expect(container.querySelector('[data-testid="toggle-ai-context-btn"]')).toBeNull();
    expect(useUIStore.getState().isLeftSidebarOpen).toBe(true);
    expect(leftSidebar?.className).toContain('w-60');

    act(() => {
      leftToggleBtn.click();
    });
    expect(useUIStore.getState().isLeftSidebarOpen).toBe(false);
    expect(leftSidebar?.className).toContain('w-0');

    const stored = JSON.parse(window.localStorage.getItem('writing-studio-ui-layout') || '{}');
    expect(stored.isLeftSidebarOpen).toBe(false);
  });
});
