import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { Sidebar } from '../Sidebar';
import { useWorkspaceStore, type WorkspaceFolder } from '../../stores/useWorkspaceStore';
import { useUIStore } from '../../stores/useUIStore';
import { useFileClipboardStore } from '../../stores/useFileClipboardStore';
import { useToastStore } from '../../stores/useToastStore';

// @ts-expect-error React act environment configuration
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function setInputValue(el: HTMLInputElement, val: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
  setter?.call(el, val);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('VS Code Sidebar File Explorer', () => {
  let container: HTMLDivElement;
  let root: Root;

  const mockCreateFile = vi.fn().mockResolvedValue(undefined);
  const mockCreateFolder = vi.fn().mockResolvedValue(undefined);
  const mockRenameFile = vi.fn().mockResolvedValue(undefined);
  const mockMoveFile = vi.fn().mockResolvedValue('Chapters/Notes.md');
  const mockDuplicateFile = vi.fn().mockResolvedValue('Notes copy.md');
  const mockDeleteFile = vi.fn().mockResolvedValue(undefined);

  const mockChaptersFolder: WorkspaceFolder = {
    path: 'Chapters',
    name: 'Chapters',
    handle: {} as any,
    parentHandle: {} as any,
    children: [
      {
        path: 'Chapters/Ch1.md',
        name: 'Ch1.md',
        handle: {} as any,
        parentHandle: {} as any,
        isDirty: false,
      },
    ],
  };

  const mockRootFolder: WorkspaceFolder = {
    path: '',
    name: 'test-workspace',
    handle: {} as any,
    parentHandle: undefined,
    children: [
      mockChaptersFolder,
      {
        path: 'Notes.md',
        name: 'Notes.md',
        handle: {} as any,
        parentHandle: {} as any,
        isDirty: false,
      },
    ],
  };

  beforeEach(() => {
    window.localStorage.clear();
    useUIStore.getState().resetUILayout();
    useFileClipboardStore.getState().clearClipboard();
    useToastStore.getState().clearToasts();

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    vi.clearAllMocks();
    useWorkspaceStore.setState({
      rootFolder: mockRootFolder,
      rootHandle: {} as any,
      openTabs: [],
      activeTabPath: null,
      selectedNodePath: '',
      expandedFolders: [],
      trashItems: [],
      loading: false,
      error: null,
      createFile: mockCreateFile,
      createFolder: mockCreateFolder,
      renameFile: mockRenameFile,
      moveFile: mockMoveFile,
      duplicateFile: mockDuplicateFile,
      deleteFile: mockDeleteFile,
    });
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it('creates a new file inline at workspace root and closes on Escape', async () => {
    await act(async () => {
      root.render(<Sidebar />);
    });

    const newFileBtn = container.querySelector('button[title="New File"]') as HTMLButtonElement;
    expect(newFileBtn).not.toBeNull();

    await act(async () => {
      newFileBtn.click();
    });

    const inlineWrap = container.querySelector('[data-testid="inline-tree-input-newFile"]');
    expect(inlineWrap).not.toBeNull();

    const input = inlineWrap?.querySelector('input') as HTMLInputElement;
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });

    expect(container.querySelector('[data-testid="inline-tree-input-newFile"]')).toBeNull();

    // Now open again and submit Chapter1
    await act(async () => {
      newFileBtn.click();
    });
    const input2 = container.querySelector('[data-testid="inline-tree-input-newFile"] input') as HTMLInputElement;
    await act(async () => {
      setInputValue(input2, 'Chapter1');
    });
    await act(async () => {
      input2.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });

    expect(mockCreateFile).toHaveBeenCalledWith(mockRootFolder, 'Chapter1.md');
    expect(container.querySelector('[data-testid="inline-tree-input-newFile"]')).toBeNull();
  });

  it('creates a new file inside the selected folder when folder is clicked first', async () => {
    await act(async () => {
      root.render(<Sidebar />);
    });

    const chaptersRow = container.querySelector('[data-testid="folder-row-Chapters"]') as HTMLElement;
    expect(chaptersRow).not.toBeNull();

    await act(async () => {
      chaptersRow.click();
    });
    expect(useWorkspaceStore.getState().selectedNodePath).toBe('Chapters');

    const newFileBtn = container.querySelector('button[title="New File"]') as HTMLButtonElement;
    await act(async () => {
      newFileBtn.click();
    });

    const input = container.querySelector('[data-testid="inline-tree-input-newFile"] input') as HTMLInputElement;
    expect(input).not.toBeNull();

    await act(async () => {
      setInputValue(input, 'Scene2');
    });
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });

    expect(mockCreateFile).toHaveBeenCalledWith(mockChaptersFolder, 'Scene2.md');
  });

  it('shows inline validation error for duplicate filename and allows Escape cancel', async () => {
    await act(async () => {
      root.render(<Sidebar />);
    });

    const newFileBtn = container.querySelector('button[title="New File"]') as HTMLButtonElement;
    await act(async () => {
      newFileBtn.click();
    });

    const input = container.querySelector('[data-testid="inline-tree-input-newFile"] input') as HTMLInputElement;
    await act(async () => {
      setInputValue(input, 'Notes.md');
    });

    const errBox = container.querySelector('[data-testid="inline-tree-error"]');
    expect(errBox?.textContent).toContain('already exists');

    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(container.querySelector('[data-testid="inline-tree-input-newFile"]')).toBeNull();
    expect(mockCreateFile).not.toHaveBeenCalled();
  });

  it('renders rich right-click context menu for files and supports Cut/Copy/Duplicate/Rename', async () => {
    await act(async () => {
      root.render(<Sidebar />);
    });

    const fileRow = container.querySelector('[data-testid="file-row-Notes.md"]') as HTMLElement;
    await act(async () => {
      fileRow.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 50, clientY: 50 }));
    });

    const menu = container.querySelector('[data-testid="sidebar-context-menu"]');
    expect(menu).not.toBeNull();
    expect(menu?.textContent).toContain('Cut');
    expect(menu?.textContent).toContain('Copy');
    expect(menu?.textContent).toContain('Duplicate');
    expect(menu?.textContent).toContain('Convert Format');
    expect(menu?.textContent).toContain('Download');
    expect(menu?.textContent).toContain('Export As');
    expect(menu?.textContent).toContain('Move to Trash');

    const dupBtn = Array.from(menu!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Duplicate'),
    ) as HTMLButtonElement;
    await act(async () => {
      dupBtn.click();
    });
    expect(mockDuplicateFile).toHaveBeenCalledTimes(1);
  });

  it('supports inline rename via F2 when a file is selected', async () => {
    await act(async () => {
      root.render(<Sidebar />);
    });

    const fileRow = container.querySelector('[data-testid="file-row-Notes.md"]') as HTMLElement;
    await act(async () => {
      fileRow.click();
    });

    const tree = container.querySelector('[data-testid="sidebar-file-tree"]') as HTMLElement;
    await act(async () => {
      tree.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true }));
    });

    const renameInput = container.querySelector('[data-testid="inline-tree-input-renameFile"] input') as HTMLInputElement;
    expect(renameInput).not.toBeNull();
    expect(renameInput.value).toBe('Notes.md');

    await act(async () => {
      setInputValue(renameInput, 'WorldNotes');
    });
    await act(async () => {
      renameInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });

    expect(mockRenameFile).toHaveBeenCalledWith(expect.objectContaining({ path: 'Notes.md' }), 'WorldNotes.md');
  });

  it('moves a file via pointer drag and drop onto a folder row', async () => {
    await act(async () => {
      root.render(<Sidebar />);
    });

    const fileRow = container.querySelector('[data-testid="file-row-Notes.md"]') as HTMLElement;
    const folderRow = container.querySelector('[data-testid="folder-row-Chapters"]') as HTMLElement;

    const origElementFromPoint = document.elementFromPoint;
    document.elementFromPoint = vi.fn().mockReturnValue(folderRow);

    try {
      await act(async () => {
        fileRow.dispatchEvent(
          new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 20, clientY: 80 }),
        );
      });
      await act(async () => {
        window.dispatchEvent(
          new PointerEvent('pointermove', { bubbles: true, clientX: 20, clientY: 45 }),
        );
      });

      expect(container.querySelector('[data-testid="sidebar-drag-ghost"]')).not.toBeNull();

      await act(async () => {
        window.dispatchEvent(
          new PointerEvent('pointerup', { bubbles: true, clientX: 20, clientY: 45 }),
        );
      });

      expect(mockMoveFile).toHaveBeenCalledWith(
        expect.objectContaining({ path: 'Notes.md' }),
        'Chapters',
      );
    } finally {
      document.elementFromPoint = origElementFromPoint;
    }
  });
});
