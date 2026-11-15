import { FileConflictError } from './FileConflictError';
import type {
    FileContent,
    IFileSystemAdapter,
    ReadFileOptions,
    ReadFileResult,
    WriteFileOptions,
    WriteFileResult,
} from './IFileSystemAdapter';

export type {
    FileContent,
    ReadFileOptions,
    ReadFileResult,
    WriteFileOptions,
    WriteFileResult,
};

const BINARY_EXTENSIONS = new Set(['.docx', '.pdf', '.epub', '.odt', '.doc']);

export function isBinaryFileName(filename: string): boolean {
    if (!filename) return false;
    const dotIndex = filename.lastIndexOf('.');
    if (dotIndex === -1) return false;
    const ext = filename.substring(dotIndex).toLowerCase();
    return BINARY_EXTENSIONS.has(ext);
}

export function getBinaryByteLength(content: FileContent): number | null {
    if (content instanceof ArrayBuffer) return content.byteLength;
    if (content instanceof Uint8Array) return content.byteLength;
    if (content instanceof Blob) return content.size;
    return null;
}

export class BrowserFileSystemAdapter implements IFileSystemAdapter {
    readonly kind = 'browser' as const;
    private writeLocks: Map<string, Promise<unknown>> = new Map();

    async getLastModified(handle: any): Promise<number> {
        if (!handle || typeof handle.getFile !== 'function') {
            throw new Error('Invalid file handle provided to getLastModified');
        }
        const file = await handle.getFile();
        return file.lastModified || Date.now();
    }

    /**
     * Reads a file handle and returns its content (UTF-8 text or raw ArrayBuffer for binary files)
     * along with its lastModified timestamp.
     */
    async readFile(handle: any, options?: ReadFileOptions): Promise<ReadFileResult> {
        if (!handle || typeof handle.getFile !== 'function') {
            throw new Error('Invalid file handle provided to readFile');
        }
        const file = await handle.getFile();
        const fileName = file.name || handle.name || '';
        const shouldReadBinary = options?.binary ?? isBinaryFileName(fileName);
        const lastModified = file.lastModified || Date.now();

        if (shouldReadBinary) {
            let binaryContent: ArrayBuffer;
            if (typeof file.arrayBuffer === 'function') {
                binaryContent = await file.arrayBuffer();
            } else if (typeof file.text === 'function') {
                const rawText = await file.text();
                const encoded = new TextEncoder().encode(rawText);
                const copy = new Uint8Array(encoded.byteLength);
                copy.set(encoded);
                binaryContent = copy.buffer;
            } else {
                binaryContent = new ArrayBuffer(0);
            }

            return {
                content: '',
                binaryContent,
                isBinary: true,
                lastModified,
            };
        }

        const content = await file.text();
        return {
            content,
            isBinary: false,
            lastModified,
        };
    }

    /**
     * Writes content (string or binary buffer/Blob) to a file handle using a serialized per-path
     * lock and safe transactional stream closing/aborting, enforcing conflict detection when
     * expectedLastModified is supplied.
     */
    async writeFile(
        handle: any,
        content: FileContent,
        options?: WriteFileOptions,
        path?: string
    ): Promise<WriteFileResult> {
        if (!handle || typeof handle.createWritable !== 'function') {
            throw new Error('Invalid file handle provided to writeFile');
        }
        if (content === null || content === undefined) {
            throw new Error('Cannot write null or undefined content to disk');
        }

        const filePath = path || handle.name || 'unknown';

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
            .then(() => this.performWrite(handle, content, options, filePath));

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
        handle: any,
        content: FileContent,
        options: WriteFileOptions | undefined,
        filePath: string
    ): Promise<WriteFileResult> {
        // Check for conflict if expectedLastModified is specified and force is not set
        if (options?.expectedLastModified && !options.force) {
            if (typeof handle.getFile === 'function') {
                const freshFile = await handle.getFile();
                const diskModified = freshFile.lastModified || 0;
                if (diskModified > options.expectedLastModified) {
                    throw new FileConflictError(
                        filePath,
                        diskModified,
                        options.expectedLastModified
                    );
                }
            }
        }

        // Commit write via FileSystemWritableFileStream (atomic swap until close())
        const writable = await handle.createWritable();
        try {
            await writable.write(content);
            await writable.close();
        } catch (writeErr) {
            if (typeof writable.abort === 'function') {
                await writable.abort().catch(() => {});
            }
            throw writeErr;
        }

        // Retrieve the updated lastModified timestamp
        let newLastModified = Date.now();
        if (typeof handle.getFile === 'function') {
            try {
                const updatedFile = await handle.getFile();
                newLastModified = updatedFile.lastModified || Date.now();
            } catch {
                // Use fallback timestamp
            }
        }

        return {
            success: true,
            newLastModified,
        };
    }
}

export const browserFileSystemAdapter = new BrowserFileSystemAdapter();
