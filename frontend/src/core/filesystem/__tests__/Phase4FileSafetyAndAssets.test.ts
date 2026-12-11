import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { assertSafeRelativePath } from '../../agent/PathGuard';
import {
  clearWorkspaceAssetCache,
  readWorkspaceAssetBytes,
  resolveWorkspaceImageUrl,
  saveWorkspaceImageAsset,
} from '../WorkspaceAssetManager';
import { BrowserFileSystemAdapter } from '../BrowserFileSystemAdapter';
import type { NativeFsDriver } from '../NativeFileSystemAdapter';
import {
  clearProjectDrafts,
  getProjectLocalStorageKeys,
  inspectProjectClientStorage,
  syncFrontendAfterProjectCleanup,
} from '../../storage/clientStorageManager';
import { draftManager } from '../../recovery/DraftManager';
import { workspaceIndexSync } from '../WorkspaceIndexSync';
import { useWorkspaceStore } from '../../../stores/useWorkspaceStore';
import { useChatStore } from '../../../stores/useChatStore';
import { useContextStore } from '../../../stores/useContextStore';
import { useAIPermissionsStore } from '../../../stores/useAIPermissionsStore';

function createMockImageFile(name: string, bytes: Uint8Array, type = 'image/png'): File {
  const file = new File([bytes as unknown as BlobPart], name, { type });
  if (typeof file.arrayBuffer !== 'function') {
    (file as unknown as { arrayBuffer: () => Promise<ArrayBuffer> }).arrayBuffer = async () =>
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  }
  return file;
}

