import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { BrowserNotice } from '../BrowserNotice';

// @ts-expect-error React act environment configuration
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

describe('BrowserNotice Component', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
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

  it('renders compatibility warning when showDirectoryPicker is not supported', () => {
    // Ensure showDirectoryPicker is absent
    // @ts-expect-error deleting property for test
    delete window.showDirectoryPicker;

    act(() => {
      root.render(<BrowserNotice />);
    });

    const notice = container.querySelector('[data-testid="browser-compatibility-notice"]');
    expect(notice).not.toBeNull();
    expect(notice?.textContent).toContain('Browser Compatibility Notice');
    expect(notice?.textContent).toContain('File System Access API');
  });

  it('renders nothing when showDirectoryPicker is supported', () => {
    // Mock showDirectoryPicker as present
    // @ts-expect-error mocking property for test
    window.showDirectoryPicker = () => Promise.resolve({} as FileSystemDirectoryHandle);

    try {
      act(() => {
        root.render(<BrowserNotice />);
      });

      const notice = container.querySelector('[data-testid="browser-compatibility-notice"]');
      expect(notice).toBeNull();
      expect(container.innerHTML).toBe('');
    } finally {
      // @ts-expect-error cleanup property after test
      delete window.showDirectoryPicker;
    }
  });
});
