import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { WorkspaceMenuBar } from '../WorkspaceMenuBar';
import { WorkspaceOverlays } from '../WorkspaceOverlays';
import { WorkspaceSearchPanel } from '../sidebar/WorkspaceSearchPanel';
import { useWorkspaceStore, type WorkspaceFile } from '../../stores/useWorkspaceStore';
import { useUIStore } from '../../stores/useUIStore';
import { nativeFileSystemAdapter, type NativeFsDriver } from '../../core/filesystem/NativeFileSystemAdapter';

// @ts-expect-error React act environment
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function createSimpleMemDriver(initialFiles: Record<string, string>): NativeFsDriver {
  const files = new Map<string, string | Uint8Array>(
    Object.entries(initialFiles).map(([k, v]) => [`D:/TestWS/${k}`, v]),
  );
  const dirs = new Set<string>(['D:/TestWS']);
  return {
    async pickDirectory() {
      return 'D:/TestWS';
    },
    async pickSaveFile() {
      return null;
    },
    async readTextFile(p) {
      const v = files.get(p);
      if (v === undefined) throw new Error('Not found');
      return typeof v === 'string' ? v : new TextDecoder().decode(v);
    },
    async readBinaryFile(p) {
      const v = files.get(p);
      if (v === undefined) throw new Error('Not found');
      return v instanceof Uint8Array ? v : new TextEncoder().encode(v);
    },
    async writeTextFile(p, c) {
      files.set(p, c);
    },
    async writeBinaryFile(p, c) {
      files.set(p, c);
    },
    async stat(p) {
      return { mtime: 1700000000000, isDirectory: dirs.has(p), isFile: files.has(p) };
    },
    async exists(p) {
      return files.has(p) || dirs.has(p);
    },
    async readDir(p) {
      const prefix = p.endsWith('/') ? p : `${p}/`;
      const out: Array<{ name: string; isDirectory: boolean; isFile: boolean }> = [];
      for (const f of files.keys()) {
        if (f.startsWith(prefix)) {
          const rest = f.slice(prefix.length);
          if (!rest.includes('/')) out.push({ name: rest, isDirectory: false, isFile: true });
        }
      }
      return out;
    },
    async mkdir(p) {
      dirs.add(p);
    },
    async rename(o, n) {
      const v = files.get(o);
      if (v !== undefined) {
        files.delete(o);
        files.set(n, v);
      }
    },
    async remove(p) {
      files.delete(p);
    },
  };
}

describe('WorkspaceMenuBar, TrashModal, CommandPalette & WorkspaceSearch', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    window.localStorage.clear();
    useUIStore.getState().resetUILayout();
    (window as any).__WRITING_STUDIO_NATIVE_FS__ = true;
    nativeFileSystemAdapter.setDriver(
      createSimpleMemDriver({
        'Chapter1.md': '# Chapter 1\n\nSilver lantern in the fog.',
        'Notes.md': '# Notes\n\nLantern clue details.',
      }),
    );
    await useWorkspaceStore.getState().openWorkspaceByPath('D:/TestWS');

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    delete (window as any).__WRITING_STUDIO_NATIVE_FS__;
    useWorkspaceStore.getState().closeWorkspace();
  });

  it('renders Google Docs-style MenuBar and opens Trash modal from File menu with countdown', async () => {
    const ch1 = useWorkspaceStore.getState().findNodeByRelativePath('Chapter1.md') as WorkspaceFile;
    await useWorkspaceStore.getState().deleteFile(ch1);

    await act(async () => {
      root.render(
        <>
          <WorkspaceMenuBar />
          <WorkspaceOverlays />
        </>,
      );
    });

    const bar = container.querySelector('[data-testid="workspace-menu-bar"]');
    expect(bar).not.toBeNull();
    expect(bar?.textContent).toContain('File');
    expect(bar?.textContent).toContain('Edit');
    expect(bar?.textContent).toContain('View');
    expect(bar?.textContent).toContain('Insert');
    expect(bar?.textContent).toContain('Format');
    expect(bar?.textContent).toContain('Tools');
    expect(bar?.textContent).toContain('Window');

    const fileTrigger = container.querySelector('[data-testid="menu-trigger-file"]') as HTMLButtonElement;
    await act(async () => {
      fileTrigger.click();
    });

    const dropdown = container.querySelector('[data-testid="menu-dropdown-file"]');
    expect(dropdown?.textContent).toContain('Import Files into Workspace');
    expect(dropdown?.textContent).toContain('Trash (Deleted Items)');

    const trashBtn = Array.from(dropdown!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Trash (Deleted Items)'),
    ) as HTMLButtonElement;
    await act(async () => {
      trashBtn.click();
    });

    const trashModal = container.querySelector('[data-testid="trash-modal"]');
    expect(trashModal).not.toBeNull();
    await vi.waitFor(() => {
      expect(trashModal?.textContent).toContain('Chapter1.md');
    });
    expect(trashModal?.textContent).toContain('30 days');
    const trashId = useWorkspaceStore.getState().trashItems[0].id;
    expect(container.querySelector(`[data-testid="trash-countdown-${trashId}"]`)?.textContent).toContain('d');
  });

  it('opens Quick Open (Ctrl+P) and Command Palette (Ctrl+Shift+P) and opens selected file', async () => {
    await act(async () => {
      root.render(<WorkspaceOverlays />);
    });

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', ctrlKey: true, bubbles: true }));
    });

    const palette = container.querySelector('[data-testid="command-palette-modal"]');
    expect(palette).not.toBeNull();

    const input = container.querySelector('[data-testid="command-palette-input"]') as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
      setter?.call(input, 'Notes');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });

    const fileBtn = container.querySelector('[data-testid="palette-file-Notes.md"]') as HTMLButtonElement;
    expect(fileBtn).not.toBeNull();

    await act(async () => {
      fileBtn.click();
    });

    await vi.waitFor(() => {
      expect(useWorkspaceStore.getState().activeTabPath).toBe('Notes.md');
    });
  });

  it('searches across workspace files in WorkspaceSearchPanel', async () => {
    vi.useFakeTimers();
    try {
      await act(async () => {
        root.render(<WorkspaceSearchPanel />);
      });

      const searchInput = container.querySelector('[data-testid="workspace-search-input"]') as HTMLInputElement;
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
        setter?.call(searchInput, 'lantern');
        searchInput.dispatchEvent(new Event('input', { bubbles: true }));
      });

      await act(async () => {
        await vi.advanceTimersByTimeAsync(250);
      });

      const panel = container.querySelector('[data-testid="workspace-search-panel"]');
      expect(panel?.textContent).toContain('Chapter1.md');
      expect(panel?.textContent).toContain('Notes.md');
      expect(panel?.textContent).toContain('2 matches');
    } finally {
      vi.useRealTimers();
    }
  });
});
