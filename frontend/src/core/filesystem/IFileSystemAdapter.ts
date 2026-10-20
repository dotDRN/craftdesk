export type FileContent = string | ArrayBuffer | Uint8Array | Blob;

export interface ReadFileOptions {
    binary?: boolean;
}

export interface ReadFileResult {
    content: string;
    binaryContent?: ArrayBuffer;
    isBinary: boolean;
    lastModified: number;
}

export interface WriteFileOptions {
    expectedLastModified?: number;
    force?: boolean;
    allowEmptyBinary?: boolean;
}

export interface WriteFileResult {
    success: boolean;
    newLastModified: number;
}

export interface FileEntryNode {
    name: string;
    path: string;          // Relative workspace path: e.g. "Chapters/Chapter 1.md"
    absolutePath: string;  // Full OS path: e.g. "D:/Novels/Book1/Chapters/Chapter 1.md"
    isDirectory: boolean;
    lastModified?: number;
    size?: number;
    children?: FileEntryNode[];
}

export interface SaveDialogFilter {
    name: string;
    extensions: string[];
}

export interface IFileSystemAdapter {
    readonly kind: 'native' | 'browser';
    readFile(target: any, options?: ReadFileOptions): Promise<ReadFileResult>;
    writeFile(
        target: any,
        content: FileContent,
        options?: WriteFileOptions,
        pathHint?: string
    ): Promise<WriteFileResult>;
    getLastModified?(target: any): Promise<number>;
}

/**
 * Detects whether the application is currently executing inside a Tauri desktop shell.
 */
export function isDesktopRuntime(): boolean {
    if (typeof window === 'undefined') return false;
    const win = window as unknown as Record<string, unknown>;
    return Boolean(
        win.__TAURI_INTERNALS__ ||
        win.__TAURI__ ||
        win.__WRITING_STUDIO_NATIVE_FS__
    );
}

/**
 * Normalizes OS paths to forward-slash separators for consistent cross-platform path handling.
 */
export function normalizeSlashes(rawPath: string): string {
    return rawPath.replace(/\\/g, '/').replace(/\/+$/, '');
}

/**
 * Joins a parent directory path and a child segment using forward slashes.
 */
export function joinPath(parentPath: string, childName: string): string {
    const cleanParent = normalizeSlashes(parentPath);
    const cleanChild = childName.replace(/^[\\/]+/, '');
    if (!cleanParent) return cleanChild;
    return `${cleanParent}/${cleanChild}`;
}

/**
 * Extracts the parent directory path from a full path.
 */
export function getParentPath(fullPath: string): string {
    const normalized = normalizeSlashes(fullPath);
    const lastSlash = normalized.lastIndexOf('/');
    if (lastSlash <= 0) return '';
    return normalized.substring(0, lastSlash);
}

/**
 * Extracts the basename (file or folder name) from a path.
 */
export function getBaseName(fullPath: string): string {
    const normalized = normalizeSlashes(fullPath);
    const lastSlash = normalized.lastIndexOf('/');
    return lastSlash === -1 ? normalized : normalized.substring(lastSlash + 1);
}
