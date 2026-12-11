import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { SettingsView } from '../SettingsView';
import { TrashModal } from '../../dialogs/TrashModal';
import { useUIStore } from '../../../stores/useUIStore';
import { useSettingsStore } from '../../../stores/useSettingsStore';
import { useThemeStore } from '../../../stores/useThemeStore';
import { useWorkspaceStore } from '../../../stores/useWorkspaceStore';
import { apiClient } from '../../../api/client';
import { trashManager, DAY_MS } from '../../../core/filesystem/TrashManager';

// @ts-expect-error React act environment configuration
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function setReactInputValue(input: HTMLInputElement, value: string): void {
  const nativeSetter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    'value',
  )?.set;
  nativeSetter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('Settings Sidebar, Live Scaling, Trash Expiry Confirmation, and Engine Settings', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage?.clear();
    useThemeStore.setState({ theme: 'light' });
    useSettingsStore.getState().resetAll();
    useSettingsStore.setState({
      backendSettings: null,
      backendDefaults: null,
      backendBounds: null,
      backendLoading: false,
      backendSaving: false,
      backendError: null,
    });
    useUIStore.getState().resetUILayout();
    useWorkspaceStore.setState({
      rootPath: null,
      rootHandle: null,
      rootFolder: null,
      trashItems: [],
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
    document.documentElement.style.fontSize = '';
    document.documentElement.removeAttribute('data-density');
    document.documentElement.removeAttribute('data-reduced-motion');
  });

  it('renders left sidebar categories, filters via search, and switches sections', async () => {
    await act(async () => {
      root.render(<SettingsView />);
    });

    expect(container.querySelector('[data-testid="settings-sidebar"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="settings-tab-general"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="settings-tab-appearance"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="settings-tab-editor"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="settings-tab-layout"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="settings-tab-files"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="settings-tab-ai"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="settings-tab-providers"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="settings-tab-permissions"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="settings-tab-engine"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="settings-tab-storage"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="settings-tab-backup"]')).not.toBeNull();

    // Filter sidebar by "retention"
    const searchInput = container.querySelector(
      '[data-testid="settings-search-input"]',
    ) as HTMLInputElement;
    await act(async () => {
      setReactInputValue(searchInput, 'retention');
    });

    expect(container.querySelector('[data-testid="settings-tab-files"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="settings-tab-editor"]')).toBeNull();

    await act(async () => {
      (container.querySelector('[data-testid="settings-tab-files"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="files-settings-section"]')).not.toBeNull();
  });

  it('updates root UI scale immediately from Appearance preset buttons', async () => {
    await act(async () => {
      root.render(<SettingsView />);
    });

    const preset125 = container.querySelector(
      '[data-testid="ui-scale-preset-125"]',
    ) as HTMLButtonElement;
    expect(preset125).not.toBeNull();

    await act(async () => {
      preset125.click();
    });

    expect(useSettingsStore.getState().appearance.uiScale).toBe(125);
    expect(document.documentElement.style.fontSize).toBe('20px');
  });

  it('shows Purge Expired Now confirmation or Restore Expired when lowering trash retention — never silently deletes', async () => {
    const now = Date.now();
    const expiredCandidate = {
      id: 'trash-old-1',
      trashName: 'trash-old-1_OldNote.md',
      originalPath: 'OldNote.md',
      name: 'OldNote.md',
      kind: 'file' as const,
      deletedAt: now - 10 * DAY_MS,
      expiresAt: now + 20 * DAY_MS,
    };

    const purgeSpy = vi
      .spyOn(trashManager, 'purgeExpiredTrash')
      .mockResolvedValue({ purgedCount: 1, remaining: [] });
    const listSpy = vi
      .spyOn(trashManager, 'listTrashItems')
      .mockResolvedValue([expiredCandidate]);
    const refreshWsSpy = vi
      .spyOn(useWorkspaceStore.getState(), 'refreshWorkspace')
      .mockResolvedValue();

    useWorkspaceStore.setState({
      rootPath: '/fake/project',
      rootFolder: { path: '', name: 'project', children: [] } as any,
      trashItems: [expiredCandidate],
    });

    useUIStore.getState().setSettingsTab('files');
    await act(async () => {
      root.render(<SettingsView />);
    });

    // At 30 days default, 10-day-old item is NOT expired
    expect(container.querySelector('[data-testid="settings-trash-expired-banner"]')).toBeNull();

    // User lowers retention to 7 days -> item is now expired, MUST NOT purge automatically
    const retentionPreset7 = container.querySelector(
      '[data-testid="trash-retention-preset-7"]',
    ) as HTMLButtonElement;
    await act(async () => {
      retentionPreset7.click();
    });

    expect(purgeSpy).not.toHaveBeenCalled();
    const banner = container.querySelector('[data-testid="settings-trash-expired-banner"]');
    expect(banner).not.toBeNull();
    expect(banner?.textContent).toContain('1 item in Trash exceeds 7-day retention');

    // Click Purge Expired Now -> shows confirmation step first
    await act(async () => {
      (container.querySelector('[data-testid="settings-purge-expired-btn"]') as HTMLButtonElement).click();
    });
    expect(purgeSpy).not.toHaveBeenCalled();

    const confirmBtn = container.querySelector(
      '[data-testid="settings-confirm-purge-expired-btn"]',
    ) as HTMLButtonElement;
    expect(confirmBtn).not.toBeNull();

    await act(async () => {
      confirmBtn.click();
    });
    expect(purgeSpy).toHaveBeenCalledTimes(1);

    // Also verify TrashModal renders Expired banner with Restore & Purge buttons
    listSpy.mockResolvedValue([expiredCandidate]);
    useWorkspaceStore.setState({ trashItems: [expiredCandidate] });
    await act(async () => {
      root.render(<TrashModal isOpen={true} onClose={() => {}} />);
    });
    expect(container.querySelector('[data-testid="trash-expired-banner"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="trash-restore-expired-btn"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="trash-purge-expired-btn"]')).not.toBeNull();
    expect(refreshWsSpy).not.toHaveBeenCalled();
  });

  it('fetches and saves backend defaults in Engine & Retrieval section', async () => {
    const initialBackend = {
      chunk_target_tokens: 350,
      chunk_max_tokens: 500,
      default_model_context_window: 12288,
      retrieval_default_top_k: 8,
      web_search_max_results: 4,
      token_safety_margin: 1.15,
      stream_idle_timeout_sec: 30,
      default_temperature: 0.7,
    };

    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue({
      settings: initialBackend,
      defaults: initialBackend,
      bounds: {},
    });
    const putSpy = vi.spyOn(apiClient, 'put').mockResolvedValue({
      settings: { ...initialBackend, web_search_max_results: 6 },
      defaults: initialBackend,
      bounds: {},
    });

    useUIStore.getState().setSettingsTab('engine');
    await act(async () => {
      root.render(<SettingsView />);
    });

    expect(getSpy).toHaveBeenCalledWith('/settings');
    const webInput = container.querySelector(
      '[data-testid="input-engine-web-results"]',
    ) as HTMLInputElement;
    expect(webInput).not.toBeNull();

    await act(async () => {
      setReactInputValue(webInput, '6');
    });

    const saveBtn = container.querySelector(
      '[data-testid="save-engine-settings-btn"]',
    ) as HTMLButtonElement;
    await act(async () => {
      saveBtn.click();
    });

    expect(putSpy).toHaveBeenCalledWith(
      '/settings',
      expect.objectContaining({ web_search_max_results: 6 }),
    );
  });
});
