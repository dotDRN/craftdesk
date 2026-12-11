import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { Header } from '../Header';
import { SettingsView } from '../settings/SettingsView';
import { useThemeStore } from '../../stores/useThemeStore';
import { useUIStore } from '../../stores/useUIStore';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';

// @ts-expect-error React act environment configuration
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

describe('Phase 3: Theme UI Integration - Header & Settings', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.restoreAllMocks();
    useThemeStore.setState({ theme: 'light' });
    document.documentElement.setAttribute('data-theme', 'light');
    useUIStore.getState().resetUILayout();
    useWorkspaceStore.setState({
      openTabs: [],
      activeTabPath: null,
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

  it('renders Theme Selector dropdown in Header and allows switching themes', async () => {
    await act(async () => {
      root.render(<Header />);
    });

    const selectorBtn = container.querySelector(
      '[data-testid="header-theme-selector"]',
    ) as HTMLButtonElement;
    expect(selectorBtn).not.toBeNull();
    expect(selectorBtn.textContent).toContain('Studio Light');

    // Open theme menu dropdown
    await act(async () => {
      selectorBtn.click();
    });

    const menu = container.querySelector('[data-testid="theme-menu-dropdown"]');
    expect(menu).not.toBeNull();
    expect(menu?.textContent).toContain('Studio Dark');
    expect(menu?.textContent).toContain('Warm Paper');
    expect(menu?.textContent).toContain('Soft Sage');

    // Click "Warm Paper" (sepia)
    const sepiaBtn = Array.from(menu!.querySelectorAll('[role="menuitem"]')).find((el) =>
      el.textContent?.includes('Warm Paper'),
    ) as HTMLButtonElement;
    expect(sepiaBtn).not.toBeNull();

    await act(async () => {
      sepiaBtn.click();
    });

    expect(useThemeStore.getState().theme).toBe('sepia');
    expect(document.documentElement.getAttribute('data-theme')).toBe('sepia');
    expect(container.querySelector('[data-testid="theme-menu-dropdown"]')).toBeNull();
  });

  it('renders SettingsView with Appearance tab, showing all 4 palette cards and active state', async () => {
    await act(async () => {
      root.render(<SettingsView />);
    });

    // Appearance tab is active by default
    const appearanceSection = container.querySelector(
      '[data-testid="appearance-settings-section"]',
    );
    expect(appearanceSection).not.toBeNull();

    // Verify all 4 theme cards are rendered
    const lightCard = container.querySelector('[data-testid="theme-card-light"]');
    const darkCard = container.querySelector('[data-testid="theme-card-dark"]');
    const sepiaCard = container.querySelector('[data-testid="theme-card-sepia"]');
    const sageCard = container.querySelector('[data-testid="theme-card-sage"]');

    expect(lightCard).not.toBeNull();
    expect(darkCard).not.toBeNull();
    expect(sepiaCard).not.toBeNull();
    expect(sageCard).not.toBeNull();

    expect(lightCard?.textContent).toContain('Active');

    // Click Soft Sage card
    await act(async () => {
      (sageCard as HTMLButtonElement).click();
    });

    expect(useThemeStore.getState().theme).toBe('sage');
    expect(document.documentElement.getAttribute('data-theme')).toBe('sage');
    expect(sageCard?.textContent).toContain('Active');
  });

  it('preserves document content without AST or manuscript mutations on theme switch', async () => {
    const rawMarkdownContent = '# Chapter One\n\nIt was a dark and stormy night.';
    useWorkspaceStore.setState({
      openTabs: [
        {
          path: 'chapter1.md',
          name: 'chapter1.md',
          cleanSnapshot: rawMarkdownContent,
          isDirty: false,
          handle: {} as any,
          parentHandle: {} as any,
          canonicalContent: {
            type: 'document',
            children: [
              {
                type: 'heading',
                level: 1,
                children: [{ type: 'text', text: 'Chapter One' }],
              },
              {
                type: 'paragraph',
                children: [{ type: 'text', text: 'It was a dark and stormy night.' }],
              },
            ],
          },
        },
      ],
      activeTabPath: 'chapter1.md',
    });

    // Switch themes multiple times
    useThemeStore.getState().setTheme('dark');
    useThemeStore.getState().setTheme('sepia');
    useThemeStore.getState().setTheme('sage');

    // Document state remains untouched
    const currentTab = useWorkspaceStore.getState().openTabs[0];
    expect(currentTab.cleanSnapshot).toBe(rawMarkdownContent);
    expect(currentTab.isDirty).toBe(false);
    expect(currentTab.canonicalContent?.children[0].type).toBe('heading');
  });

  it('ensures Header theme dropdown has z-40/z-50 layering above toolbar and closes on outside click', async () => {
    await act(async () => {
      root.render(<Header />);
    });

    const header = container.querySelector('[data-testid="global-header"]') as HTMLElement;
    expect(header).not.toBeNull();
    // Header must have z-40 and overflow-visible so its dropdown paints over the z-30 toolbar
    expect(header.className).toContain('z-40');
    expect(header.className).toContain('overflow-visible');
    expect(header.className).toContain('relative');

    const selectorBtn = container.querySelector(
      '[data-testid="header-theme-selector"]',
    ) as HTMLButtonElement;
    expect(selectorBtn).not.toBeNull();

    // Open theme menu
    await act(async () => {
      selectorBtn.click();
    });

    const menu = container.querySelector('[data-testid="theme-menu-dropdown"]') as HTMLElement;
    expect(menu).not.toBeNull();
    expect(menu.className).toContain('z-50');
    expect(menu.className).toContain('top-full');
    expect(menu.className).toContain('absolute');

    // Clicking outside (on document body) should close the dropdown
    await act(async () => {
      const event = new MouseEvent('mousedown', { bubbles: true });
      document.dispatchEvent(event);
    });

    expect(container.querySelector('[data-testid="theme-menu-dropdown"]')).toBeNull();
  });
});

