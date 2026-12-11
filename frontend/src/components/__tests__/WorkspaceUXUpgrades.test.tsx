import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Sidebar } from '../Sidebar';
import { StatusBar } from '../StatusBar';
import { ExportModal } from '../dialogs/ExportModal';
import { LexicalEditorComponent } from '../LexicalEditorComponent';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { useUIStore } from '../../stores/useUIStore';
import { analyzeExportFidelity } from '../../features/formats/ExportFidelityAnalyzer';
import type { CanonicalDocument } from '../../features/formats/CanonicalDocument';

// @ts-expect-error React act environment
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

describe('Phase 4 Workspace UX Upgrades', () => {
  let container: HTMLDivElement;
  let root: Root;

  const sampleDoc: CanonicalDocument = {
    type: 'document',
    children: [
      { type: 'heading', level: 1, children: [{ type: 'text', text: 'Act One' }] },
      {
        type: 'paragraph',
        children: [
          { type: 'bookmark', id: 'key-clue', label: 'Key Clue' },
          { type: 'text', text: 'Hello world. Hello moon!' },
          { type: 'footnote_ref', id: '1', content: 'Source note' },
        ],
      },
      {
        type: 'table',
        children: [
          {
            type: 'tablerow',
            isHeader: true,
            children: [{ type: 'tablecell', isHeader: true, children: [{ type: 'text', text: 'Col' }] }],
          },
        ],
      },
      {
        type: 'list',
        listType: 'check',
        children: [{ type: 'listitem', checked: false, children: [{ type: 'text', text: 'Todo' }] }],
      },
    ],
  };

  beforeEach(() => {
    vi.restoreAllMocks();
    useUIStore.getState().resetUILayout();
    useWorkspaceStore.setState({
      rootFolder: {
        name: 'MyNovel',
        path: '',
        children: [],
      } as any,
      openTabs: [
        {
          path: 'Chapter1.md',
          name: 'Chapter1.md',
          handle: {} as any,
          parentHandle: {} as any,
          isDirty: false,
          canonicalContent: sampleDoc,
        },
      ],
      activeTabPath: 'Chapter1.md',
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

  it('switches Sidebar between Files and Outline showing live headings and bookmarks', async () => {
    await act(async () => {
      root.render(<Sidebar />);
    });

    const outlineTab = container.querySelector('[data-testid="sidebar-tab-outline"]') as HTMLButtonElement;
    expect(outlineTab).not.toBeNull();

    await act(async () => {
      outlineTab.click();
    });

    const outlinePanel = container.querySelector('[data-testid="document-outline-panel"]');
    expect(outlinePanel).not.toBeNull();
    expect(outlinePanel?.textContent).toContain('Act One');
    expect(outlinePanel?.textContent).toContain('Key Clue');
  });

  it('opens FindReplaceBar via toolbar button, counts matches, and executes Replace All', async () => {
    await act(async () => {
      root.render(
        <LexicalEditorComponent
          canonicalContent={sampleDoc}
          onChange={vi.fn()}
        />,
      );
    });

    const findBtn = container.querySelector('[data-testid="toolbar-find-btn"]') as HTMLButtonElement;
    expect(findBtn).not.toBeNull();

    await act(async () => {
      findBtn.click();
    });

    const findBar = container.querySelector('[data-testid="find-replace-bar"]');
    expect(findBar).not.toBeNull();

    const findInput = container.querySelector('[data-testid="find-input"]') as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
      setter?.call(findInput, 'Hello');
      findInput.dispatchEvent(new Event('input', { bubbles: true }));
    });

    const countEl = container.querySelector('[data-testid="find-match-count"]');
    expect(countEl?.textContent).toBe('1/2');

    // Open Replace row and Replace All
    const toggleReplace = container.querySelector('[data-testid="toggle-replace-row-btn"]') as HTMLButtonElement;
    await act(async () => {
      toggleReplace.click();
    });

    const replaceInput = container.querySelector('[data-testid="replace-input"]') as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
      setter?.call(replaceInput, 'Greetings');
      replaceInput.dispatchEvent(new Event('input', { bubbles: true }));
    });

    const replaceAllBtn = container.querySelector('[data-testid="replace-all-btn"]') as HTMLButtonElement;
    await act(async () => {
      replaceAllBtn.click();
    });

    const editable = container.querySelector('[data-testid="lexical-content-editable"]');
    expect(editable?.textContent).toContain('Greetings world. Greetings moon!');
  });

  it('opens DocumentStatsModal from StatusBar and displays tables, checklists, bookmarks, and footnotes', async () => {
    await act(async () => {
      root.render(<StatusBar />);
    });

    const openStatsBtn = container.querySelector('[data-testid="status-open-stats-btn"]') as HTMLButtonElement;
    expect(openStatsBtn).not.toBeNull();

    await act(async () => {
      openStatsBtn.click();
    });

    const modal = container.querySelector('[data-testid="document-stats-modal"]');
    expect(modal).not.toBeNull();
    expect(modal?.textContent).toContain('Tables');
    expect(modal?.textContent).toContain('Checklists');
    expect(modal?.textContent).toContain('Bookmarks');
    expect(modal?.textContent).toContain('Footnotes');
  });

  it('computes accurate export fidelity notices in ExportFidelityAnalyzer and ExportModal', async () => {
    const txtReport = analyzeExportFidelity(sampleDoc, 'txt');
    expect(txtReport.level).toBe('LOSSY');
    expect(txtReport.notes.some((n) => n.includes('table'))).toBe(true);

    const mdReport = analyzeExportFidelity(sampleDoc, 'md');
    expect(mdReport.level).toBe('EXACT');

    await act(async () => {
      root.render(
        <ExportModal
          isOpen={true}
          fileName="Chapter1.md"
          canonicalContent={sampleDoc}
          onClose={vi.fn()}
        />,
      );
    });

    const notice = container.querySelector('[data-testid="export-fidelity-notice"]');
    expect(notice).not.toBeNull();
    expect(notice?.textContent).toContain('HIGH');
  });
});
