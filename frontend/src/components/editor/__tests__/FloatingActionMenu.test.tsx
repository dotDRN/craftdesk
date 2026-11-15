import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { FloatingActionMenu } from '../FloatingActionMenu';

// @ts-expect-error React act environment configuration
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

describe('FloatingActionMenu Component', () => {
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

  it('renders nothing when position is null', () => {
    act(() => {
      root.render(
        <FloatingActionMenu
          position={null}
          onRewrite={vi.fn()}
          onClose={vi.fn()}
        />,
      );
    });

    expect(container.innerHTML).toBe('');
  });

  it('renders rewrite button when position is provided', () => {
    const onRewrite = vi.fn();
    const onClose = vi.fn();

    act(() => {
      root.render(
        <FloatingActionMenu
          position={{ top: 150, left: 250 }}
          onRewrite={onRewrite}
          onClose={onClose}
        />,
      );
    });

    const button = container.querySelector('button');
    expect(button).not.toBeNull();
    expect(button?.textContent).toContain('Rewrite');

    // Trigger rewrite click
    act(() => {
      button?.click();
    });

    expect(onRewrite).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('renders Fix Grammar button and triggers onSelectOperation with grammar', () => {
    const onSelectOperation = vi.fn();
    const onClose = vi.fn();

    act(() => {
      root.render(
        <FloatingActionMenu
          position={{ top: 150, left: 250 }}
          onSelectOperation={onSelectOperation}
          onClose={onClose}
        />,
      );
    });

    const buttons = Array.from(container.querySelectorAll('button'));
    const grammarBtn = buttons.find((b) => b.textContent?.includes('Fix Grammar'));
    expect(grammarBtn).toBeDefined();

    act(() => {
      grammarBtn?.click();
    });

    expect(onSelectOperation).toHaveBeenCalledWith('grammar');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('opens overflow menu and triggers specialized operations', () => {
    const onSelectOperation = vi.fn();
    const onClose = vi.fn();

    act(() => {
      root.render(
        <FloatingActionMenu
          position={{ top: 150, left: 250 }}
          onSelectOperation={onSelectOperation}
          onClose={onClose}
        />,
      );
    });

    // Overflow button has aria-label="More operations"
    const overflowToggle = container.querySelector('button[aria-label="More operations"]') as HTMLButtonElement;
    expect(overflowToggle).not.toBeNull();

    // Before clicking, overflow menu is closed
    expect(container.querySelector('[role="menu"]')).toBeNull();

    // Click to open overflow menu
    act(() => {
      overflowToggle.click();
    });

    const menu = container.querySelector('[role="menu"]');
    expect(menu).not.toBeNull();
    expect(menu?.textContent).toContain('Improve Description');
    expect(menu?.textContent).toContain('Expand');
    expect(menu?.textContent).toContain('Condense');

    // Click "Improve Description"
    const improveBtn = Array.from(menu!.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Improve Description'),
    );
    expect(improveBtn).toBeDefined();

    act(() => {
      improveBtn?.click();
    });

    expect(onSelectOperation).toHaveBeenCalledWith('improve_description');
    // Overflow should close after selection
    expect(container.querySelector('[role="menu"]')).toBeNull();
  });

  it('dismisses menu when Escape key is pressed', () => {
    const onClose = vi.fn();

    act(() => {
      root.render(
        <FloatingActionMenu
          position={{ top: 100, left: 200 }}
          onRewrite={vi.fn()}
          onClose={onClose}
        />,
      );
    });

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes overflow first on Escape when overflow is open', () => {
    const onClose = vi.fn();

    act(() => {
      root.render(
        <FloatingActionMenu
          position={{ top: 100, left: 200 }}
          onClose={onClose}
        />,
      );
    });

    const overflowToggle = container.querySelector('button[aria-label="More operations"]') as HTMLButtonElement;
    act(() => {
      overflowToggle.click();
    });
    expect(container.querySelector('[role="menu"]')).not.toBeNull();

    // First Escape closes overflow only
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });

    expect(container.querySelector('[role="menu"]')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();

    // Second Escape closes entire menu
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('dismisses menu when clicking outside', () => {
    const onClose = vi.fn();

    act(() => {
      root.render(
        <FloatingActionMenu
          position={{ top: 100, left: 200 }}
          onRewrite={vi.fn()}
          onClose={onClose}
        />,
      );
    });

    // Mousedown on an outside element (e.g. document body)
    act(() => {
      document.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    });

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
