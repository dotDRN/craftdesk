import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { Header } from '../Header';
import { DocumentTabBar } from '../DocumentTabBar';
import { Sidebar } from '../Sidebar';
import { RightPanel } from '../RightPanel';
import { useUIStore } from '../../stores/useUIStore';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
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

  it('toggles Left Sidebar and Right Panel across all 4 layout state combinations and persists state', () => {
    act(() => {
      root.render(
        <div>
          <DocumentTabBar />
          <Sidebar />
          <RightPanel />
        </div>,
      );
    });

    const leftSidebar = container.querySelector('[data-testid="left-sidebar"]');
    const rightPanel = container.querySelector('[data-testid="right-panel"]');
    const leftToggleBtn = container.querySelector(
      '[data-testid="toggle-left-sidebar-btn"]',
    ) as HTMLButtonElement;
    const rightToggleBtn = container.querySelector(
      '[data-testid="toggle-right-panel-btn"]',
    ) as HTMLButtonElement;

    // State 2 (Default): Left Open (w-60), Right Closed (w-0)
    expect(useUIStore.getState().isLeftSidebarOpen).toBe(true);
    expect(useUIStore.getState().isRightPanelOpen).toBe(false);
    expect(leftSidebar?.className).toContain('w-60');
    expect(rightPanel?.className).toContain('w-0');

    // State 1: Both Open (Left w-60, Right w-70)
    act(() => {
      rightToggleBtn.click();
    });
    expect(useUIStore.getState().isLeftSidebarOpen).toBe(true);
    expect(useUIStore.getState().isRightPanelOpen).toBe(true);
    expect(leftSidebar?.className).toContain('w-60');
    expect(rightPanel?.className).toContain('w-70');
    expect(rightPanel?.querySelector('[data-testid="open-ai-chat-destination-btn"]')).toBeNull();
    expect(rightPanel?.querySelector('[role="tablist"]')).not.toBeNull();
    expect(
      rightPanel?.querySelector('[data-testid="right-panel-tab-context"]')?.textContent,
    ).toContain('Context');
    expect(
      rightPanel?.querySelector('[data-testid="right-panel-tab-canon"]')?.textContent,
    ).toContain('Canon');

    // State 3: Left Closed (w-0), Right Open (w-70)
    act(() => {
      leftToggleBtn.click();
    });
    expect(useUIStore.getState().isLeftSidebarOpen).toBe(false);
    expect(useUIStore.getState().isRightPanelOpen).toBe(true);
    expect(leftSidebar?.className).toContain('w-0');
    expect(rightPanel?.className).toContain('w-70');

    // State 4: Both Closed (Left w-0, Right w-0)
    act(() => {
      rightToggleBtn.click();
    });
    expect(useUIStore.getState().isLeftSidebarOpen).toBe(false);
    expect(useUIStore.getState().isRightPanelOpen).toBe(false);
    expect(leftSidebar?.className).toContain('w-0');
    expect(rightPanel?.className).toContain('w-0');

    // Verify localStorage persistence
    const stored = JSON.parse(window.localStorage.getItem('writing-studio-ui-layout') || '{}');
    expect(stored).toEqual({ isLeftSidebarOpen: false, isRightPanelOpen: false });
  });
});
