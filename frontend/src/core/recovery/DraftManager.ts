import type { CanonicalDocument } from '../../features/formats/CanonicalDocument';

export interface DraftRecord {
    filePath: string;
    content: string;
    timestamp: number;
    diskBaselineTimestamp: number;
    canonicalContent?: CanonicalDocument;
    isBinary?: boolean;
}

export interface SaveDraftOptions {
    canonicalContent?: CanonicalDocument;
    isBinary?: boolean;
}

const DB_NAME = 'writing_studio_drafts';
const DB_VERSION = 1;
const STORE_NAME = 'drafts';

export class DraftManager {
    private dbPromise: Promise<IDBDatabase> | null = null;

    private getDB(): Promise<IDBDatabase> {
        if (!this.dbPromise) {
            this.dbPromise = new Promise((resolve, reject) => {
                if (typeof indexedDB === 'undefined') {
                    reject(new Error('IndexedDB is not supported in this environment'));
                    return;
                }
                const request = indexedDB.open(DB_NAME, DB_VERSION);
                request.onupgradeneeded = () => {
                    const db = request.result;
                    if (!db.objectStoreNames.contains(STORE_NAME)) {
                        db.createObjectStore(STORE_NAME, { keyPath: 'filePath' });
                    }
                };
                request.onsuccess = () => resolve(request.result);
                request.onerror = () => reject(request.error);
            });
        }
        return this.dbPromise;
    }

    async saveDraft(
        filePath: string,
        content: string,
        baselineTimestamp: number,
        options?: SaveDraftOptions
    ): Promise<void> {
        try {
            const db = await this.getDB();
            return new Promise((resolve, reject) => {
                const transaction = db.transaction(STORE_NAME, 'readwrite');
                const store = transaction.objectStore(STORE_NAME);
                const record: DraftRecord = {
                    filePath,
                    content,
                    timestamp: Date.now(),
                    diskBaselineTimestamp: baselineTimestamp,
                    ...(options?.canonicalContent !== undefined ? { canonicalContent: options.canonicalContent } : {}),
                    ...(options?.isBinary !== undefined ? { isBinary: options.isBinary } : {}),
                };
                const request = store.put(record);
                request.onsuccess = () => resolve();
                request.onerror = () => reject(request.error);
            });
        } catch (err) {
            console.warn('Failed to save draft in IndexedDB', err);
        }
    }

    async getDraft(filePath: string): Promise<DraftRecord | null> {
        try {
            const db = await this.getDB();
            return new Promise((resolve, reject) => {
                const transaction = db.transaction(STORE_NAME, 'readonly');
                const store = transaction.objectStore(STORE_NAME);
                const request = store.get(filePath);
                request.onsuccess = () => resolve(request.result || null);
                request.onerror = () => reject(request.error);
            });
        } catch (err) {
            console.warn('Failed to get draft from IndexedDB', err);
            return null;
        }
    }

    async clearDraft(filePath: string): Promise<void> {
        try {
            const db = await this.getDB();
            return new Promise((resolve, reject) => {
                const transaction = db.transaction(STORE_NAME, 'readwrite');
                const store = transaction.objectStore(STORE_NAME);
                const request = store.delete(filePath);
                request.onsuccess = () => resolve();
                request.onerror = () => reject(request.error);
            });
        } catch (err) {
            console.warn('Failed to clear draft from IndexedDB', err);
        }
    }

    async getAllDrafts(): Promise<DraftRecord[]> {
        try {
            const db = await this.getDB();
            return new Promise((resolve, reject) => {
                const transaction = db.transaction(STORE_NAME, 'readonly');
                const store = transaction.objectStore(STORE_NAME);
                const request = store.getAll();
                request.onsuccess = () => resolve(request.result || []);
                request.onerror = () => reject(request.error);
            });
        } catch (err) {
            console.warn('Failed to get all drafts from IndexedDB', err);
            return [];
        }
    }
}

export const draftManager = new DraftManager();
