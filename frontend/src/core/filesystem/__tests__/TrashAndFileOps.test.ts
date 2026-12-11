import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  formatRemainingRetention,
  TRASH_RETENTION_MS,
  trashManager,
} from '../TrashManager';
import { nativeFileSystemAdapter, type NativeFsDriver } from '../NativeFileSystemAdapter';
import { useWorkspaceStore, type WorkspaceFile, type WorkspaceFolder } from '../../../stores/useWorkspaceStore';
import { useContextStore } from '../../../stores/useContextStore';
import { draftManager } from '../../recovery/DraftManager';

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
      const parts = path.split('/');
      for (let i = 2; i <= parts.length; i++) {
        dirs.add(parts.slice(0, i).join('/'));
      }
    },
    async rename(oldPath: string, newPath: string) {
      if (files.has(oldPath)) {
        const data = files.get(oldPath)!;
        files.delete(oldPath);
        files.set(newPath, data);
        return;
      }
      if (dirs.has(oldPath)) {
        const oldPrefix = `${oldPath}/`;
        const newPrefix = `${newPath}/`;
        dirs.delete(oldPath);
        dirs.add(newPath);
        for (const d of Array.from(dirs)) {
          if (d.startsWith(oldPrefix)) {
            dirs.delete(d);
            dirs.add(newPrefix + d.slice(oldPrefix.length));
          }
        }
        for (const f of Array.from(files.keys())) {
          if (f.startsWith(oldPrefix)) {
            const val = files.get(f)!;
            files.delete(f);
            files.set(newPrefix + f.slice(oldPrefix.length), val);
          }
        }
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

describe('TrashManager and Extended Workspace File Ops', () => {
  let memFs: ReturnType<typeof createMemoryFsDriver>;

  beforeEach(async () => {
    window.localStorage.clear();
    useContextStore.getState().resetLocalContext();
    (window as any).__WRITING_STUDIO_NATIVE_FS__ = true;

    memFs = createMemoryFsDriver({
      'Chapter1.md': '# Chapter 1\n\nOpening paragraph.',
      'Drafts/SceneA.md': '# Scene A\n\nRain fell over the docks.',
      'Archive/Old.md': 'Old notes.',
    });
    nativeFileSystemAdapter.setDriver(memFs.driver);
    await useWorkspaceStore.getState().openWorkspaceByPath('D:/TestWS');
  });

  afterEach(() => {
    delete (window as any).__WRITING_STUDIO_NATIVE_FS__;
    useWorkspaceStore.getState().closeWorkspace();
  });

  it('soft-deletes to .trash with 30-day expiry, restores, resolves conflicts, and purges expired items', async () => {
    const ws = useWorkspaceStore.getState();
    const sceneNode = ws.findNodeByRelativePath('Drafts/SceneA.md') as WorkspaceFile;
    expect(sceneNode).not.toBeNull();

    // Soft-delete file
    await ws.deleteFile(sceneNode);
    expect(memFs.files.has('D:/TestWS/Drafts/SceneA.md')).toBe(false);
    expect(useWorkspaceStore.getState().trashItems).toHaveLength(1);
    const trashItem = useWorkspaceStore.getState().trashItems[0];
    expect(trashItem.originalPath).toBe('Drafts/SceneA.md');
    expect(trashItem.expiresAt - trashItem.deletedAt).toBe(TRASH_RETENTION_MS);
    expect(formatRemainingRetention(trashItem.expiresAt, trashItem.deletedAt)).toBe('30d left');

    // Create a file at the same original path to verify restore conflict disambiguation
    await ws.createFileWithContent('Drafts/SceneA.md', 'New conflicting file');
    const restored = await ws.restoreFromTrash(trashItem.id);
    expect(restored.renamed).toBe(true);
    expect(restored.restoredPath).toBe('Drafts/SceneA (restored).md');
    expect(memFs.files.has('D:/TestWS/Drafts/SceneA (restored).md')).toBe(true);
    expect(useWorkspaceStore.getState().trashItems).toHaveLength(0);

    // Move folder to trash and test auto-purge after > 30 days
    const archiveFolder = useWorkspaceStore.getState().findNodeByRelativePath('Archive') as WorkspaceFolder;
    await useWorkspaceStore.getState().deleteFolder(archiveFolder);
    expect(memFs.dirs.has('D:/TestWS/Archive')).toBe(false);
    expect(useWorkspaceStore.getState().trashItems).toHaveLength(1);

    const futureNow = Date.now() + TRASH_RETENTION_MS + 1000;
    const purged = await trashManager.purgeExpiredTrash({ rootPath: 'D:/TestWS' }, futureNow);
    expect(purged.purgedCount).toBe(1);
    expect(purged.remaining).toHaveLength(0);
  });

  it('moves folders, rejects moving into descendant, copies files/folders, and converts formats', async () => {
    const ws = useWorkspaceStore.getState();
    const draftsFolder = ws.findNodeByRelativePath('Drafts') as WorkspaceFolder;

    // Move Drafts into Archive
    const movedPath = await ws.moveFolder(draftsFolder, 'Archive');
    expect(movedPath).toBe('Archive/Drafts');
    expect(memFs.files.has('D:/TestWS/Archive/Drafts/SceneA.md')).toBe(true);
    expect(memFs.files.has('D:/TestWS/Drafts/SceneA.md')).toBe(false);

    // Reject moving Archive into Archive/Drafts
    const updatedArchive = useWorkspaceStore.getState().findNodeByRelativePath('Archive') as WorkspaceFolder;
    await expect(useWorkspaceStore.getState().moveFolder(updatedArchive, 'Archive/Drafts')).rejects.toThrow(
      /subfolder/i,
    );

    // Duplicate & copy file
    const ch1 = useWorkspaceStore.getState().findNodeByRelativePath('Chapter1.md') as WorkspaceFile;
    const dupPath = await useWorkspaceStore.getState().duplicateFile(ch1);
    expect(dupPath).toBe('Chapter1 copy.md');
    expect(memFs.files.has('D:/TestWS/Chapter1 copy.md')).toBe(true);

    // Copy folder
    const copiedFolderPath = await useWorkspaceStore.getState().copyFolder(updatedArchive, '');
    expect(copiedFolderPath).toBe('Archive copy');
    expect(memFs.files.has('D:/TestWS/Archive copy/Drafts/SceneA.md')).toBe(true);

    // Convert Markdown to HTML & DOCX
    const htmlPath = await useWorkspaceStore.getState().convertFileFormat(ch1, 'html');
    expect(htmlPath).toBe('Chapter1.html');
    expect(memFs.files.get('D:/TestWS/Chapter1.html')).toContain('Chapter 1');

    const docxPath = await useWorkspaceStore.getState().convertFileFormat(ch1, 'docx');
    expect(docxPath).toBe('Chapter1.docx');
    const docxData = memFs.files.get('D:/TestWS/Chapter1.docx');
    expect(docxData instanceof Uint8Array).toBe(true);
  });

  it('migrates context pins and drafts on file rename, move, and soft-delete', async () => {
    const ws = useWorkspaceStore.getState();
    const ch1 = ws.findNodeByRelativePath('Chapter1.md') as WorkspaceFile;

    useContextStore.getState().attachFile(ch1.path, ch1.name, '# Chapter 1');
    await draftManager.saveDraft('Chapter1.md', '# Chapter 1 unsaved', Date.now());

    await ws.renameFile(ch1, 'Prologue.md');
    expect(useContextStore.getState().isAttached('Chapter1.md')).toBe(false);
    expect(useContextStore.getState().isAttached('Prologue.md')).toBe(true);
    expect(await draftManager.getDraft('Chapter1.md')).toBeNull();
    expect((await draftManager.getDraft('Prologue.md'))?.content).toBe('# Chapter 1 unsaved');

    const renamedNode = useWorkspaceStore.getState().findNodeByRelativePath('Prologue.md') as WorkspaceFile;
    await useWorkspaceStore.getState().moveFile(renamedNode, 'Drafts');
    expect(useContextStore.getState().isAttached('Drafts/Prologue.md')).toBe(true);

    const movedNode = useWorkspaceStore.getState().findNodeByRelativePath('Drafts/Prologue.md') as WorkspaceFile;
    await useWorkspaceStore.getState().deleteFile(movedNode);
    expect(useContextStore.getState().isAttached('Drafts/Prologue.md')).toBe(false);
    expect(await draftManager.getDraft('Drafts/Prologue.md')).toBeNull();
  });
});
