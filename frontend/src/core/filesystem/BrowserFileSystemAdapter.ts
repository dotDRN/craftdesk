import { FileConflictError } from './FileConflictError';

export interface ReadFileResult {
    content: string;
    lastModified: number;
}

export interface WriteFileOptions {
    expectedLastModified?: number;
    force?: boolean;
}

export interface WriteFileResult {
    success: boolean;
    newLastModified: number;
}

export class BrowserFileSystemAdapter {
    /**
     * Reads a file handle and returns its text content along with lastModified timestamp.
     */
    async readFile(handle: any): Promise<ReadFileResult> {
        if (!handle || typeof handle.getFile !== 'function') {
            throw new Error('Invalid file handle provided to readFile');
        }
        const file = await handle.getFile();
        const content = await file.text();
        return {
            content,
            lastModified: file.lastModified || Date.now(),
        };
    }

    /**
     * Writes content to a file handle, enforcing conflict detection when expectedLastModified is supplied.
     */
    async writeFile(
        handle: any,
        content: string,
        options?: WriteFileOptions,
        path?: string
    ): Promise<WriteFileResult> {
        if (!handle || typeof handle.createWritable !== 'function') {
            throw new Error('Invalid file handle provided to writeFile');
        }

        const filePath = path || handle.name || 'unknown';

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

        // Commit write
        const writable = await handle.createWritable();
        await writable.write(content);
        await writable.close();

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
