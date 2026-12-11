import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
    NativeFileSystemAdapter,
    nativeFileSystemAdapter,
    type NativeFsDriver,
    type NativeDirEntry,
    type NativeFileStat,
} from '../NativeFileSystemAdapter';
import { FileConflictError } from '../FileConflictError';
import { getFileSystemCapabilities } from '../../../features/workspace/FileSystemCapabilities';
import { useWorkspaceStore } from '../../../stores/useWorkspaceStore';
import { draftManager } from '../../recovery/DraftManager';

class InMemoryNativeDriver implements NativeFsDriver {
    public files = new Map<string, { text?: string; bytes?: Uint8Array; mtime: number }>();
    public dirs = new Set<string>(['D:/Novels/SciFi']);
    public nextPickedDir: string | null = 'D:/Novels/SciFi';
    public nextSavedPath: string | null = 'D:/Novels/SciFi/Exported.docx';
    public renameCalls: Array<{ oldPath: string; newPath: string }> = [];

    private norm(p: string): string {
        return p.replace(/\\/g, '/').replace(/\/+$/, '');
    }

    async pickDirectory(): Promise<string | null> {
        return this.nextPickedDir;
    }

    async pickSaveFile(): Promise<string | null> {
        return this.nextSavedPath;
    }

    async readTextFile(path: string): Promise<string> {
        const entry = this.files.get(this.norm(path));
        if (!entry) throw new Error(`ENOENT: "${path}"`);
        if (entry.text !== undefined) return entry.text;
        return new TextDecoder().decode(entry.bytes ?? new Uint8Array(0));
    }

    async readBinaryFile(path: string): Promise<Uint8Array> {
        const entry = this.files.get(this.norm(path));
        if (!entry) throw new Error(`ENOENT: "${path}"`);
        if (entry.bytes) return entry.bytes;
        return new TextEncoder().encode(entry.text ?? '');
    }

    async writeTextFile(path: string, content: string): Promise<void> {
        const clean = this.norm(path);
        const prev = this.files.get(clean);
        this.files.set(clean, {
            text: content,
            mtime: (prev?.mtime ?? Date.now()) + 10,
        });
    }

    async writeBinaryFile(path: string, content: Uint8Array): Promise<void> {
        const clean = this.norm(path);
        const prev = this.files.get(clean);
        this.files.set(clean, {
            bytes: new Uint8Array(content),
            mtime: (prev?.mtime ?? Date.now()) + 10,
        });
    }

    async stat(path: string): Promise<NativeFileStat> {
        const clean = this.norm(path);
        if (this.dirs.has(clean)) {
            return { mtime: 1000, isDirectory: true, isFile: false };
        }
        const entry = this.files.get(clean);
        if (!entry) throw new Error(`ENOENT: "${path}"`);
        return {
            mtime: entry.mtime,
            size: entry.bytes ? entry.bytes.byteLength : (entry.text?.length ?? 0),
            isDirectory: false,
            isFile: true,
        };
    }

    async exists(path: string): Promise<boolean> {
        const clean = this.norm(path);
        return this.dirs.has(clean) || this.files.has(clean);
    }

    async readDir(dirPath: string): Promise<NativeDirEntry[]> {
        const cleanDir = this.norm(dirPath);
        const prefix = `${cleanDir}/`;
        const seen = new Map<string, NativeDirEntry>();

        for (const d of this.dirs) {
            if (d.startsWith(prefix)) {
                const rest = d.substring(prefix.length);
                const firstSeg = rest.split('/')[0];
                if (firstSeg && !seen.has(firstSeg)) {
                    seen.set(firstSeg, { name: firstSeg, isDirectory: true, isFile: false });
                }
            }
        }

        for (const f of this.files.keys()) {
            if (f.startsWith(prefix)) {
                const rest = f.substring(prefix.length);
                if (!rest.includes('/')) {
                    seen.set(rest, { name: rest, isDirectory: false, isFile: true });
                } else {
                    const firstSeg = rest.split('/')[0];
                    if (firstSeg && !seen.has(firstSeg)) {
                        seen.set(firstSeg, { name: firstSeg, isDirectory: true, isFile: false });
                    }
                }
            }
        }

        return Array.from(seen.values());
    }

    async mkdir(path: string): Promise<void> {
        this.dirs.add(this.norm(path));
    }

    async rename(oldPath: string, newPath: string): Promise<void> {
        const cleanOld = this.norm(oldPath);
        const cleanNew = this.norm(newPath);
        this.renameCalls.push({ oldPath: cleanOld, newPath: cleanNew });

        if (this.files.has(cleanOld)) {
            const data = this.files.get(cleanOld)!;
            this.files.delete(cleanOld);
            this.files.set(cleanNew, data);
            return;
        }

        if (this.dirs.has(cleanOld)) {
            this.dirs.delete(cleanOld);
            this.dirs.add(cleanNew);
            const oldPrefix = `${cleanOld}/`;
            for (const d of Array.from(this.dirs)) {
                if (d.startsWith(oldPrefix)) {
                    this.dirs.delete(d);
                    this.dirs.add(`${cleanNew}/${d.substring(oldPrefix.length)}`);
                }
            }
            for (const [k, v] of Array.from(this.files.entries())) {
                if (k.startsWith(oldPrefix)) {
                    this.files.delete(k);
                    this.files.set(`${cleanNew}/${k.substring(oldPrefix.length)}`, v);
                }
            }
        }
    }

