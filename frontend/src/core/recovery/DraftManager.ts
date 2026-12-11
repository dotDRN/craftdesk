import type { CanonicalDocument } from '../../features/formats/CanonicalDocument';

export interface DraftRecord {
    storageKey?: string;
    projectScope?: string;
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
const DB_VERSION = 2;
const STORE_NAME = 'drafts';

export class DraftManager {
    private dbPromise: Promise<IDBDatabase> | null = null;
    private currentScope = 'default';

    setProjectScope(scope: string | null): void {
        const trimmed = scope?.trim();
        this.currentScope = trimmed || 'default';
    }

    getProjectScope(): string {
        return this.currentScope;
    }

    private scopedKey(filePath: string): string {
        return `${this.currentScope}::${filePath}`;
    }

    private getDB(): Promise<IDBDatabase> {
        if (!this.dbPromise) {
            this.dbPromise = new Promise((resolve, reject) => {
                if (typeof indexedDB === 'undefined') {
                    reject(new Error('IndexedDB is not supported in this environment'));
                    return;
                }
                const request = indexedDB.open(DB_NAME, DB_VERSION);
                request.onupgradeneeded = (event) => {
                    const db = request.result;
                    const oldVersion = event.oldVersion || 0;
                    if (oldVersion < 2 && db.objectStoreNames.contains(STORE_NAME)) {
                        db.deleteObjectStore(STORE_NAME);
                    }
                    if (!db.objectStoreNames.contains(STORE_NAME)) {
                        db.createObjectStore(STORE_NAME, { keyPath: 'storageKey' });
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
            const key = this.scopedKey(filePath);
            return new Promise((resolve, reject) => {
                const transaction = db.transaction(STORE_NAME, 'readwrite');
                const store = transaction.objectStore(STORE_NAME);
                const record: DraftRecord = {
                    storageKey: key,
                    projectScope: this.currentScope,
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
            const key = this.scopedKey(filePath);
            return new Promise((resolve, reject) => {
                const transaction = db.transaction(STORE_NAME, 'readonly');
                const store = transaction.objectStore(STORE_NAME);
                const request = store.get(key);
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
            const key = this.scopedKey(filePath);
            return new Promise((resolve, reject) => {
                const transaction = db.transaction(STORE_NAME, 'readwrite');
                const store = transaction.objectStore(STORE_NAME);
                const request = store.delete(key);
                request.onsuccess = () => resolve();
                request.onerror = () => reject(request.error);
            });
        } catch (err) {
            console.warn('Failed to clear draft from IndexedDB', err);
        }
    }

    async getAllDrafts(): Promise<DraftRecord[]> {
        return this.getAllDraftsForScope(this.currentScope);
    }

    async getAllDraftsForScope(scope: string): Promise<DraftRecord[]> {
        const cleanScope = scope?.trim() || 'default';
        try {
            const db = await this.getDB();
            return new Promise((resolve, reject) => {
                const transaction = db.transaction(STORE_NAME, 'readonly');
                const store = transaction.objectStore(STORE_NAME);
                const request = store.getAll();
                request.onsuccess = () => {
                    const all = (request.result || []) as DraftRecord[];
                    resolve(
                        all.filter(
                            (d) => (d.projectScope || 'default') === cleanScope
                        )
                    );
                };
                request.onerror = () => reject(request.error);
            });
        } catch (err) {
            console.warn('Failed to get drafts from IndexedDB', err);
            return [];
        }
    }

    async clearAllDraftsForScope(scope: string): Promise<number> {
        const cleanScope = scope?.trim() || 'default';
        try {
            const drafts = await this.getAllDraftsForScope(cleanScope);
            if (drafts.length === 0) return 0;
            const db = await this.getDB();
            return new Promise((resolve, reject) => {
                const transaction = db.transaction(STORE_NAME, 'readwrite');
                const store = transaction.objectStore(STORE_NAME);
                for (const d of drafts) {
                    const key = d.storageKey || `${cleanScope}::${d.filePath}`;
                    store.delete(key);
                }
                transaction.oncomplete = () => resolve(drafts.length);
                transaction.onerror = () => reject(transaction.error);
            });
        } catch (err) {
            console.warn('Failed to clear drafts from IndexedDB', err);
            return 0;
        }
    }

    async getAllDraftScopes(): Promise<Array<{ scope: string; count: number; estimatedBytes: number }>> {
        try {
            const db = await this.getDB();
            return new Promise((resolve, reject) => {
                const transaction = db.transaction(STORE_NAME, 'readonly');
                const store = transaction.objectStore(STORE_NAME);
                const request = store.getAll();
                request.onsuccess = () => {
                    const all = (request.result || []) as DraftRecord[];
                    const map = new Map<string, { count: number; estimatedBytes: number }>();
                    for (const d of all) {
                        const scope = d.projectScope || 'default';
                        const entry = map.get(scope) || { count: 0, estimatedBytes: 0 };
                        entry.count += 1;
                        entry.estimatedBytes += (d.content || '').length * 2;
                        map.set(scope, entry);
                    }
                    resolve(
                        Array.from(map.entries()).map(([scope, stats]) => ({
                            scope,
                            count: stats.count,
                            estimatedBytes: stats.estimatedBytes,
                        }))
                    );
                };
                request.onerror = () => reject(request.error);
            });
        } catch (err) {
            console.warn('Failed to inspect draft scopes in IndexedDB', err);
            return [];
        }
    }
}

export const draftManager = new DraftManager();
