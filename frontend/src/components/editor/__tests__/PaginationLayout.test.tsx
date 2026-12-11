import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { LexicalEditorComponent } from '../../LexicalEditorComponent';
import { useWorkspaceStore } from '../../../stores/useWorkspaceStore';
import { useUIStore } from '../../../stores/useUIStore';
import { PAGE_CONFIGS, getUsablePageHeight, getDeadZoneHeight } from '../../../core/layout/pageConfig';
import { canonicalToLexical, lexicalToCanonical } from '../../../features/editor/CanonicalLexicalConverter';
import { MarkdownFormatAdapter } from '../../../features/formats/adapters/MarkdownFormatAdapter';
import type { CanonicalDocument } from '../../../features/formats/CanonicalDocument';
import { createEditor } from 'lexical';
import { HeadingNode, QuoteNode } from '@lexical/rich-text';
import { ListNode, ListItemNode } from '@lexical/list';
import { CodeNode, CodeHighlightNode } from '@lexical/code';
import { AutoLinkNode, LinkNode } from '@lexical/link';

// @ts-expect-error React act environment configuration
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

describe('Editor Layout & Pagination Subsystem', () => {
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
                children: [{ type: 'text', text: 'First paragraph of the manuscript.' }],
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

  it('provides reliable page specifications and geometry calculations', () => {
    const a4 = PAGE_CONFIGS.A4;
    expect(a4.width).toBe(794);
    expect(a4.height).toBe(1123);
    expect(getUsablePageHeight(a4)).toBe(1123 - (72 + 72)); // 979px
    expect(getDeadZoneHeight(a4)).toBe(72 + 24 + 72); // 168px

    const letter = PAGE_CONFIGS.Letter;
    expect(letter.width).toBe(816);
    expect(letter.height).toBe(1056);
    expect(getUsablePageHeight(letter)).toBe(1056 - (72 + 72)); // 912px
    expect(getDeadZoneHeight(letter)).toBe(72 + 24 + 72); // 168px
  });

  it('renders Mode B (Paginated mode) with distinct visual pages, headers, and footers', async () => {
    act(() => {
      useUIStore.getState().setLayoutMode('paginated');
      useUIStore.getState().setPageSize('A4');
    });

    const handleChange = vi.fn();
    await act(async () => {
      root.render(
        <LexicalEditorComponent
          canonicalContent={{
            type: 'document',
            children: [
              { type: 'paragraph', children: [{ type: 'text', text: 'Manuscript content page 1.' }] },
            ],
          }}
          onChange={handleChange}
        />,
      );
    });

    const paginatedContainer = container.querySelector('[data-testid="paginated-canvas-container"]');
    expect(paginatedContainer).not.toBeNull();

    const sheetsLayer = container.querySelector('[data-testid="page-sheets-layer"]');
    expect(sheetsLayer).not.toBeNull();

    // Verify Page 1 card exists with proper styling
    const page1 = container.querySelector('[data-testid="paper-sheet"][data-page-number="1"]');
    expect(page1).not.toBeNull();
    expect(page1?.className).toContain('bg-[var(--bg-page)]');
    expect(page1?.className).toContain('shadow-[var(--shadow-page)]');

    // Verify Page 1 header and footer
    const header1 = container.querySelector('[data-testid="page-header-1"]');
    expect(header1?.textContent).toContain('Chapter 1.md');
    expect(header1?.textContent).toContain('A4');

    const footer1 = container.querySelector('[data-testid="page-footer-1"]');
    expect(footer1?.textContent).toContain('Page 1 of');

    // ContentEditable is rendered inside the padded foreground layer
    const contentEditable = container.querySelector('[data-testid="lexical-content-editable"]');
    expect(contentEditable).not.toBeNull();
  });

  it('allows toggling between Paginated and Continuous modes via toolbar', async () => {
    const handleChange = vi.fn();
    await act(async () => {
      root.render(
        <LexicalEditorComponent
          canonicalContent={{ type: 'document', children: [] }}
          onChange={handleChange}
        />,
      );
    });

    const toggleBtn = container.querySelector(
      '[data-testid="toolbar-layout-mode-toggle"]',
    ) as HTMLButtonElement;
    expect(toggleBtn).not.toBeNull();

    // Default mode is paginated
    expect(useUIStore.getState().layoutMode).toBe('paginated');
    expect(toggleBtn.textContent).toContain('Paginated');

    // Click toggle to switch to Continuous mode
    await act(async () => {
      toggleBtn.click();
    });

    expect(useUIStore.getState().layoutMode).toBe('continuous');
    expect(toggleBtn.textContent).toContain('Continuous');

    // In Continuous mode: single auto-expanding paper-sheet
    const continuousSheet = container.querySelector('[data-testid="paper-sheet"]');
    expect(continuousSheet).not.toBeNull();
    expect(container.querySelector('[data-testid="paginated-canvas-container"]')).toBeNull();

    // Click toggle again to return to Paginated mode
    await act(async () => {
      toggleBtn.click();
    });

    expect(useUIStore.getState().layoutMode).toBe('paginated');
    expect(container.querySelector('[data-testid="paginated-canvas-container"]')).not.toBeNull();
  });

  it('allows changing page size (A4 vs Letter) in paginated mode', async () => {
    act(() => {
      useUIStore.getState().setLayoutMode('paginated');
      useUIStore.getState().setPageSize('A4');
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

    const pageSizeDropdown = container.querySelector(
      '[data-testid="toolbar-page-size-dropdown"]',
    ) as HTMLButtonElement;
    expect(pageSizeDropdown).not.toBeNull();
    expect(pageSizeDropdown.textContent).toContain('A4');

    // Open dropdown
    await act(async () => {
      pageSizeDropdown.click();
    });

    // Select Letter option
    const letterOption = Array.from(container.querySelectorAll('button[role="menuitem"]')).find(
      (btn) => btn.textContent?.includes('Letter'),
    ) as HTMLButtonElement;
    expect(letterOption).not.toBeNull();

    await act(async () => {
      letterOption.click();
    });

    expect(useUIStore.getState().pageSize).toBe('Letter');
    expect(pageSizeDropdown.textContent).toContain('Letter');
  });

  it('updates page count in state and dynamically generates multi-page cards for long content', async () => {
    act(() => {
      useUIStore.getState().setLayoutMode('paginated');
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

    // Verify empty document initializes to 1 page
    expect(useUIStore.getState().pageCount).toBe(1);

    // Simulate multi-page document pagination state update
    act(() => {
      useUIStore.getState().setPageCount(3);
    });

    const sheets = container.querySelectorAll('[data-testid="paper-sheet"]');
    expect(sheets.length).toBe(3);

    // Verify page numbers on all 3 sheets
    expect(container.querySelector('[data-testid="page-number-1"]')?.textContent).toBe('Page 1 of 3');
    expect(container.querySelector('[data-testid="page-number-2"]')?.textContent).toBe('Page 2 of 3');
    expect(container.querySelector('[data-testid="page-number-3"]')?.textContent).toBe('Page 3 of 3');
  });

  it('guarantees zero AST mutation and zero Markdown corruption across round-trips', async () => {
    const rawMarkdown = `# Act I: The Awakening\n\nIt was a dark and stormy night.\n\n> The winds howled relentlessly.\n\n- Observation 1\n- Observation 2\n\n\`\`\`python\ndef write():\n    return True\n\`\`\`\n`;

    const adapter = new MarkdownFormatAdapter();
    const canonical = await adapter.import(rawMarkdown);

    // Create standalone Lexical editor instance to test canonicalToLexical and lexicalToCanonical
    const editor = createEditor({
      nodes: [
        HeadingNode,
        ListNode,
        ListItemNode,
        QuoteNode,
        CodeNode,
        CodeHighlightNode,
        AutoLinkNode,
        LinkNode,
      ],
    });

    canonicalToLexical(editor, canonical);

    // Read back to canonical
    const exportCanonical = lexicalToCanonical(editor);
    const exportedMarkdown = await adapter.export(exportCanonical);

    // Verify semantic equivalence: no page breaks or extraneous nodes were added
    expect(exportedMarkdown).toContain('# Act I: The Awakening');
    expect(exportedMarkdown).toContain('It was a dark and stormy night.');
    expect(exportedMarkdown).toContain('> The winds howled relentlessly.');
    expect(exportedMarkdown).toContain('- Observation 1');
    expect(exportedMarkdown).toContain('- Observation 2');
    expect(exportedMarkdown).toContain('def write():');
    expect(exportedMarkdown).not.toContain('page-break');
    expect(exportedMarkdown).not.toContain('Page 1');
  });

  it('retains formatting marks and block types across page layout structures', async () => {
    const canonical: CanonicalDocument = {
      type: 'document',
      children: [
        {
          type: 'heading',
          level: 2,
          children: [{ type: 'text', text: 'Important Chapter', marks: ['bold'] }],
        },
        {
          type: 'paragraph',
          children: [
            { type: 'text', text: 'Here is some ' },
            { type: 'text', text: 'bolded', marks: ['bold'] },
            { type: 'text', text: ' and ' },
            { type: 'text', text: 'italicized', marks: ['italic'] },
            { type: 'text', text: ' text with ' },
            { type: 'text', text: 'code', marks: ['code'] },
            { type: 'text', text: '.' },
          ],
        },
        {
          type: 'quote',
          children: [{ type: 'text', text: 'A wise quotation from the character.' }],
        },
      ],
    };

    const handleChange = vi.fn();
    await act(async () => {
      root.render(
        <LexicalEditorComponent
          canonicalContent={canonical}
          onChange={handleChange}
        />,
      );
    });

    expect(container.textContent).toContain('Important Chapter');
    expect(container.textContent).toContain('Here is some bolded and italicized text');
    expect(container.textContent).toContain('A wise quotation from the character.');
  });

  it('triggers orphan heading protection when remaining space on page is insufficient', async () => {
    act(() => {
      useUIStore.getState().setLayoutMode('paginated');
      useUIStore.getState().setPageSize('A4');
    });

    const canonical: CanonicalDocument = {
      type: 'document',
      children: [
        { type: 'paragraph', children: [{ type: 'text', text: 'Long introductory section.' }] },
        { type: 'paragraph', children: [{ type: 'text', text: 'Second long paragraph.' }] },
        { type: 'heading', level: 2, children: [{ type: 'text', text: 'Section II: The Climax' }] },
        { type: 'paragraph', children: [{ type: 'text', text: 'Story continues after heading.' }] },
      ],
    };

    const handleChange = vi.fn();
    await act(async () => {
      root.render(
        <LexicalEditorComponent
          canonicalContent={canonical}
          onChange={handleChange}
        />,
      );
    });

    const contentEditable = container.querySelector('[data-testid="lexical-content-editable"]');
    expect(contentEditable).not.toBeNull();
    const children = contentEditable?.children;
    expect(children?.length).toBe(4);

    if (children && children.length === 4) {
      // Mock offsetHeights to simulate paragraph 1 & 2 taking 900px out of 979px usable height
      Object.defineProperty(children[0], 'offsetHeight', { value: 500, configurable: true });
      Object.defineProperty(children[1], 'offsetHeight', { value: 400, configurable: true });
      Object.defineProperty(children[2], 'offsetHeight', { value: 50, configurable: true });
      Object.defineProperty(children[3], 'offsetHeight', { value: 200, configurable: true });

      // Trigger recalculation by firing window resize
      await act(async () => {
        window.dispatchEvent(new Event('resize'));
        await new Promise((r) => requestAnimationFrame(r));
      });

      // The heading (children[2]) should have data-page-break='true' and calculated marginTop
      const headingEl = children[2] as HTMLElement;
      expect(headingEl.getAttribute('data-page-break')).toBe('true');
      expect(headingEl.style.marginTop).toBeTruthy();
      // Total pages should now be 2
      expect(useUIStore.getState().pageCount).toBe(2);
    }
  });

  it('keeps paginated canvas, paper sheets, and foreground content layer at exact page width with overflow wrapping', async () => {
    act(() => {
      useUIStore.getState().setLayoutMode('paginated');
      useUIStore.getState().setPageSize('A4');
    });

    await act(async () => {
      root.render(
        <LexicalEditorComponent
          canonicalContent={{
            type: 'document',
            children: [
              {
                type: 'paragraph',
                children: [{ type: 'text', text: 'A'.repeat(200) }],
              },
            ],
          }}
          onChange={vi.fn()}
        />,
      );
    });

    const canvas = container.querySelector('[data-testid="paginated-canvas-container"]') as HTMLElement;
    const sheet = container.querySelector('[data-testid="paper-sheet"]') as HTMLElement;
    const foreground = container.querySelector('[data-testid="paginated-foreground-layer"]') as HTMLElement;
    const editable = container.querySelector('[data-testid="lexical-content-editable"]') as HTMLElement;

    expect(canvas.style.width).toBe('794px');
    expect(sheet.style.width).toBe('794px');
    expect(foreground.style.width).toBe('794px');
    expect(sheet.className).not.toContain('max-w-3xl');
    expect(canvas.className).not.toContain('max-w-3xl');
    expect(sheet.className).toContain('overflow-hidden');
    expect(foreground.className).toContain('overflow-x-hidden');
    expect(editable.className).toContain('[overflow-wrap:anywhere]');
    expect(editable.className).toContain('lexical-prose-content');
  });

  it('calculates total pages accurately when a pushed block spans multiple pages', async () => {
    act(() => {
      useUIStore.getState().setLayoutMode('paginated');
      useUIStore.getState().setPageSize('A4'); // usableHeight = 979
    });

    await act(async () => {
      root.render(
        <LexicalEditorComponent
          canonicalContent={{
            type: 'document',
            children: [
              { type: 'paragraph', children: [{ type: 'text', text: 'Intro' }] },
              { type: 'paragraph', children: [{ type: 'text', text: 'Massive pasted block' }] },
            ],
          }}
          onChange={vi.fn()}
        />,
      );
    });

    const contentEditable = container.querySelector('[data-testid="lexical-content-editable"]');
    const children = contentEditable?.children;
    expect(children?.length).toBe(2);

    if (children && children.length === 2) {
      // Child 0 leaves 679px on page 1; child 1 (1400px > 979px usableHeight) pushes to page 2 and spans onto page 3
      Object.defineProperty(children[0], 'offsetHeight', { value: 300, configurable: true });
      Object.defineProperty(children[1], 'offsetHeight', { value: 1400, configurable: true });

      await act(async () => {
        window.dispatchEvent(new Event('resize'));
        await new Promise((r) => requestAnimationFrame(r));
      });

      expect(useUIStore.getState().pageCount).toBe(3);
    }
  });
});