    async remove(path: string, recursive = false): Promise<void> {
        const clean = this.norm(path);
        this.files.delete(clean);
        this.dirs.delete(clean);
        if (recursive) {
            const prefix = `${clean}/`;
            for (const d of Array.from(this.dirs)) {
                if (d.startsWith(prefix)) this.dirs.delete(d);
            }
            for (const f of Array.from(this.files.keys())) {
                if (f.startsWith(prefix)) this.files.delete(f);
            }
        }
    }
}

describe('NativeFileSystemAdapter & Desktop Workspace Integration', () => {
    let driver: InMemoryNativeDriver;
    let adapter: NativeFileSystemAdapter;

    beforeEach(() => {
        driver = new InMemoryNativeDriver();
        driver.files.set('D:/Novels/SciFi/Chapter 1.md', {
            text: '# Chapter 1\nThe stars were bright.',
            mtime: 5000,
        });
        driver.dirs.add('D:/Novels/SciFi/Part 1');
        driver.files.set('D:/Novels/SciFi/Part 1/Scene 1.md', {
            text: 'Scene one content.',
            mtime: 6000,
        });
        driver.dirs.add('D:/Novels/SciFi/.studio');
        driver.files.set('D:/Novels/SciFi/.studio/workspace.db', {
            bytes: new Uint8Array([1, 2, 3]),
            mtime: 7000,
        });

        adapter = new NativeFileSystemAdapter(driver);
        nativeFileSystemAdapter.setDriver(driver);
        (window as any).__WRITING_STUDIO_NATIVE_FS__ = driver;
        window.localStorage.clear();
    });

    afterEach(() => {
        delete (window as any).__WRITING_STUDIO_NATIVE_FS__;
    });

    it('reports full capabilities when running in desktop runtime', () => {
        const caps = getFileSystemCapabilities();
        expect(caps.supported).toBe(true);
        expect(caps.isDesktop).toBe(true);
    });

    it('reads text and binary files and enforces 0-byte binary guard and conflict detection', async () => {
        const readRes = await adapter.readFile('D:/Novels/SciFi/Chapter 1.md');
        expect(readRes.isBinary).toBe(false);
        expect(readRes.content).toContain('The stars were bright.');
        expect(readRes.lastModified).toBe(5000);

        // Guard against 0-byte binary write
        await expect(
            adapter.writeFile('D:/Novels/SciFi/Draft.docx', new Uint8Array(0))
        ).rejects.toThrow(/Refusing to write empty 0-byte payload/);

        // Conflict detection when expectedLastModified is older than disk mtime
        await expect(
            adapter.writeFile('D:/Novels/SciFi/Chapter 1.md', 'Updated text', {
                expectedLastModified: 4000,
            })
        ).rejects.toBeInstanceOf(FileConflictError);

        // Succeeds when expectedLastModified matches current mtime
        const writeRes = await adapter.writeFile('D:/Novels/SciFi/Chapter 1.md', 'Updated text', {
            expectedLastModified: 5000,
        });
        expect(writeRes.success).toBe(true);
        expect(writeRes.newLastModified).toBeGreaterThan(5000);
    });

    it('builds directory tree, ignores .studio hidden folder, and sorts folders before files', async () => {
        const tree = await adapter.readDirectoryTree('D:/Novels/SciFi');
        expect(tree.name).toBe('SciFi');
        expect(tree.children?.map((c) => c.name)).toEqual(['Part 1', 'Chapter 1.md']);
        expect(tree.children?.[0].isDirectory).toBe(true);
        expect(tree.children?.[0].children?.[0].path).toBe('Part 1/Scene 1.md');
        expect(tree.children?.[0].children?.[0].absolutePath).toBe('D:/Novels/SciFi/Part 1/Scene 1.md');
    });

    it('opens workspace, creates files, and performs atomic folder rename in useWorkspaceStore', async () => {
        await draftManager.clearDraft('Part 1/Scene 1.md');
        await useWorkspaceStore.getState().openWorkspace();

        const state1 = useWorkspaceStore.getState();
        expect(state1.rootPath).toBe('D:/Novels/SciFi');
        expect(state1.rootFolder?.children.length).toBe(2);

        const part1Folder = state1.rootFolder!.children[0] as any;
        expect(part1Folder.name).toBe('Part 1');

        // Open nested file tab
        const scene1File = part1Folder.children[0];
        await useWorkspaceStore.getState().openTab(scene1File);
        expect(useWorkspaceStore.getState().activeTabPath).toBe('Part 1/Scene 1.md');

        // Rename folder atomically (single OS rename call, no recursive file copying)
        await useWorkspaceStore.getState().renameFolder(part1Folder, 'Act I');
        expect(driver.renameCalls).toEqual([
            { oldPath: 'D:/Novels/SciFi/Part 1', newPath: 'D:/Novels/SciFi/Act I' },
        ]);

        // Open tab path and absolutePath are automatically updated
        const updatedTab = useWorkspaceStore.getState().openTabs[0];
        expect(updatedTab.path).toBe('Act I/Scene 1.md');
        expect(updatedTab.absolutePath).toBe('D:/Novels/SciFi/Act I/Scene 1.md');
        expect(useWorkspaceStore.getState().activeTabPath).toBe('Act I/Scene 1.md');
    });
});
