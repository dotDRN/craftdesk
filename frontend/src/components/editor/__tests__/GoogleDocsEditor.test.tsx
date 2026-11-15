import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { LexicalEditorComponent } from '../../LexicalEditorComponent';
import { DocumentTabBar } from '../../DocumentTabBar';
import { EditorWorkspace } from '../../EditorWorkspace';
import { useWorkspaceStore } from '../../../store/useWorkspaceStore';
import { useUIStore } from '../../../stores/useUIStore';

// @ts-expect-error React act environment configuration
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

describe('Phase 2: Editor Canvas & Google Docs-Style Toolbar', () => {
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
          canonicalContent: {
            type: 'document',
            children: [
              {
                type: 'paragraph',
                children: [{ type: 'text', text: 'Once upon a time in a local studio.' }],
              },
            ],
          },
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

  it('renders Google Docs toolbar with grouped controls and active states', async () => {
    const handleChange = vi.fn();
    await act(async () => {
      root.render(
        <LexicalEditorComponent
          canonicalContent={{ type: 'document', children: [] }}
          onChange={handleChange}
        />,
      );
    });

    const toolbar = container.querySelector('[data-testid="google-docs-toolbar"]');
    expect(toolbar).not.toBeNull();

    // Verify Group 1: Undo & Redo
    expect(container.querySelector('[data-testid="toolbar-undo-btn"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="toolbar-redo-btn"]')).not.toBeNull();

    // Verify Group 2: Style Dropdown
    const styleDropdown = container.querySelector(
      '[data-testid="toolbar-style-dropdown"]',
    ) as HTMLButtonElement;
    expect(styleDropdown).not.toBeNull();
    expect(styleDropdown.textContent).toContain('Normal text');

    // Click style dropdown to open menu
    await act(async () => {
      styleDropdown.click();
    });
    expect(container.textContent).toContain('Heading 1');
    expect(container.textContent).toContain('Heading 2');
    expect(container.textContent).toContain('Heading 3');
    expect(container.textContent).toContain('Quote');
    expect(container.textContent).toContain('Code Block');

    // Verify Group 3: Font Family Dropdown
    const fontDropdown = container.querySelector(
      '[data-testid="toolbar-font-dropdown"]',
    ) as HTMLButtonElement;
    expect(fontDropdown).not.toBeNull();

    // Verify Group 4: Font Size Controls
    const fontSize = container.querySelector('[data-testid="toolbar-font-size"]');
    expect(fontSize?.textContent).toBe('11');

    // Verify Group 5: Inline Formatting buttons
    expect(container.querySelector('[data-testid="toolbar-bold-btn"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="toolbar-italic-btn"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="toolbar-underline-btn"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="toolbar-strikethrough-btn"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="toolbar-inline-code-btn"]')).not.toBeNull();

    // Verify Group 6: Alignment & Lists
    expect(container.querySelector('[data-testid="toolbar-align-dropdown"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="toolbar-bullet-list-btn"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="toolbar-ordered-list-btn"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="toolbar-outdent-btn"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="toolbar-indent-btn"]')).not.toBeNull();

    // Verify Group 7: Link button
    expect(container.querySelector('[data-testid="toolbar-link-btn"]')).not.toBeNull();
  });

  it('renders Google Docs writing canvas with neutral desk container and centered paper sheet', async () => {
    act(() => {
      useUIStore.getState().setLayoutMode('continuous');
    });

    const handleChange = vi.fn();
    await act(async () => {
      root.render(
        <LexicalEditorComponent
          canonicalContent={{ type: 'document', children: [] }}
          onChange={handleChange}
        />,
      );
    });

    const scrollContainer = container.querySelector('[data-testid="editor-scroll-container"]');
    expect(scrollContainer).not.toBeNull();
    expect(scrollContainer?.className).toContain('bg-[var(--bg-canvas)]');

    const paperSheet = container.querySelector('[data-testid="paper-sheet"]');
    expect(paperSheet).not.toBeNull();
    expect(paperSheet?.className).toContain('max-w-3xl');
    expect(paperSheet?.className).toContain('bg-[var(--bg-page)]');

    const contentEditable = container.querySelector('[data-testid="lexical-content-editable"]');
    expect(contentEditable).not.toBeNull();
  });

  it('relocates Export As action to DocumentTabBar and removes collision overlay from EditorWorkspace', async () => {
    await act(async () => {
      root.render(
        <div>
          <DocumentTabBar />
          <EditorWorkspace />
        </div>,
      );
    });

    // Export button is now in DocumentTabBar
    const exportBtn = container.querySelector('[data-testid="export-document-btn"]');
    expect(exportBtn).not.toBeNull();

    // Verify EditorWorkspace does NOT contain the old absolute overlay
    const editorWorkspace = container.querySelector('[data-testid="editor-workspace"]');
    expect(editorWorkspace?.querySelector('.absolute.top-2.right-4')).toBeNull();
  });

  it('ensures toolbar dropdowns have z-50 overlay positioning, container is overflow-visible, and dropdowns are mutually exclusive', async () => {
    const handleChange = vi.fn();
    await act(async () => {
      root.render(
        <LexicalEditorComponent
          canonicalContent={{ type: 'document', children: [] }}
          onChange={handleChange}
        />,
      );
    });

    const toolbar = container.querySelector('[data-testid="google-docs-toolbar"]') as HTMLElement;
    expect(toolbar).not.toBeNull();
    // Must be overflow-visible with relative z-30 to prevent clipping dropdown popovers
    expect(toolbar.className).toContain('overflow-visible');
    expect(toolbar.className).toContain('z-30');
    expect(toolbar.className).toContain('relative');

    const styleDropdownBtn = container.querySelector('[data-testid="toolbar-style-dropdown"]') as HTMLButtonElement;
    const fontDropdownBtn = container.querySelector('[data-testid="toolbar-font-dropdown"]') as HTMLButtonElement;
    const alignDropdownBtn = container.querySelector('[data-testid="toolbar-align-dropdown"]') as HTMLButtonElement;

    // 1. Open Style dropdown
    await act(async () => {
      styleDropdownBtn.click();
    });
    let styleMenu = container.querySelector('[role="menu"]');
    expect(styleMenu).not.toBeNull();
    expect(styleMenu?.className).toContain('z-50');
    expect(styleMenu?.className).toContain('top-full');
    expect(styleMenu?.className).toContain('absolute');

    // 2. Open Font dropdown -> should close style dropdown (mutually exclusive)
    await act(async () => {
      fontDropdownBtn.click();
    });
    const menus = container.querySelectorAll('[role="menu"]');
    expect(menus.length).toBe(1); // Only font menu is open
    expect(menus[0].textContent).toContain('Inter');
    expect(menus[0].textContent).toContain('Georgia');
    expect(menus[0].className).toContain('z-50');

    // 3. Open Alignment dropdown -> should close font dropdown
    await act(async () => {
      alignDropdownBtn.click();
    });
    const alignMenus = container.querySelectorAll('[role="menu"]');
    expect(alignMenus.length).toBe(1);
    expect(alignMenus[0].className).toContain('z-50');

    // 4. Click outside closes the open dropdown
    await act(async () => {
      document.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    });
    expect(container.querySelector('[role="menu"]')).toBeNull();
  });

  it('verifies toolbar buttons and menu items prevent default on mousedown to preserve selection', async () => {
    const handleChange = vi.fn();
    await act(async () => {
      root.render(
        <LexicalEditorComponent
          canonicalContent={{ type: 'document', children: [] }}
          onChange={handleChange}
        />,
      );
    });

    const boldBtn = container.querySelector('[data-testid="toolbar-bold-btn"]') as HTMLButtonElement;
    expect(boldBtn).not.toBeNull();

    const mousedownEvent = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    boldBtn.dispatchEvent(mousedownEvent);
    expect(mousedownEvent.defaultPrevented).toBe(true);

    // Open style dropdown and check menu items also preventDefault
    const styleDropdownBtn = container.querySelector('[data-testid="toolbar-style-dropdown"]') as HTMLButtonElement;
    await act(async () => {
      styleDropdownBtn.click();
    });

    const menuItems = container.querySelectorAll('[role="menuitem"]');
    expect(menuItems.length).toBeGreaterThan(0);
    const itemEvent = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    menuItems[0].dispatchEvent(itemEvent);
    expect(itemEvent.defaultPrevented).toBe(true);
  });

  it('executes font size, formatting, list, and link commands without throwing', async () => {
    const handleChange = vi.fn();
    await act(async () => {
      root.render(
        <LexicalEditorComponent
          canonicalContent={{
            type: 'document',
            children: [{ type: 'paragraph', children: [{ type: 'text', text: 'Sample text' }] }],
          }}
          onChange={handleChange}
        />,
      );
    });

    // Font size controls
    const fontSizeDisplay = container.querySelector('[data-testid="toolbar-font-size"]') as HTMLElement;
    expect(fontSizeDisplay.textContent).toBe('11');

    const increaseBtn = container.querySelector('[aria-label="Increase font size"]') as HTMLButtonElement;
    await act(async () => {
      increaseBtn.click();
    });
    expect(fontSizeDisplay.textContent).toBe('12');

    const decreaseBtn = container.querySelector('[aria-label="Decrease font size"]') as HTMLButtonElement;
    await act(async () => {
      decreaseBtn.click();
    });
    expect(fontSizeDisplay.textContent).toBe('11');

    // Inline formatting buttons click execution
    const boldBtn = container.querySelector('[data-testid="toolbar-bold-btn"]') as HTMLButtonElement;
    const italicBtn = container.querySelector('[data-testid="toolbar-italic-btn"]') as HTMLButtonElement;
    const underlineBtn = container.querySelector('[data-testid="toolbar-underline-btn"]') as HTMLButtonElement;
    const strikethroughBtn = container.querySelector('[data-testid="toolbar-strikethrough-btn"]') as HTMLButtonElement;
    const codeBtn = container.querySelector('[data-testid="toolbar-inline-code-btn"]') as HTMLButtonElement;

    await act(async () => {
      boldBtn.click();
      italicBtn.click();
      underlineBtn.click();
      strikethroughBtn.click();
      codeBtn.click();
    });

    // List buttons click execution
    const bulletListBtn = container.querySelector('[data-testid="toolbar-bullet-list-btn"]') as HTMLButtonElement;
    const orderedListBtn = container.querySelector('[data-testid="toolbar-ordered-list-btn"]') as HTMLButtonElement;
    await act(async () => {
      bulletListBtn.click();
      orderedListBtn.click();
    });

    // Block styles menu selection
    const styleDropdownBtn = container.querySelector('[data-testid="toolbar-style-dropdown"]') as HTMLButtonElement;
    await act(async () => {
      styleDropdownBtn.click();
    });
    const heading1Item = Array.from(container.querySelectorAll('[role="menuitem"]')).find(
      (el) => el.textContent?.includes('Heading 1'),
    ) as HTMLButtonElement;
    expect(heading1Item).not.toBeNull();
    await act(async () => {
      heading1Item.click();
    });

    // Alignment buttons click execution
    const alignDropdownBtn = container.querySelector('[data-testid="toolbar-align-dropdown"]') as HTMLButtonElement;
    await act(async () => {
      alignDropdownBtn.click();
    });
    const centerAlignBtn = container.querySelector('[aria-label="Align Center"]') as HTMLButtonElement;
    expect(centerAlignBtn).not.toBeNull();
    await act(async () => {
      centerAlignBtn.click();
    });

    // Link insertion click execution
    window.prompt = vi.fn().mockReturnValue('https://example.com');
    const linkBtn = container.querySelector('[data-testid="toolbar-link-btn"]') as HTMLButtonElement;
    await act(async () => {
      linkBtn.click();
    });
    expect(window.prompt).toHaveBeenCalled();
  });

  it('keeps Page Size menu mutually exclusive with Styles and Alignment dropdowns', async () => {
    act(() => {
      useUIStore.getState().setLayoutMode('paginated');
    });

    await act(async () => {
      root.render(
        <LexicalEditorComponent
          canonicalContent={{ type: 'document', children: [] }}
          onChange={vi.fn()}
        />,
      );
    });

    const pageSizeBtn = container.querySelector(
      '[data-testid="toolbar-page-size-dropdown"]',
    ) as HTMLButtonElement;
    const styleBtn = container.querySelector(
      '[data-testid="toolbar-style-dropdown"]',
    ) as HTMLButtonElement;

    await act(async () => {
      styleBtn.click();
    });
    expect(container.querySelectorAll('[role="menu"]')).toHaveLength(1);

    await act(async () => {
      pageSizeBtn.click();
    });
    const menusAfterPageClick = container.querySelectorAll('[role="menu"]');
    expect(menusAfterPageClick).toHaveLength(1);
    expect(menusAfterPageClick[0].textContent).toContain('A4');

    await act(async () => {
      styleBtn.click();
    });
    const menusAfterStyleClick = container.querySelectorAll('[role="menu"]');
    expect(menusAfterStyleClick).toHaveLength(1);
    expect(menusAfterStyleClick[0].textContent).toContain('Heading 1');
  });
});
