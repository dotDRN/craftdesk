import { browserFileSystemAdapter } from './BrowserFileSystemAdapter';
import { isDesktopRuntime, type IFileSystemAdapter } from './IFileSystemAdapter';
import { nativeFileSystemAdapter } from './NativeFileSystemAdapter';

let adapterOverride: IFileSystemAdapter | null = null;

/**
 * Allows overriding the active filesystem adapter in unit and integration tests.
 */
export function setFileSystemAdapterOverride(adapter: IFileSystemAdapter | null): void {
    adapterOverride = adapter;
}

/**
 * Returns the active filesystem adapter for the current runtime (or a target file object).
 * - If an explicit test override is set, returns the override.
 * - If a target has a browser FileSystemFileHandle (`getFile` / `createWritable`), uses BrowserFileSystemAdapter.
 * - If a target is a native path string or has `absolutePath`, or if running in Tauri desktop runtime, uses NativeFileSystemAdapter.
 */
export function getFileSystemAdapter(target?: any): IFileSystemAdapter {
    if (adapterOverride) return adapterOverride;

    if (target) {
        if (typeof target === 'string') {
            return nativeFileSystemAdapter;
        }
        if (typeof target === 'object') {
            if (typeof target.getFile === 'function' || typeof target.createWritable === 'function') {
                return browserFileSystemAdapter;
            }
            if (
                target.handle &&
                (typeof target.handle.getFile === 'function' ||
                    typeof target.handle.createWritable === 'function')
            ) {
                return browserFileSystemAdapter;
            }
            if (typeof target.absolutePath === 'string' && target.absolutePath.length > 0) {
                return nativeFileSystemAdapter;
            }
        }
    }

    return isDesktopRuntime() ? nativeFileSystemAdapter : browserFileSystemAdapter;
}

/**
 * Checks whether a workspace file tab has a writable backing target (either a native OS path
 * or a browser FileSystemFileHandle with createWritable).
 */
export function hasWritableFileTarget(file: {
    absolutePath?: string;
    handle?: any;
} | null | undefined): boolean {
    if (!file) return false;
    if (typeof file.absolutePath === 'string' && file.absolutePath.trim().length > 0) {
        return true;
    }
    if (file.handle && typeof file.handle.createWritable === 'function') {
        return true;
    }
    return false;
}

/**
 * Checks whether a workspace file tab has a readable backing target (either a native OS path
 * or a browser FileSystemFileHandle with getFile).
 */
export function hasReadableFileTarget(file: {
    absolutePath?: string;
    handle?: any;
} | null | undefined): boolean {
    if (!file) return false;
    if (typeof file.absolutePath === 'string' && file.absolutePath.trim().length > 0) {
        return true;
    }
    if (file.handle && typeof file.handle.getFile === 'function') {
        return true;
    }
    return false;
}

/**
 * Resolves the underlying target to pass to `adapter.readFile` / `adapter.writeFile` / `adapter.getLastModified`.
 */
export function resolveFileTarget(file: {
    absolutePath?: string;
    handle?: any;
    path?: string;
}): any {
    if (
        file.handle &&
        (typeof file.handle.getFile === 'function' ||
            typeof file.handle.createWritable === 'function')
    ) {
        return file.handle;
    }
    if (typeof file.absolutePath === 'string' && file.absolutePath.trim().length > 0) {
        return file.absolutePath;
    }
    return file.handle ?? file.path;
}
