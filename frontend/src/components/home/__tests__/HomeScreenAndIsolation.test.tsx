import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import App from '../../../App';
import { EditorWorkspace } from '../../EditorWorkspace';
import { useWorkspaceStore } from '../../../stores/useWorkspaceStore';
import { useUIStore } from '../../../stores/useUIStore';
import { useChatStore } from '../../../stores/useChatStore';
import { useContextStore } from '../../../stores/useContextStore';
import { useAIPermissionsStore } from '../../../stores/useAIPermissionsStore';
import { useAIAgentStore } from '../../../stores/useAIAgentStore';
import { draftManager } from '../../../core/recovery/DraftManager';
import {
  nativeFileSystemAdapter,
  type NativeDirEntry,
  type NativeFsDriver,
} from '../../../core/filesystem/NativeFileSystemAdapter';

// @ts-expect-error React act environment configuration
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

interface MemoryFsState {
  dirs: Set<string>;
  files: Map<string, string>;
  pickedDir: string | null;
}

function normalizeTestPath(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/+$/, '');
}

function setReactInputValue(el: HTMLInputElement, value: string) {
  const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  valueSetter?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

function createMemoryNativeDriver(state: MemoryFsState): NativeFsDriver {
  return {
    pickDirectory: vi.fn(async () => state.pickedDir),
    pickFiles: vi.fn(async () => []),
    pickSaveFile: vi.fn(async () => null),
    readTextFile: vi.fn(async (path: string) => {
      const norm = normalizeTestPath(path);
      const val = state.files.get(norm);
      if (val === undefined) throw new Error(`File not found: ${norm}`);
      return val;
    }),
    readBinaryFile: vi.fn(async () => new Uint8Array()),
    writeTextFile: vi.fn(async (path: string, content: string) => {
      const norm = normalizeTestPath(path);
      const parent = norm.slice(0, norm.lastIndexOf('/'));
      if (parent) state.dirs.add(parent);
      state.files.set(norm, content);
    }),
    writeBinaryFile: vi.fn(async () => {}),
    stat: vi.fn(async (path: string) => {
      const norm = normalizeTestPath(path);
      const isDir = state.dirs.has(norm);
      return {
        mtime: Date.now(),
        size: state.files.get(norm)?.length ?? 0,
        isDirectory: isDir,
        isFile: !isDir,
      };
    }),
    exists: vi.fn(async (path: string) => {
      const norm = normalizeTestPath(path);
      return state.dirs.has(norm) || state.files.has(norm);
    }),
    readDir: vi.fn(async (path: string): Promise<NativeDirEntry[]> => {
      const norm = normalizeTestPath(path);
      const prefix = `${norm}/`;
      const childrenMap = new Map<string, NativeDirEntry>();

      for (const d of state.dirs) {
        if (!d.startsWith(prefix)) continue;
        const rest = d.slice(prefix.length);
        if (!rest || rest.includes('/')) continue;
        childrenMap.set(rest, { name: rest, isDirectory: true, isFile: false });
      }
      for (const f of state.files.keys()) {
        if (!f.startsWith(prefix)) continue;
        const rest = f.slice(prefix.length);
        if (!rest || rest.includes('/')) continue;
        childrenMap.set(rest, { name: rest, isDirectory: false, isFile: true });
      }
      return Array.from(childrenMap.values());
    }),
    mkdir: vi.fn(async (path: string) => {
      const norm = normalizeTestPath(path);
      state.dirs.add(norm);
    }),
    rename: vi.fn(async () => {}),
    remove: vi.fn(async (path: string) => {
      const norm = normalizeTestPath(path);
      state.files.delete(norm);
      state.dirs.delete(norm);
    }),
  };
}

describe('Home Screen, Project Creation, Isolation & Bottom Dock', () => {
  let container: HTMLDivElement;
  let root: Root;
  let memFs: MemoryFsState;
  const projectIdsByPath = new Map<string, string>();
  const serverConversations = new Map<string, any[]>();
  const serverPins = new Map<string, string[]>();

  beforeEach(() => {
    localStorage.clear();
    projectIdsByPath.clear();
    serverConversations.clear();
    serverPins.clear();

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    memFs = {
      dirs: new Set(['C:/Books', 'C:/Books/Alpha', 'C:/Books/Beta']),
      files: new Map([
        ['C:/Books/Alpha/ch1.md', '# Alpha Chapter 1\nHello Alpha'],
        ['C:/Books/Beta/ch1.md', '# Beta Chapter 1\nHello Beta'],
      ]),
      pickedDir: 'C:/Books',
    };

    const driver = createMemoryNativeDriver(memFs);
    nativeFileSystemAdapter.setDriver(driver);
    (window as unknown as Record<string, unknown>).__WRITING_STUDIO_NATIVE_FS__ = driver;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = (init?.method || 'GET').toUpperCase();

      if (url.endsWith('/health')) {
        return new Response(JSON.stringify({ status: 'ok' }), { status: 200 });
      }
      if (url.includes('/api/ai/providers')) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (url.endsWith('/api/projects') && method === 'GET') {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (url.endsWith('/api/projects/open') && method === 'POST') {
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        const key = normalizeTestPath(body.workspace_path || body.name || 'default');
        let id = projectIdsByPath.get(key);
        if (!id) {
          id = `proj-${projectIdsByPath.size + 1}`;
          projectIdsByPath.set(key, id);
          serverConversations.set(id, []);
          serverPins.set(id, []);
        }
        return new Response(
          JSON.stringify({
            id,
            name: body.name,
            workspace_path: body.workspace_path ?? null,
          }),
          { status: 200 },
        );
      }

      const convListMatch = url.match(/\/api\/conversations\/?\?project_id=([^&]+)/);
      if (convListMatch && method === 'GET') {
        const projectId = decodeURIComponent(convListMatch[1]);
        return new Response(JSON.stringify(serverConversations.get(projectId) || []), { status: 200 });
      }
      if (url.includes('/api/context/pins/') && method === 'GET') {
        const projectId = url.split('/api/context/pins/')[1].split('?')[0];
        return new Response(
          JSON.stringify({ pinned_paths: serverPins.get(projectId) || [] }),
          { status: 200 },
        );
      }
      if (url.includes('/api/context/memory/') && method === 'GET') {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (url.includes('/api/index/') && method === 'POST') {
        return new Response(JSON.stringify({ status: 'ok', indexed_count: 1 }), { status: 200 });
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
    });
    useChatStore.getState().switchProject(null);
    useContextStore.getState().resetLocalContext();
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

  it('launches to HomeScreen by default without auto-loading a previous workspace', async () => {
    localStorage.setItem('writing-studio:active-project-id', 'stale-project-id');

    await act(async () => {
      root.render(<App />);
    });

    await vi.waitFor(() => {
      expect(container.querySelector('[data-testid="home-screen"]')).not.toBeNull();
    });

    expect(container.querySelector('[data-testid="home-new-project-btn"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="home-open-folder-btn"]')).not.toBeNull();
    expect(useWorkspaceStore.getState().rootFolder).toBeNull();
    expect(useWorkspaceStore.getState().activeProjectId).toBeNull();
  });

  it('creates a new isolated project folder with starter Chapter 1.md via modal', async () => {
    await act(async () => {
      root.render(<App />);
    });

    await vi.waitFor(() => {
      expect(container.querySelector('[data-testid="home-new-project-btn"]')).not.toBeNull();
    });

    act(() => {
      (container.querySelector('[data-testid="home-new-project-btn"]') as HTMLButtonElement).click();
    });

    expect(container.querySelector('[data-testid="create-project-modal"]')).not.toBeNull();

    const nameInput = container.querySelector('[data-testid="new-project-name-input"]') as HTMLInputElement;
    act(() => {
      setReactInputValue(nameInput, 'The Glass Archive');
    });

    await act(async () => {
      (container.querySelector('[data-testid="choose-project-location-btn"]') as HTMLButtonElement).click();
    });

    await vi.waitFor(() => {
      expect(
        container.querySelector('[data-testid="new-project-location-display"]')?.textContent,
      ).toContain('C:/Books');
    });

    await act(async () => {
      (container.querySelector('[data-testid="create-project-submit-btn"]') as HTMLButtonElement).click();
    });

    await vi.waitFor(() => {
      expect(useWorkspaceStore.getState().rootFolder?.name).toBe('The Glass Archive');
    });

    expect(memFs.dirs.has('C:/Books/The Glass Archive')).toBe(true);
    expect(memFs.files.has('C:/Books/The Glass Archive/Chapter 1.md')).toBe(true);
    expect(useUIStore.getState().activeDestination).toBe('workspace');
    expect(useWorkspaceStore.getState().activeProjectId).toBeTruthy();
  });

  it('strictly isolates chat, context pins, AI permissions, and drafts across project switches', async () => {
    await act(async () => {
      await useWorkspaceStore.getState().openWorkspaceByPath('C:/Books/Alpha');
    });
    const alphaProjectId = useWorkspaceStore.getState().activeProjectId;
    expect(alphaProjectId).toBeTruthy();

    act(() => {
      useChatStore.getState().createNewConversation('Alpha Plot Thread');
      useChatStore.getState().addMessage({ role: 'user', content: 'Alpha secret canon' });
      useContextStore.getState().attachFile('C:/Books/Alpha/ch1.md', 'ch1.md', '# Alpha Chapter 1');
      useAIPermissionsStore.getState().applyPreset('turbo');
    });
    await draftManager.saveDraft('ch1.md', 'Alpha unsaved draft', Date.now());
    expect((await draftManager.getDraft('ch1.md'))?.content).toBe('Alpha unsaved draft');

    await act(async () => {
      await useWorkspaceStore.getState().openWorkspaceByPath('C:/Books/Beta');
    });
    const betaProjectId = useWorkspaceStore.getState().activeProjectId;
    expect(betaProjectId).toBeTruthy();
    expect(betaProjectId).not.toBe(alphaProjectId);

    expect(useChatStore.getState().activeProjectId).toBe(betaProjectId);
    expect(useChatStore.getState().messages).toEqual([]);
    expect(useChatStore.getState().conversations).toEqual([]);
    expect(useContextStore.getState().attachedFiles).toEqual([]);
    expect(useAIPermissionsStore.getState().activeProjectId).toBe(betaProjectId);
    expect(useAIPermissionsStore.getState().preset).toBe('standard');
    expect(await draftManager.getDraft('ch1.md')).toBeNull();

    await draftManager.saveDraft('ch1.md', 'Beta unsaved draft', Date.now());
    expect((await draftManager.getDraft('ch1.md'))?.content).toBe('Beta unsaved draft');

    await act(async () => {
      await useWorkspaceStore.getState().openWorkspaceByPath('C:/Books/Alpha');
    });
    expect(useWorkspaceStore.getState().activeProjectId).toBe(alphaProjectId);
    expect(useAIPermissionsStore.getState().preset).toBe('turbo');
    expect(useChatStore.getState().conversations.some((c) => c.title === 'Alpha Plot Thread')).toBe(true);
    expect((await draftManager.getDraft('ch1.md'))?.content).toBe('Alpha unsaved draft');
  });

  it('docks Accept | View Diff | Undo bar directly above the bottom AI interaction bar', () => {
    useAIAgentStore.setState({
      status: 'completed',
      activeEditSession: {
        id: 'sess-1',
        documentPath: 'C:/Books/Alpha/ch1.md',
        beforeCanonical: {
          type: 'document',
          children: [{ type: 'paragraph', children: [{ type: 'text', text: 'old text' }] }],
        },
        afterCanonical: {
          type: 'document',
          children: [{ type: 'paragraph', children: [{ type: 'text', text: 'new text' }] }],
        },
        appliedCount: 1,
        affectedBlockKeys: [],
        operationsSummary: 'Edited paragraph',
        timestamp: Date.now(),
      },
    });

    act(() => {
      root.render(<EditorWorkspace />);
    });

    const dock = container.querySelector('[data-testid="editor-bottom-dock"]') as HTMLElement;
    const floatingBar = container.querySelector('[data-testid="ai-edit-floating-bar"]') as HTMLElement;
    const bottomBar = container.querySelector('[data-testid="bottom-ai-bar"]') as HTMLElement;

    expect(dock).not.toBeNull();
    expect(floatingBar).not.toBeNull();
    expect(bottomBar).not.toBeNull();
    expect(dock.contains(floatingBar)).toBe(true);
    expect(dock.contains(bottomBar)).toBe(true);
    expect(container.querySelector('[data-testid="ai-edit-keep-btn"]')?.textContent).toContain('Accept');
    expect(container.querySelector('[data-testid="ai-edit-diff-btn"]')?.textContent).toContain('View Diff');
    expect(container.querySelector('[data-testid="ai-edit-undo-btn"]')?.textContent).toContain('Undo');

    const position = floatingBar.compareDocumentPosition(bottomBar);
    expect(position & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
