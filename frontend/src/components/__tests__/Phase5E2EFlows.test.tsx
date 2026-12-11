import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import App from '../../App';
import { aiClient } from '../../api/aiClient';
import {
  nativeFileSystemAdapter,
  type NativeDirEntry,
  type NativeFsDriver,
} from '../../core/filesystem/NativeFileSystemAdapter';
import { draftManager } from '../../core/recovery/DraftManager';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { useUIStore } from '../../stores/useUIStore';
import { useChatStore } from '../../stores/useChatStore';
import { useContextStore } from '../../stores/useContextStore';
import { useProposalStore } from '../../stores/useProposalStore';
import { useAIPermissionsStore } from '../../stores/useAIPermissionsStore';
import { useAIAgentStore } from '../../stores/useAIAgentStore';

// @ts-expect-error React act environment configuration
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

interface MemFs {
  dirs: Set<string>;
  files: Map<string, { content: string; mtime: number }>;
  pickedDir: string | null;
}

function normPath(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/+$/, '');
}

function setReactInputValue(el: HTMLInputElement, value: string) {
  const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  valueSetter?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

function createMemoryDriver(state: MemFs): NativeFsDriver {
  return {
    pickDirectory: vi.fn(async () => state.pickedDir),
    pickFiles: vi.fn(async () => []),
    pickSaveFile: vi.fn(async () => null),
    readTextFile: vi.fn(async (path: string) => {
      const entry = state.files.get(normPath(path));
      if (!entry) throw new Error(`File not found: ${path}`);
      return entry.content;
    }),
    readBinaryFile: vi.fn(async () => new Uint8Array()),
    writeTextFile: vi.fn(async (path: string, content: string) => {
      const clean = normPath(path);
      const parent = clean.slice(0, clean.lastIndexOf('/'));
      if (parent) state.dirs.add(parent);
      const prev = state.files.get(clean);
      state.files.set(clean, { content, mtime: (prev?.mtime ?? 1000) + 10 });
    }),
    writeBinaryFile: vi.fn(async () => {}),
    stat: vi.fn(async (path: string) => {
      const clean = normPath(path);
      const isDir = state.dirs.has(clean);
      const entry = state.files.get(clean);
      return {
        mtime: entry?.mtime ?? 1000,
        size: entry?.content.length ?? 0,
        isDirectory: isDir,
        isFile: !isDir,
      };
    }),
    exists: vi.fn(async (path: string) => {
      const clean = normPath(path);
      return state.dirs.has(clean) || state.files.has(clean);
    }),
    readDir: vi.fn(async (path: string): Promise<NativeDirEntry[]> => {
      const clean = normPath(path);
      const prefix = `${clean}/`;
      const entries = new Map<string, NativeDirEntry>();
      for (const d of state.dirs) {
        if (!d.startsWith(prefix)) continue;
        const rest = d.slice(prefix.length);
        if (!rest || rest.includes('/')) continue;
        entries.set(rest, { name: rest, isDirectory: true, isFile: false });
      }
      for (const f of state.files.keys()) {
        if (!f.startsWith(prefix)) continue;
        const rest = f.slice(prefix.length);
        if (!rest || rest.includes('/')) continue;
        entries.set(rest, { name: rest, isDirectory: false, isFile: true });
      }
      return Array.from(entries.values());
    }),
    mkdir: vi.fn(async (path: string) => {
      state.dirs.add(normPath(path));
    }),
    rename: vi.fn(async () => {}),
    remove: vi.fn(async (path: string) => {
      const clean = normPath(path);
      state.files.delete(clean);
      state.dirs.delete(clean);
    }),
  };
}

describe('Phase 5: Live-Flow E2E (Home -> Create Project -> Workspace -> Palette -> Proposal -> Settings)', () => {
  let container: HTMLDivElement;
  let root: Root;
  let memFs: MemFs;

  beforeAll(async () => {
    await Promise.all([
      import('../EditorWorkspace'),
      import('../chat/ChatContainer'),
      import('../chat/ChatSidebar'),
      import('../WorkspaceMenuBar'),
      import('../WorkspaceOverlays'),
      import('../proposal/ProposalPanel'),
      import('../settings/SettingsView'),
    ]);
  });

  beforeEach(() => {
    localStorage.clear();
    Element.prototype.scrollIntoView = vi.fn();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    memFs = {
      dirs: new Set(['D:/Novels']),
      files: new Map(),
      pickedDir: 'D:/Novels',
    };

    const driver = createMemoryDriver(memFs);
    nativeFileSystemAdapter.setDriver(driver);
    (window as unknown as Record<string, unknown>).__WRITING_STUDIO_NATIVE_FS__ = driver;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = (init?.method || 'GET').toUpperCase();

      if (url.endsWith('/health')) {
        return new Response(JSON.stringify({ status: 'ok', version: '0.1.0', environment: 'testing' }), { status: 200 });
      }
      if (url.includes('/api/providers/catalog')) {
        return new Response(JSON.stringify({ presets: [] }), { status: 200 });
      }
      if (url.includes('/api/providers/quota-status')) {
        return new Response(JSON.stringify({ providers: {} }), { status: 200 });
      }
      if (url.includes('/api/providers')) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (url.includes('/api/settings')) {
        return new Response(
          JSON.stringify({
            settings: {
              chunk_target_tokens: 350,
              chunk_max_tokens: 500,
              retrieval_default_top_k: 8,
              cross_thread_memory_enabled: true,
              cross_thread_max_age_days: 30,
              default_model_context_window: 12288,
              web_search_max_results: 4,
              token_safety_margin: 1.15,
              stream_idle_timeout_sec: 30,
              default_temperature: 0.7,
            },
            defaults: {},
            bounds: {},
          }),
          { status: 200 },
        );
      }
      if (url.includes('/api/storage/overview')) {
        return new Response(
          JSON.stringify({
            database: { db_bytes: 4096, wal_bytes: 0, shm_bytes: 0, total_bytes: 4096, is_in_memory: false },
            global_counts: { projects: 1, conversations: 0, messages: 0, memories: 0, pins: 0, documents: 1, chunks: 1, usage_logs: 0, providers: 0 },
            projects: [],
          }),
          { status: 200 },
        );
      }
      if ((url.endsWith('/api/projects/resolve') || url.endsWith('/api/projects/open')) && method === 'POST') {
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        return new Response(
          JSON.stringify({
            id: 'proj-e2e-1',
            name: body.name || 'Starfall',
            root_folder_name: body.root_folder_name || 'Starfall',
            workspace_path: body.workspace_path || 'D:/Novels/Starfall',
            system_instructions: '',
            created_at: 1000,
            updated_at: 1000,
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/api/projects') && method === 'GET') {
        return new Response(JSON.stringify({ projects: [] }), { status: 200 });
      }
      if (url.includes('/index/check')) {
        return new Response(JSON.stringify({ stale_or_missing_paths: [], deleted_paths: [], up_to_date_count: 0 }), { status: 200 });
      }
      if (url.includes('/index/sync-document')) {
        return new Response(JSON.stringify({ changed: true, document_id: 'doc-1' }), { status: 200 });
      }
      if (url.includes('/memories')) {
        return new Response(JSON.stringify({ memories: [] }), { status: 200 });
      }
      if (url.includes('/pins')) {
        return new Response(JSON.stringify({ pins: [] }), { status: 200 });
      }
      if (url.includes('/conversations')) {
        return new Response(JSON.stringify({ conversations: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    useWorkspaceStore.setState({
      rootFolder: null,
      rootHandle: null,
      rootPath: null,
      activeProjectId: null,
      recentProjects: [],
      openTabs: [],
      activeTabPath: null,
      loading: false,
      error: null,
      pendingDraftRecovery: null,
      pendingConflict: null,
    });
    useUIStore.setState({
      activeDestination: 'home',
      isContextPopoverOpen: false,
      isLeftSidebarOpen: true,
      isCommandPaletteOpen: false,
    });
    useChatStore.getState().switchProject(null);
    useContextStore.getState().resetLocalContext();
    useProposalStore.getState().reset();
    useAIPermissionsStore.getState().switchProject(null);
    useAIAgentStore.setState({
      status: 'idle',
      runId: null,
      steps: [],
      activeEditSession: null,
      pendingConfirmations: [],
      isDiffModalOpen: false,
      undoNotice: null,
    });
    draftManager.setProjectScope(null);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
    delete (window as unknown as Record<string, unknown>).__WRITING_STUDIO_NATIVE_FS__;
  });

  it('completes Home -> Create Project -> Command Palette -> Proposal Diff -> Settings -> Workspace flow', async () => {
    await act(async () => {
      root.render(<App />);
    });

    // 1. Home Screen renders -> open New Project modal -> create Starfall project
    await vi.waitFor(() => {
      expect(container.querySelector('[data-testid="home-new-project-btn"]')).not.toBeNull();
    });

    act(() => {
      (container.querySelector('[data-testid="home-new-project-btn"]') as HTMLButtonElement).click();
    });

    const nameInput = container.querySelector('[data-testid="new-project-name-input"]') as HTMLInputElement;
    act(() => {
      setReactInputValue(nameInput, 'Starfall');
    });

    await act(async () => {
      (container.querySelector('[data-testid="choose-project-location-btn"]') as HTMLButtonElement).click();
    });

    await vi.waitFor(() => {
      expect(
        container.querySelector('[data-testid="new-project-location-display"]')?.textContent,
      ).toContain('D:/Novels');
    });

    await act(async () => {
      (container.querySelector('[data-testid="create-project-submit-btn"]') as HTMLButtonElement).click();
    });

    await vi.waitFor(
      () => {
        expect(useWorkspaceStore.getState().rootFolder?.name).toBe('Starfall');
        expect(useUIStore.getState().activeDestination).toBe('workspace');
        expect(container.querySelector('[data-testid="file-row-Chapter 1.md"]')).not.toBeNull();
      },
      { timeout: 6000 },
    );

    const chapterRow = container.querySelector('[data-testid="file-row-Chapter 1.md"]') as HTMLElement;
    await act(async () => {
      chapterRow.click();
    });

    await vi.waitFor(
      () => {
        expect(useWorkspaceStore.getState().activeTabPath).toBe('Chapter 1.md');
        expect(container.querySelector('[data-testid="paper-sheet"]')).not.toBeNull();
      },
      { timeout: 6000 },
    );

    // 2. Open Command Palette -> filter commands -> close with Escape
    await act(async () => {
      useUIStore.getState().openCommandPalette('commands');
    });
    await vi.waitFor(() => {
      expect(container.querySelector('[data-testid="command-palette-modal"]')).not.toBeNull();
    });

    const paletteInput = container.querySelector('[data-testid="command-palette-input"]') as HTMLInputElement;
    act(() => {
      setReactInputValue(paletteInput, '>focus');
    });
    expect(container.querySelector('[data-testid="command-palette-modal"]')?.textContent?.toLowerCase()).toContain('focus');

    act(() => {
      paletteInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(useUIStore.getState().isCommandPaletteOpen).toBe(false);

    // 3. Open ProposalPanel with streamed diff -> reject cleanly
    vi.spyOn(aiClient, 'streamRewrite').mockImplementation(async (_req, callbacks) => {
      const proposed = 'The silver lantern flickered in the corridor.';
      callbacks.onStart?.();
      callbacks.onToken?.(proposed);
      callbacks.onDone?.(proposed);
    });

    await act(async () => {
      useProposalStore.getState().setSnapshot({
        id: 'snap-e2e',
        originalText: 'The lantern flickered.',
        nodeKeys: ['n1'],
        startOffset: 0,
        endOffset: 22,
        contextBefore: '',
        contextAfter: '',
        bufferVersion: 1,
        timestamp: 1000,
      });
    });

    await vi.waitFor(() => {
      expect(container.textContent).toContain('AI Proposal Review');
      expect(container.textContent).toContain('silver');
    });

    const rejectBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Reject'),
    );
    expect(rejectBtn).toBeDefined();
    act(() => {
      rejectBtn?.click();
    });
    expect(useProposalStore.getState().isPanelOpen).toBe(false);

    // 4. Navigate to Settings -> verify Settings renders -> return to Workspace
    await act(async () => {
      (container.querySelector('[data-testid="nav-settings-btn"]') as HTMLButtonElement).click();
    });
    await vi.waitFor(() => {
      expect(container.querySelector('[data-testid="destination-settings"]')).not.toBeNull();
      expect(container.textContent).toContain('Appearance');
    });

    act(() => {
      (container.querySelector('[data-testid="nav-workspace-btn"]') as HTMLButtonElement).click();
    });
    expect(useUIStore.getState().activeDestination).toBe('workspace');
    expect(useWorkspaceStore.getState().activeTabPath).toBe('Chapter 1.md');
    expect(container.querySelector('[data-testid="paper-sheet"]')).not.toBeNull();
  }, 15000);
});
