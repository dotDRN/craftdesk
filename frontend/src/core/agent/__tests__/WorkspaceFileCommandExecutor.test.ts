import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { toolExecutorRegistry } from '../ToolExecutorRegistry';
import '../WorkspaceFileCommandExecutor';
import { useWorkspaceStore } from '../../../store/useWorkspaceStore';
import { useAIPermissionsStore } from '../../../stores/useAIPermissionsStore';
import { useAIAgentStore } from '../../../stores/useAIAgentStore';
import { nativeFileSystemAdapter, type NativeFsDriver } from '../../filesystem/NativeFileSystemAdapter';

function createMemoryFsDriver(initialFiles: Record<string, string | Uint8Array>) {
  const files = new Map<string, string | Uint8Array>();
  const mtimes = new Map<string, number>();
  const dirs = new Set<string>(['D:/TestWS']);
  const baseTime = 1700000000000;

  for (const [rel, val] of Object.entries(initialFiles)) {
    const full = `D:/TestWS/${rel}`.replace(/\/+/g, '/');
    const parts = full.split('/');
    for (let i = 2; i < parts.length; i++) {
      dirs.add(parts.slice(0, i).join('/'));
    }
    files.set(full, val);
    mtimes.set(full, baseTime);
  }

  const driver: NativeFsDriver = {
    async pickDirectory() {
      return 'D:/TestWS';
    },
    async pickSaveFile() {
      return null;
    },
    async readTextFile(path: string) {
      const val = files.get(path);
      if (val === undefined) throw new Error(`File not found: ${path}`);
      return typeof val === 'string' ? val : new TextDecoder().decode(val);
    },
    async readBinaryFile(path: string) {
      const val = files.get(path);
      if (val === undefined) throw new Error(`File not found: ${path}`);
      return val instanceof Uint8Array ? val : new TextEncoder().encode(val);
    },
    async writeTextFile(path: string, content: string) {
      files.set(path, content);
      mtimes.set(path, (mtimes.get(path) || baseTime) + 100);
    },
    async writeBinaryFile(path: string, content: Uint8Array) {
      files.set(path, content);
      mtimes.set(path, (mtimes.get(path) || baseTime) + 100);
    },
    async stat(path: string) {
      return {
        mtime: mtimes.get(path) || baseTime,
        isDirectory: dirs.has(path),
        isFile: files.has(path),
      };
    },
    async exists(path: string) {
      return files.has(path) || dirs.has(path);
    },
    async readDir(path: string) {
      const prefix = path.endsWith('/') ? path : `${path}/`;
      const seen = new Map<string, boolean>();
      for (const d of dirs) {
        if (d.startsWith(prefix)) {
          const rest = d.slice(prefix.length);
          if (rest && !rest.includes('/')) seen.set(rest, true);
        }
      }
      for (const f of files.keys()) {
        if (f.startsWith(prefix)) {
          const rest = f.slice(prefix.length);
          if (rest && !rest.includes('/')) seen.set(rest, false);
        }
      }
      return Array.from(seen.entries()).map(([name, isDirectory]) => ({
        name,
        isDirectory,
        isFile: !isDirectory,
      }));
    },
    async mkdir(path: string) {
      dirs.add(path);
    },
    async rename(oldPath: string, newPath: string) {
      if (files.has(oldPath)) {
        const data = files.get(oldPath)!;
        files.delete(oldPath);
        files.set(newPath, data);
      }
    },
    async remove(path: string, recursive = false) {
      if (files.has(path)) {
        files.delete(path);
        return;
      }
      if (recursive && dirs.has(path)) {
        const prefix = `${path}/`;
        for (const f of Array.from(files.keys())) {
          if (f.startsWith(prefix)) files.delete(f);
        }
        for (const d of Array.from(dirs)) {
          if (d === path || d.startsWith(prefix)) dirs.delete(d);
        }
      }
    },
  };

  return { driver, files, dirs };
}

