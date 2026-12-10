import { invoke } from '@tauri-apps/api/core';
import {
    exists as tauriExists,
    mkdir as tauriMkdir,
    readDir as tauriReadDir,
    readFile as tauriReadFile,
    readTextFile as tauriReadTextFile,
    remove as tauriRemove,
    rename as tauriRename,
    stat as tauriStat,
    writeFile as tauriWriteFile,
    writeTextFile as tauriWriteTextFile,
} from '@tauri-apps/plugin-fs';
import { open as tauriOpen, save as tauriSave } from '@tauri-apps/plugin-dialog';
import { FileConflictError } from './FileConflictError';
import { getBinaryByteLength, isBinaryFileName } from './BrowserFileSystemAdapter';
import {
    getBaseName,
    joinPath,
    normalizeSlashes,
    type FileContent,
    type FileEntryNode,
    type IFileSystemAdapter,
    type ReadFileOptions,
    type ReadFileResult,
    type SaveDialogFilter,
    type WriteFileOptions,
    type WriteFileResult,
} from './IFileSystemAdapter';
import { useSettingsStore } from '../../stores/useSettingsStore';

export interface NativeFileStat {
    mtime: number;
    size?: number;
    isDirectory?: boolean;
    isFile?: boolean;
}

export interface NativeDirEntry {
    name: string;
    isDirectory: boolean;
    isFile?: boolean;
    children?: NativeDirEntry[];
}

export interface NativeFsDriver {
    pickDirectory(title?: string): Promise<string | null>;
    pickFiles?(title?: string, filters?: SaveDialogFilter[]): Promise<string[]>;
    pickSaveFile(defaultPath?: string, filters?: SaveDialogFilter[]): Promise<string | null>;
    readTextFile(path: string): Promise<string>;
    readBinaryFile(path: string): Promise<Uint8Array>;
    writeTextFile(path: string, content: string): Promise<void>;
    writeBinaryFile(path: string, content: Uint8Array): Promise<void>;
    stat(path: string): Promise<NativeFileStat>;
    exists(path: string): Promise<boolean>;
    readDir(path: string): Promise<NativeDirEntry[]>;
    mkdir(path: string, recursive?: boolean): Promise<void>;
    rename(oldPath: string, newPath: string): Promise<void>;
    remove(path: string, recursive?: boolean): Promise<void>;
}

const IGNORED_DIRECTORY_NAMES = new Set(['.git', '.studio', 'node_modules', '.DS_Store', '.trash']);

function isIgnoredNativeEntry(name: string): boolean {
    if (IGNORED_DIRECTORY_NAMES.has(name)) return true;
    return useSettingsStore.getState().files.ignoredFolders.includes(name);
}

function parseTimestamp(rawMtime: unknown): number {
    if (typeof rawMtime === 'number' && Number.isFinite(rawMtime)) {
        return rawMtime;
    }
    if (typeof rawMtime === 'string') {
        const parsed = Date.parse(rawMtime);
        if (!Number.isNaN(parsed)) return parsed;
    }
    if (rawMtime instanceof Date) {
        return rawMtime.getTime();
    }
    return Date.now();
}

/**
 * Default driver that communicates with Tauri v2's native fs & dialog plugins
 * (or a window-injected native driver if provided).
 */