describe('Phase 4: PathGuard, Assets, Adapter Concurrency & Client Storage', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    clearWorkspaceAssetCache();
    window.localStorage.clear();
    delete (window as unknown as Record<string, unknown>).__WRITING_STUDIO_NATIVE_FS__;
    useWorkspaceStore.setState({
      activeProjectId: null,
      rootFolder: null,
      rootHandle: null,
      rootPath: null,
    });
    draftManager.setProjectScope(null);
    await clearProjectDrafts('proj-a');
    await clearProjectDrafts('proj-b');
  });

  afterEach(() => {
    clearWorkspaceAssetCache();
    delete (window as unknown as Record<string, unknown>).__WRITING_STUDIO_NATIVE_FS__;
    useWorkspaceStore.setState({
      activeProjectId: null,
      rootFolder: null,
      rootHandle: null,
      rootPath: null,
    });
  });

  describe('PathGuard (assertSafeRelativePath)', () => {
    it('normalizes valid workspace-relative paths and supports allowRoot', () => {
      expect(assertSafeRelativePath('chapters\\ch1.md/')).toBe('chapters/ch1.md');
      expect(assertSafeRelativePath('notes/lore/magic.txt')).toBe('notes/lore/magic.txt');
      expect(assertSafeRelativePath('', { allowRoot: true })).toBe('');
      expect(assertSafeRelativePath('.', { allowRoot: true })).toBe('');
    });

    it('blocks traversal, absolute paths, drive letters, and protected directories', () => {
      const dangerous = [
        '',
        '   ',
        '.',
        '..',
        'chapters/../secret.md',
        '/etc/passwd',
        '\\Windows\\System32',
        'C:\\Users\\secret.txt',
        'd:/notes/private.md',
        '.git/config',
        'nested/.git/HEAD',
        '.studio/state.json',
        'node_modules/pkg/index.js',
        '.trash/deleted.md',
      ];
      for (const bad of dangerous) {
        expect(() => assertSafeRelativePath(bad), `expected rejection for "${bad}"`).toThrow();
      }
    });
  });

  describe('WorkspaceAssetManager', () => {
    it('persists binary images to disk in desktop runtime and reloads exact bytes after cache clear', async () => {
      const files = new Map<string, Uint8Array>();
      const dirs = new Set<string>(['D:/Novel']);

      const mockDriver: NativeFsDriver = {
        pickDirectory: async () => 'D:/Novel',
        pickSaveFile: async () => null,
        readTextFile: async () => '',
        readBinaryFile: async (p) => {
          const hit = files.get(p);
          if (!hit) throw new Error(`ENOENT: ${p}`);
          return hit;
        },
        writeTextFile: async () => {},
        writeBinaryFile: async (p, data) => {
          files.set(p, new Uint8Array(data));
        },
        stat: async (p) => ({ mtime: 12345, size: files.get(p)?.byteLength ?? 0 }),
        exists: async (p) => dirs.has(p) || files.has(p),
        readDir: async () => [],
        mkdir: async (p) => {
          dirs.add(p);
        },
        rename: async () => {},
        remove: async () => {},
      };

      (window as unknown as Record<string, unknown>).__WRITING_STUDIO_NATIVE_FS__ = mockDriver;
      useWorkspaceStore.setState({
        rootFolder: {
          name: 'Novel',
          path: '',
          absolutePath: 'D:/Novel',
          handle: null,
          parentHandle: null,
          children: [],
        },
      });

      const pngHeader = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 42, 99]);
      const file = createMockImageFile('Cover Art!.png', pngHeader);
      const saved = await saveWorkspaceImageAsset(file);

      expect(saved.src).toMatch(/^assets\/cover-art-[a-z0-9]+\.png$/);
      expect(saved.alt).toBe('Cover Art!');
      expect(dirs.has('D:/Novel/assets')).toBe(true);
      expect(files.get(`D:/Novel/${saved.src}`)).toEqual(pngHeader);

      // Clear in-memory caches and verify disk reload + path traversal rejection
      clearWorkspaceAssetCache();
      const reloaded = await readWorkspaceAssetBytes(saved.src);
      expect(reloaded).toEqual(pngHeader);
      expect(await readWorkspaceAssetBytes('../outside.png')).toBeNull();
      expect(await readWorkspaceAssetBytes('.git/leak.png')).toBeNull();

      const resolvedUrl = await resolveWorkspaceImageUrl(saved.src);
      expect(resolvedUrl.length).toBeGreaterThan(0);
    });

    it('persists images via FileSystemDirectoryHandle in browser runtime', async () => {
      const written = new Map<string, Uint8Array>();
      const assetsDirHandle = {
        getFileHandle: async (name: string) => ({
          createWritable: async () => ({
            write: async (data: Uint8Array) => {
              written.set(name, new Uint8Array(data));
            },
            close: async () => {},
          }),
          getFile: async () => ({
            arrayBuffer: async () => {
              const b = written.get(name) ?? new Uint8Array(0);
              return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
            },
          }),
        }),
      };
      const rootHandle = {
        getDirectoryHandle: async (dirName: string) => {
          expect(dirName).toBe('assets');
          return assetsDirHandle;
        },
      };

      useWorkspaceStore.setState({ rootHandle });
      const rawBytes = new Uint8Array([1, 2, 3, 4, 255]);
      const saved = await saveWorkspaceImageAsset(createMockImageFile('map.webp', rawBytes, 'image/webp'));
      expect(saved.src).toMatch(/^assets\/map-[a-z0-9]+\.webp$/);

      clearWorkspaceAssetCache();
      const reloaded = await readWorkspaceAssetBytes(saved.src);
      expect(reloaded).toEqual(rawBytes);
    });

    it('falls back to data URLs without workspace and passes through external/blob URLs', async () => {
      const bytes = new Uint8Array([72, 101, 108, 108, 111]);
      const saved = await saveWorkspaceImageAsset(createMockImageFile('badge.png', bytes));
      expect(saved.src.startsWith('data:image/png;base64,')).toBe(true);

      const decoded = await readWorkspaceAssetBytes(saved.src);
      expect(decoded).toEqual(bytes);

      expect(await resolveWorkspaceImageUrl('https://example.com/a.png')).toBe('https://example.com/a.png');
      expect(await resolveWorkspaceImageUrl('http://localhost/b.png')).toBe('http://localhost/b.png');
      expect(await resolveWorkspaceImageUrl('blob:123')).toBe('blob:123');
      expect(await resolveWorkspaceImageUrl(saved.src)).toBe(saved.src);
    });
  });

  describe('BrowserFileSystemAdapter Concurrency & Guards', () => {
    it('serializes concurrent writeFile calls to the same path without overlap', async () => {
      const adapter = new BrowserFileSystemAdapter();
      const events: string[] = [];
      let currentContent = '';

      const handle = {
        name: 'chapter1.md',
        getFile: async () => ({
          name: 'chapter1.md',
          lastModified: 1000,
          text: async () => currentContent,
        }),
        createWritable: async () => ({
          write: async (data: string) => {
            events.push(`start:${data}`);
            await new Promise((r) => setTimeout(r, data === 'first' ? 20 : 2));
            currentContent = data;
          },
          close: async () => {
            events.push(`close:${currentContent}`);
          },
          abort: async () => {},
        }),
      };

      await Promise.all([
        adapter.writeFile(handle, 'first', undefined, 'chapter1.md'),
        adapter.writeFile(handle, 'second', undefined, 'chapter1.md'),
      ]);

      expect(events).toEqual([
        'start:first',
        'close:first',
        'start:second',
        'close:second',
      ]);
      expect(currentContent).toBe('second');
    });

    it('rejects invalid handles and null/undefined payloads', async () => {
      const adapter = new BrowserFileSystemAdapter();
      await expect(adapter.getLastModified(null)).rejects.toThrow('Invalid file handle');
      await expect(adapter.readFile({})).rejects.toThrow('Invalid file handle');
      await expect(adapter.writeFile({}, 'hi')).rejects.toThrow('Invalid file handle');
      await expect(
        adapter.writeFile({ createWritable: async () => ({}) }, null as unknown as string),
      ).rejects.toThrow('null or undefined');
    });
  });

  describe('clientStorageManager', () => {
    it('inspects scoped drafts/localStorage and wipes only the targeted project', async () => {
      draftManager.setProjectScope('proj-a');
      await draftManager.saveDraft('ch1.md', 'Draft Alpha Content', 1000);
      draftManager.setProjectScope('proj-b');
      await draftManager.saveDraft('ch1.md', 'Draft Beta Content', 2000);

      const keysA = getProjectLocalStorageKeys('proj-a');
      const keysB = getProjectLocalStorageKeys('proj-b');
      window.localStorage.setItem(keysA.chatCacheKey, 'chat-a');
      window.localStorage.setItem(keysA.permissionsKey, 'perm-a');
      window.localStorage.setItem(keysA.expandedFoldersKey, 'exp-a');
      window.localStorage.setItem(keysB.chatCacheKey, 'chat-b');

      const snapA = await inspectProjectClientStorage('proj-a');
      expect(snapA.draftsCount).toBe(1);
      expect(snapA.draftsBytes).toBe('Draft Alpha Content'.length * 2);
      expect(snapA.chatCacheBytes).toBe('chat-a'.length * 2);
      expect(snapA.permissionsBytes).toBe('perm-a'.length * 2);
      expect(snapA.expandedFoldersBytes).toBe('exp-a'.length * 2);
      expect(snapA.totalLocalCacheBytes).toBe(('chat-a'.length + 'perm-a'.length + 'exp-a'.length) * 2);

      workspaceIndexSync.setCurrentProjectId('proj-a');
      useChatStore.setState({ activeProjectId: 'proj-a', activeResponse: 'partial' });
      useAIPermissionsStore.getState().switchProject('proj-a');
      useContextStore.getState().attachFile('ch1.md', 'ch1.md', 'hello');

      await syncFrontendAfterProjectCleanup('proj-a', ['project_wipe']);

      const afterA = await inspectProjectClientStorage('proj-a');
      const afterB = await inspectProjectClientStorage('proj-b');
      expect(afterA.draftsCount).toBe(0);
      expect(afterA.totalLocalCacheBytes).toBe(0);
      expect(useChatStore.getState().activeResponse).toBe('');
      expect(useContextStore.getState().attachedFiles).toHaveLength(0);

      // Project B remains completely untouched
      expect(afterB.draftsCount).toBe(1);
      expect(window.localStorage.getItem(keysB.chatCacheKey)).toBe('chat-b');
    });
  });
});
