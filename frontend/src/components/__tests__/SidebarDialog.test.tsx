import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { Sidebar } from '../Sidebar';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';

// @ts-expect-error React act environment configuration
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

describe('Sidebar Dialog Component', () => {
  let container: HTMLDivElement;
  let root: Root;

  const mockCreateFile = vi.fn().mockResolvedValue(undefined);
  const mockRootFolder = {
    path: '',
    name: 'test-workspace',
    handle: {} as any,
    parentHandle: undefined,
    children: [],
  };

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    vi.clearAllMocks();
    useWorkspaceStore.setState({
      rootFolder: mockRootFolder,
      rootHandle: {} as any,
      openTabs: [],
      activeTabPath: null,
      loading: false,
      error: null,
      createFile: mockCreateFile,
    });
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it('opens new file dialog and cancels it with Cancel button', async () => {
    await act(async () => {
      root.render(<Sidebar />);
    });

    const newFileBtn = container.querySelector('button[title="New File"]') as HTMLButtonElement;
    expect(newFileBtn).not.toBeNull();

    await act(async () => {
      newFileBtn.click();
    });

    // Dialog should be visible
    expect(container.textContent).toContain('Create New File');

    const cancelBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Cancel'
    );
    expect(cancelBtn).toBeDefined();

    await act(async () => {
      cancelBtn?.click();
    });

    // Dialog should now be closed
    expect(container.textContent).not.toContain('Create New File');
  });

  it('closes new file dialog when Escape is pressed', async () => {
    await act(async () => {
      root.render(<Sidebar />);
    });

    const newFileBtn = container.querySelector('button[title="New File"]') as HTMLButtonElement;
    await act(async () => {
      newFileBtn.click();
    });

    expect(container.textContent).toContain('Create New File');

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });

    expect(container.textContent).not.toContain('Create New File');
  });

  it('submits new file and closes the popup upon success', async () => {
    await act(async () => {
      root.render(<Sidebar />);
    });

    const newFileBtn = container.querySelector('button[title="New File"]') as HTMLButtonElement;
    await act(async () => {
      newFileBtn.click();
    });

    const input = container.querySelector('input[placeholder="Name..."]') as HTMLInputElement;
    expect(input).not.toBeNull();

    const setInputValue = (el: HTMLInputElement, val: string) => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
      setter?.call(el, val);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };

    await act(async () => {
      setInputValue(input, 'Chapter1');
    });

    const form = container.querySelector('form') as HTMLFormElement;
    expect(form).not.toBeNull();

    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(mockCreateFile).toHaveBeenCalledWith(mockRootFolder, 'Chapter1.md');
    // Popup should be closed
    expect(container.textContent).not.toContain('Create New File');
  });

  it('displays error and keeps dialog open if creation fails, but allows cancel', async () => {
    mockCreateFile.mockRejectedValueOnce(new Error('A file with this name already exists.'));

    await act(async () => {
      root.render(<Sidebar />);
    });

    const newFileBtn = container.querySelector('button[title="New File"]') as HTMLButtonElement;
    await act(async () => {
      newFileBtn.click();
    });

    const input = container.querySelector('input[placeholder="Name..."]') as HTMLInputElement;
    const setInputValue = (el: HTMLInputElement, val: string) => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
      setter?.call(el, val);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };

    await act(async () => {
      setInputValue(input, 'ExistingFile');
    });

    const form = container.querySelector('form') as HTMLFormElement;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    // Error is displayed
    expect(container.textContent).toContain('A file with this name already exists.');

    // Cancel still works
    const cancelBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Cancel'
    );
    await act(async () => {
      cancelBtn?.click();
    });

    expect(container.textContent).not.toContain('Create New File');
  });
});