export function createDefaultNativeFsDriver(): NativeFsDriver {
    const getCustomDriver = (): NativeFsDriver | null => {
        if (typeof window === 'undefined') return null;
        const win = window as unknown as Record<string, unknown>;
        return (win.__WRITING_STUDIO_NATIVE_FS__ as NativeFsDriver) ?? null;
    };

    return {
        async pickDirectory(title = 'Open Manuscript Workspace'): Promise<string | null> {
            const custom = getCustomDriver();
            if (custom) return custom.pickDirectory(title);
            const result = await tauriOpen({
                directory: true,
                multiple: false,
                title,
            });
            return typeof result === 'string' ? normalizeSlashes(result) : null;
        },

        async pickFiles(title = 'Select Files', filters?: SaveDialogFilter[]): Promise<string[]> {
            const custom = getCustomDriver();
            if (custom?.pickFiles) return custom.pickFiles(title, filters);
            const result = await tauriOpen({
                directory: false,
                multiple: true,
                title,
                filters,
            });
            if (Array.isArray(result)) {
                return result
                    .filter((item): item is string => typeof item === 'string')
                    .map(normalizeSlashes);
            }
            return typeof result === 'string' ? [normalizeSlashes(result)] : [];
        },

        async pickSaveFile(defaultPath?: string, filters?: SaveDialogFilter[]): Promise<string | null> {
            const custom = getCustomDriver();
            if (custom) return custom.pickSaveFile(defaultPath, filters);
            const result = await tauriSave({
                defaultPath,
                filters,
            });
            return typeof result === 'string' ? normalizeSlashes(result) : null;
        },

        async readTextFile(path: string): Promise<string> {
            const custom = getCustomDriver();
            if (custom) return custom.readTextFile(path);
            return tauriReadTextFile(path);
        },

        async readBinaryFile(path: string): Promise<Uint8Array> {
            const custom = getCustomDriver();
            if (custom) return custom.readBinaryFile(path);
            return tauriReadFile(path);
        },

        async writeTextFile(path: string, content: string): Promise<void> {
            const custom = getCustomDriver();
            if (custom) return custom.writeTextFile(path, content);
            await tauriWriteTextFile(path, content);
        },

        async writeBinaryFile(path: string, content: Uint8Array): Promise<void> {
            const custom = getCustomDriver();
            if (custom) return custom.writeBinaryFile(path, content);
            await tauriWriteFile(path, content);
        },

        async stat(path: string): Promise<NativeFileStat> {
            const custom = getCustomDriver();
            if (custom) return custom.stat(path);
            const info = await tauriStat(path);
            return {
                mtime: parseTimestamp(info.mtime),
                size: info.size,
                isDirectory: info.isDirectory,
                isFile: info.isFile,
            };
        },

        async exists(path: string): Promise<boolean> {
            const custom = getCustomDriver();
            if (custom) return custom.exists(path);
            return tauriExists(path);
        },

        async readDir(path: string): Promise<NativeDirEntry[]> {
            const custom = getCustomDriver();
            if (custom) return custom.readDir(path);
            const entries = await tauriReadDir(path);
            return entries.map((e) => ({
                name: e.name,
                isDirectory: e.isDirectory,
                isFile: e.isFile,
            }));
        },

        async mkdir(path: string, recursive = true): Promise<void> {
            const custom = getCustomDriver();
            if (custom) return custom.mkdir(path, recursive);
            await tauriMkdir(path, { recursive });
        },

        async rename(oldPath: string, newPath: string): Promise<void> {
            const custom = getCustomDriver();
            if (custom) return custom.rename(oldPath, newPath);
            await tauriRename(oldPath, newPath);
        },

        async remove(path: string, recursive = false): Promise<void> {
            const custom = getCustomDriver();
            if (custom) return custom.remove(path, recursive);
            await tauriRemove(path, { recursive });
        },
    };
}

function resolveTargetPath(target: unknown, pathHint?: string): string {
    if (typeof target === 'string' && target.trim().length > 0) {
        return normalizeSlashes(target);
    }
    if (target && typeof target === 'object') {
        const obj = target as Record<string, unknown>;
        if (typeof obj.absolutePath === 'string' && obj.absolutePath.trim().length > 0) {
            return normalizeSlashes(obj.absolutePath);
        }
        if (typeof obj.path === 'string' && obj.path.trim().length > 0) {
            return normalizeSlashes(obj.path);
        }
    }
    if (typeof pathHint === 'string' && pathHint.trim().length > 0) {
        return normalizeSlashes(pathHint);
    }
    throw new Error('Invalid file path provided to NativeFileSystemAdapter');
}

async function toUint8Array(content: FileContent): Promise<Uint8Array> {
    if (content instanceof Uint8Array) return content;
    if (content instanceof ArrayBuffer) return new Uint8Array(content);
    if (content instanceof Blob) {
        if (typeof content.arrayBuffer === 'function') {
            const buf = await content.arrayBuffer();
            return new Uint8Array(buf);
        }
        const text = await content.text();
        return new TextEncoder().encode(text);
    }
    if (typeof content === 'string') {
        return new TextEncoder().encode(content);
    }
    return new Uint8Array(0);
}

export class NativeFileSystemAdapter implements IFileSystemAdapter {
    readonly kind = 'native' as const;
    private driver: NativeFsDriver;
    private writeLocks: Map<string, Promise<unknown>> = new Map();

    constructor(driver?: NativeFsDriver) {
        this.driver = driver ?? createDefaultNativeFsDriver();
    }

    setDriver(driver: NativeFsDriver): void {
        this.driver = driver;
    }

    async pickDirectory(title?: string): Promise<string | null> {
        return this.driver.pickDirectory(title);
    }

