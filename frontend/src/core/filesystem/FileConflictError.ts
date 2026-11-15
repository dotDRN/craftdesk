export class FileConflictError extends Error {
    path: string;
    diskModified: number;
    expectedModified: number;

    constructor(
        path: string,
        diskModified: number,
        expectedModified: number
    ) {
        super(`File conflict detected for: ${path}`);
        this.name = 'FileConflictError';
        this.path = path;
        this.diskModified = diskModified;
        this.expectedModified = expectedModified;
        Object.setPrototypeOf(this, FileConflictError.prototype);
    }
}