describe('WorkspaceFileCommandExecutor', () => {
  let memFs: ReturnType<typeof createMemoryFsDriver>;

  beforeEach(async () => {
    window.localStorage.clear();
    useAIPermissionsStore.getState().resetDefaults();
    useAIAgentStore.getState().resetRun();
    (window as any).__WRITING_STUDIO_NATIVE_FS__ = true;

    memFs = createMemoryFsDriver({
      'Chapter1.md': '# Chapter 1\n\nJulian arrived at dawn.',
      'Notes/Lore.md': 'The brass key opens the vault.',
      'Trash/Old.md': 'Obsolete draft.',
    });
    nativeFileSystemAdapter.setDriver(memFs.driver);

    await useWorkspaceStore.getState().openWorkspaceByPath!('D:/TestWS');
  });

  afterEach(() => {
    delete (window as any).__WRITING_STUDIO_NATIVE_FS__;
    useWorkspaceStore.setState({
      rootPath: null,
      rootHandle: null,
      rootFolder: null,
      openTabs: [],
      activeTabPath: null,
    });
  });

  it('creates .md and binary .docx files, reads files, renames, moves, and edits closed files', async () => {
    const ctx = { activeEditor: null, activeTabPath: null, bufferVersion: 1 };

    // 1. Create Markdown file inside a new folder
    const resCreate = await toolExecutorRegistry.executeBatch(
      [
        {
          call_id: 'c1',
          tool_name: 'create_file',
          arguments: {
            path: 'Characters/Mara.md',
            content_markdown: '# Mara\n\nSteely harbor inspector.',
            open_in_editor: false,
          },
        },
        {
          call_id: 'c2',
          tool_name: 'create_file',
          arguments: {
            path: 'Exports/Summary.docx',
            content_markdown: '# Summary\n\nExported cleanly.',
            open_in_editor: false,
          },
        },
      ],
      ctx,
    );
    expect(resCreate[0].ok).toBe(true);
    expect(resCreate[1].ok).toBe(true);
    expect(memFs.files.get('D:/TestWS/Characters/Mara.md')).toContain('Steely harbor inspector');
    const docxBytes = memFs.files.get('D:/TestWS/Exports/Summary.docx');
    expect(docxBytes instanceof Uint8Array).toBe(true);
    expect((docxBytes as Uint8Array).byteLength).toBeGreaterThan(100);

    // 2. Read file
    const resRead = await toolExecutorRegistry.executeBatch(
      [{ call_id: 'r1', tool_name: 'read_file', arguments: { path: 'Notes/Lore.md' } }],
      ctx,
    );
    expect(resRead[0].ok).toBe(true);
    expect((resRead[0].result as any).content).toContain('brass key');

    // 3. Edit closed file
    const resEdit = await toolExecutorRegistry.executeBatch(
      [
        {
          call_id: 'e1',
          tool_name: 'edit_other_file',
          arguments: {
            path: 'Chapter1.md',
            operations: [
              { type: 'find_and_replace', find: 'Julian', replace: 'Captain Julian' },
            ],
          },
        },
      ],
      ctx,
    );
    expect(resEdit[0].ok).toBe(true);
    expect(memFs.files.get('D:/TestWS/Chapter1.md')).toContain('Captain Julian arrived at dawn.');

    // 4. Rename & Move file
    const resMove = await toolExecutorRegistry.executeBatch(
      [
        {
          call_id: 'm1',
          tool_name: 'move_file',
          arguments: { source_path: 'Notes/Lore.md', destination_folder: 'Characters' },
        },
      ],
      ctx,
    );
    expect(resMove[0].ok).toBe(true);
    expect(memFs.files.has('D:/TestWS/Characters/Lore.md')).toBe(true);
    expect(memFs.files.has('D:/TestWS/Notes/Lore.md')).toBe(false);
  });

  it('requires explicit confirmation for delete_file/delete_folder unless Turbo mode is enabled', async () => {
    const ctx = { activeEditor: null, activeTabPath: null, bufferVersion: 1 };

    // Standard mode: delete_file pauses for confirmation -> user cancels
    const deletePromise = toolExecutorRegistry.executeBatch(
      [
        {
          call_id: 'del-1',
          tool_name: 'delete_file',
          arguments: { path: 'Trash/Old.md' },
          requires_confirmation: true,
        },
      ],
      ctx,
    );

    await vi.waitFor(() => {
      expect(useAIAgentStore.getState().pendingConfirmations).toHaveLength(1);
    });
    useAIAgentStore.getState().resolveConfirmation('del-1', false);

    const declinedRes = await deletePromise;
    expect(declinedRes[0].ok).toBe(false);
    expect(memFs.files.has('D:/TestWS/Trash/Old.md')).toBe(true);

    // Enable Turbo Mode -> deletes folder immediately without confirmation prompt
    useAIPermissionsStore.getState().setTurboMode(true);
    const turboRes = await toolExecutorRegistry.executeBatch(
      [
        {
          call_id: 'del-2',
          tool_name: 'delete_folder',
          arguments: { path: 'Trash' },
        },
      ],
      ctx,
    );
    expect(turboRes[0].ok).toBe(true);
    expect(useAIAgentStore.getState().pendingConfirmations).toHaveLength(0);
    expect(memFs.files.has('D:/TestWS/Trash/Old.md')).toBe(false);
    expect(memFs.dirs.has('D:/TestWS/Trash')).toBe(false);
  });

  it('rejects path traversal and protected directory access', async () => {
    const ctx = { activeEditor: null, activeTabPath: null, bufferVersion: 1 };
    const res = await toolExecutorRegistry.executeBatch(
      [
        { call_id: 'p1', tool_name: 'read_file', arguments: { path: '../secret.txt' } },
        { call_id: 'p2', tool_name: 'delete_file', arguments: { path: '.git/config' } },
      ],
      ctx,
    );
    expect(res[0].ok).toBe(false);
    expect(res[0].error).toContain('traversal');
    expect(res[1].ok).toBe(false);
    expect(res[1].error).toContain('protected');
  });

  it('resolves files flexibly by case/stem and preserves extension on rename', async () => {
    const ctx = { activeEditor: null, activeTabPath: null, bufferVersion: 1 };
    const res = await toolExecutorRegistry.executeBatch(
      [
        {
          call_id: 'ren-flex',
          tool_name: 'rename_file',
          arguments: { path: 'lore', new_name: 'WorldLore' },
        },
      ],
      ctx,
    );
    expect(res[0].ok).toBe(true);
    expect((res[0].result as any).new_name).toBe('WorldLore.md');
    expect(memFs.files.has('D:/TestWS/Notes/WorldLore.md')).toBe(true);
    expect(memFs.files.has('D:/TestWS/Notes/Lore.md')).toBe(false);

    // Supports quoted path and root-folder-prefixed paths + activeTabPath fallback when Turbo is enabled
    useAIPermissionsStore.getState().setTurboMode(true);
    const delQuoted = await toolExecutorRegistry.executeBatch(
      [{ call_id: 'd-q', tool_name: 'delete_file', arguments: { path: '"TestWS/Notes/WorldLore.md"' } }],
      ctx,
    );
    expect(delQuoted[0].ok).toBe(true);
    expect(memFs.files.has('D:/TestWS/Notes/WorldLore.md')).toBe(false);

    const delActiveFallback = await toolExecutorRegistry.executeBatch(
      [{ call_id: 'd-a', tool_name: 'delete_file', arguments: { path: '' } }],
      { ...ctx, activeTabPath: 'Chapter1.md' },
    );
    expect(delActiveFallback[0].ok).toBe(true);
    expect(memFs.files.has('D:/TestWS/Chapter1.md')).toBe(false);
  });
});