    async pickFiles(title?: string, filters?: SaveDialogFilter[]): Promise<string[]> {
        if (typeof this.driver.pickFiles === 'function') {
            return this.driver.pickFiles(title, filters);
        }
        return [];
    }

    async pickSaveFile(defaultPath?: string, filters?: SaveDialogFilter[]): Promise<string | null> {
        return this.driver.pickSaveFile(defaultPath, filters);
    }

    async exists(targetPath: string): Promise<boolean> {
        return this.driver.exists(normalizeSlashes(targetPath));
    }

    async getLastModified(target: unknown): Promise<number> {
        const filePath = resolveTargetPath(target);
        const statInfo = await this.driver.stat(filePath);
        return statInfo.mtime;
    }

    async readFile(target: unknown, options?: ReadFileOptions): Promise<ReadFileResult> {
        const filePath = resolveTargetPath(target);
        const fileName = getBaseName(filePath);
        const shouldReadBinary = options?.binary ?? isBinaryFileName(fileName);

        let lastModified = Date.now();
        try {
            const statInfo = await this.driver.stat(filePath);
            lastModified = statInfo.mtime || Date.now();
        } catch {
            // Proceed to read and let read throw if file does not exist
        }

        if (shouldReadBinary) {
            const bytes = await this.driver.readBinaryFile(filePath);
            const copy = new Uint8Array(bytes.byteLength);
            copy.set(bytes);
            return {
                content: '',
                binaryContent: copy.buffer,
                isBinary: true,
                lastModified,
            };
        }

        const content = await this.driver.readTextFile(filePath);
        return {
            content,
            isBinary: false,
            lastModified,
        };
    }

    async writeFile(
        target: unknown,
        content: FileContent,
        options?: WriteFileOptions,
        pathHint?: string
    ): Promise<WriteFileResult> {
        if (content === null || content === undefined) {
            throw new Error('Cannot write null or undefined content to disk');
        }

        const filePath = resolveTargetPath(target, pathHint);

        // Guard against 0-byte binary container corruption
        if (isBinaryFileName(filePath) && !options?.allowEmptyBinary) {
            const byteLen = getBinaryByteLength(content);
            if (byteLen === 0 || (typeof content === 'string' && content.length === 0)) {
                throw new Error(`Refusing to write empty 0-byte payload to binary file "${filePath}"`);
            }
        }

        // Serialize concurrent writes to the same file path
        const previousLock = this.writeLocks.get(filePath) ?? Promise.resolve();
        const operation = previousLock
            .catch(() => {})
            .then(() => this.performWrite(filePath, content, options));

        this.writeLocks.set(filePath, operation);
        try {
            return await operation;
        } finally {
            if (this.writeLocks.get(filePath) === operation) {
                this.writeLocks.delete(filePath);
            }
        }
    }

    private async performWrite(
        filePath: string,
        content: FileContent,
        options?: WriteFileOptions
    ): Promise<WriteFileResult> {
        // Optimistic concurrency conflict check
        if (options?.expectedLastModified && !options.force) {
            let fileExists = false;
            try {
                fileExists = await this.driver.exists(filePath);
            } catch {
                fileExists = false;
            }
            if (fileExists) {
                const statInfo = await this.driver.stat(filePath);
                const diskModified = statInfo.mtime || 0;
                if (diskModified > options.expectedLastModified) {
                    throw new FileConflictError(
                        filePath,
                        diskModified,
                        options.expectedLastModified
                    );
                }
            }
        }

        if (typeof content === 'string' && !isBinaryFileName(filePath)) {
            await this.driver.writeTextFile(filePath, content);
        } else {
            const bytes = await toUint8Array(content);
            await this.driver.writeBinaryFile(filePath, bytes);
        }

        let newLastModified = Date.now();
        try {
            const updatedStat = await this.driver.stat(filePath);
            newLastModified = updatedStat.mtime || Date.now();
        } catch {
            // Fallback to current timestamp
        }

        return {
            success: true,
            newLastModified,
        };
    }

    async readDirectoryTree(rootPath: string): Promise<FileEntryNode> {
        const cleanRoot = normalizeSlashes(rootPath);
        const rootName = getBaseName(cleanRoot) || cleanRoot;

        const walk = async (currentAbsPath: string, relativePrefix: string): Promise<FileEntryNode[]> => {
            const rawEntries = await this.driver.readDir(currentAbsPath);
            const nodes: FileEntryNode[] = [];

            for (const entry of rawEntries) {
                if (!entry.name || isIgnoredNativeEntry(entry.name)) {
                    continue;
                }
                const entryAbsPath = joinPath(currentAbsPath, entry.name);
                const entryRelPath = relativePrefix ? `${relativePrefix}/${entry.name}` : entry.name;

                if (entry.isDirectory) {
                    const children = await walk(entryAbsPath, entryRelPath);
                    nodes.push({
                        name: entry.name,
                        path: entryRelPath,
                        absolutePath: entryAbsPath,
                        isDirectory: true,
                        children,
                    });
                } else {
                    nodes.push({
                        name: entry.name,
                        path: entryRelPath,
                        absolutePath: entryAbsPath,
                        isDirectory: false,
                    });
                }
            }

            nodes.sort((a, b) => {
                if (a.isDirectory === b.isDirectory) {
                    return a.name.localeCompare(b.name);
                }
                return a.isDirectory ? -1 : 1;
            });

            return nodes;
        };

        const children = await walk(cleanRoot, '');
        return {
            name: rootName,
            path: '',
            absolutePath: cleanRoot,
            isDirectory: true,
            children,
        };
    }

    async createFile(parentDirPath: string, name: string, initialContent: FileContent = ''): Promise<string> {
        const targetPath = joinPath(parentDirPath, name);
        if (await this.driver.exists(targetPath)) {
            throw new Error('A file with this name already exists.');
        }

        if (isBinaryFileName(name)) {
            const bytes = await toUint8Array(initialContent);
            await this.driver.writeBinaryFile(targetPath, bytes);
        } else {
            const text = typeof initialContent === 'string' ? initialContent : '';
            await this.driver.writeTextFile(targetPath, text);
        }
        return targetPath;
    }

    async createDirectory(parentDirPath: string, name: string): Promise<string> {
        const targetPath = joinPath(parentDirPath, name);
        if (await this.driver.exists(targetPath)) {
            throw new Error('A folder with this name already exists.');
        }
        await this.driver.mkdir(targetPath, true);
        return targetPath;
    }

    async renameEntry(oldPath: string, newPath: string, isFolder = false): Promise<void> {
        const cleanOld = normalizeSlashes(oldPath);
        const cleanNew = normalizeSlashes(newPath);
        if (await this.driver.exists(cleanNew)) {
            throw new Error(
                isFolder
                    ? 'A folder with this name already exists.'
                    : 'A file with this name already exists.'
            );
        }
        await this.driver.rename(cleanOld, cleanNew);
    }

    async deleteEntry(targetPath: string, recursive = false): Promise<void> {
        await this.driver.remove(normalizeSlashes(targetPath), recursive);
    }

    async ensureDirectory(targetPath: string): Promise<string> {
        const clean = normalizeSlashes(targetPath);
        if (!(await this.driver.exists(clean))) {
            await this.driver.mkdir(clean, true);
        }
        return clean;
    }

    async readDirEntries(targetPath: string): Promise<NativeDirEntry[]> {
        return this.driver.readDir(normalizeSlashes(targetPath));
    }

    async copyFileEntry(srcPath: string, destPath: string): Promise<void> {
        const cleanSrc = normalizeSlashes(srcPath);
        const cleanDest = normalizeSlashes(destPath);
        if (await this.driver.exists(cleanDest)) {
            throw new Error('A file with this name already exists.');
        }
        const bytes = await this.driver.readBinaryFile(cleanSrc);
        await this.driver.writeBinaryFile(cleanDest, bytes);
    }

    async copyDirectoryEntry(srcDir: string, destDir: string): Promise<void> {
        const cleanSrc = normalizeSlashes(srcDir);
        const cleanDest = normalizeSlashes(destDir);
        if (await this.driver.exists(cleanDest)) {
            throw new Error('A folder with this name already exists.');
        }
        await this.driver.mkdir(cleanDest, true);
        const entries = await this.driver.readDir(cleanSrc);
        for (const entry of entries) {
            if (!entry.name || isIgnoredNativeEntry(entry.name)) continue;
            const childSrc = joinPath(cleanSrc, entry.name);
            const childDest = joinPath(cleanDest, entry.name);
            if (entry.isDirectory) {
                await this.copyDirectoryEntry(childSrc, childDest);
            } else {
                const bytes = await this.driver.readBinaryFile(childSrc);
                await this.driver.writeBinaryFile(childDest, bytes);
            }
        }
    }
}

export async function revealInOSExplorer(absPath: string): Promise<void> {
    if (!absPath) return;
    await invoke('reveal_in_explorer', { path: absPath });
}

export const nativeFileSystemAdapter = new NativeFileSystemAdapter();
