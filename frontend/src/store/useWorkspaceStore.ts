import { getFileSystemCapabilities } from '../features/workspace/FileSystemCapabilities';
import { get as idbGet, set as idbSet } from 'idb-keyval';
import { formatRegistry } from '../features/formats/FormatRegistry';
import { createEmptyDocument, type CanonicalDocument } from '../features/formats/CanonicalDocument';
import { draftManager, type DraftRecord } from '../core/recovery/DraftManager';
import { browserFileSystemAdapter } from '../core/filesystem/BrowserFileSystemAdapter';
import { create } from 'zustand';

export interface WorkspaceFile {
    id?: string;
    parentHandle: any;
    path: string; // e.g. "Chapter 1.md"
    name: string;
    handle: any; // FileSystemFileHandle
    canonicalContent?: CanonicalDocument;
    isDirty: boolean;
    cleanSnapshot?: string | null;
    diskBaselineTimestamp?: number;
    loadedLastModified?: number;
    isSaving?: boolean;
    saveError?: string | null;
}

export interface WorkspaceFolder {
    parentHandle: any | null;
    path: string;
    name: string;
    handle: any; // FileSystemDirectoryHandle
    children: (WorkspaceFile | WorkspaceFolder)[];
}

export interface DraftRecoveryState {
    file: WorkspaceFile;
    draft: DraftRecord;
    diskContent: string;
    diskBinaryContent?: ArrayBuffer;
    diskCanonicalContent?: CanonicalDocument;
    diskTimestamp: number;
}

export interface FileConflictState {
    file: WorkspaceFile;
    currentContent: string;
    currentBinaryContent?: ArrayBuffer | Uint8Array | Blob;
    currentCanonicalContent?: CanonicalDocument;
    diskModified: number;
    expectedModified: number;
}

interface WorkspaceStore {
    rootHandle: any | null;
    rootFolder: WorkspaceFolder | null;
    openTabs: WorkspaceFile[];
    activeTabPath: string | null;
    loading: boolean;
    error: string | null;
    pendingDraftRecovery: DraftRecoveryState | null;
    pendingConflict: FileConflictState | null;

    initWorkspace: () => Promise<void>;
    openWorkspace: () => Promise<void>;
    requestPermission: () => Promise<void>;
    refreshWorkspace: () => Promise<void>;
    openTab: (file: WorkspaceFile) => Promise<void>;
    resolveDraftRecovery: (restore: boolean) => Promise<void>;
    setPendingConflict: (conflict: FileConflictState | null) => void;
    resolveConflictSaveAsCopy: () => Promise<void>;
    resolveConflictReloadDisk: () => Promise<void>;
    resolveConflictOverwrite: () => Promise<void>;
    closeTab: (path: string) => void;
    setActiveTab: (path: string) => void;
    markDirty: (path: string, isDirty: boolean) => void;
    setTabSaving: (path: string, isSaving: boolean, error?: string | null) => void;
    updateCleanSnapshot: (path: string, cleanSnapshot: string, diskBaselineTimestamp?: number) => void;
    updateTabContent: (path: string, canonical: CanonicalDocument) => void;
    createFile: (parentFolder: WorkspaceFolder, name: string) => Promise<void>;
    createFolder: (parentFolder: WorkspaceFolder, name: string) => Promise<void>;
    renameFile: (file: WorkspaceFile, newName: string) => Promise<void>;
    renameFolder: (folder: WorkspaceFolder, newName: string) => Promise<void>;
    deleteFile: (file: WorkspaceFile) => Promise<void>;
    deleteFolder: (folder: WorkspaceFolder) => Promise<void>;
}

const findNodeByPath = (node: WorkspaceFolder, targetPath: string): WorkspaceFile | WorkspaceFolder | null => {
    if (node.path === targetPath) return node;
    for (const child of node.children) {
        if (child.path === targetPath) return child;
        if ('children' in child && targetPath.startsWith(child.path + '/')) {
            const found = findNodeByPath(child as WorkspaceFolder, targetPath);
            if (found) return found;
        }
    }
    return null;
};

const buildTree = async (dirHandle: any, parentPath = '', parentHandle: any | null = null): Promise<WorkspaceFolder> => {
    const children: (WorkspaceFile | WorkspaceFolder)[] = [];
    
    // @ts-ignore
    for await (const [name, handle] of dirHandle.entries()) {
        const path = parentPath ? `${parentPath}/${name}` : name;
        if (handle.kind === 'file') {
            children.push({ path, name, handle, parentHandle: dirHandle, isDirty: false });
        } else if (handle.kind === 'directory') {
            children.push(await buildTree(handle, path, dirHandle));
        }
    }

    // Sort folders first, then files
    children.sort((a, b) => {
        if (a.handle.kind === b.handle.kind) return a.name.localeCompare(b.name);
        return a.handle.kind === 'directory' ? -1 : 1;
    });

    return {
        path: parentPath,
        name: dirHandle.name,
        handle: dirHandle,
        parentHandle,
        children
    };
};

export const useWorkspaceStore = create<WorkspaceStore>((set, get) => ({
    rootHandle: null,
    rootFolder: null,
    openTabs: [],
    activeTabPath: null,
    loading: false,
    error: null,
    pendingDraftRecovery: null,
    pendingConflict: null,

    initWorkspace: async () => {
        set({ loading: true, error: null });
        try {
            const handle = await idbGet('workspace-root');
            if (handle) {
                // @ts-ignore
                const permission = await handle.queryPermission({ mode: 'readwrite' });
                if (permission === 'granted') {
                    const rootFolder = await buildTree(handle);
                    set({ rootHandle: handle, rootFolder, loading: false });
                } else {
                    set({ rootHandle: handle, loading: false, error: 'Permission required to restore workspace.' });
                }
            } else {
                set({ loading: false });
            }
        } catch (err: any) {
            set({ error: err.message, loading: false });
        }
    },

    openWorkspace: async () => {
        set({ loading: true, error: null });
        
        const caps = getFileSystemCapabilities();
        if (!caps.supported) {
            set({ error: caps.reason, loading: false });
            return;
        }

        try {
            // @ts-ignore
            const dirHandle = await window.showDirectoryPicker();
            
            await idbSet('workspace-root', dirHandle);
            const rootFolder = await buildTree(dirHandle);

            set({
                rootHandle: dirHandle,
                rootFolder,
                loading: false,
                openTabs: [],
                activeTabPath: null,
                pendingDraftRecovery: null,
                pendingConflict: null,
            });
        } catch (err: any) {
            if (err.name === 'AbortError') {
                set({ loading: false });
            } else if (err.name === 'SecurityError' || err.name === 'NotAllowedError') {
                set({ error: "Local file access permission was denied. Allow filesystem access and try again.", loading: false });
            } else {
                set({ error: err.message, loading: false });
            }
        }
    },

    requestPermission: async () => {
        const { rootHandle } = get();
        if (!rootHandle) return;
        try {
            // @ts-ignore
            const permission = await rootHandle.requestPermission({ mode: 'readwrite' });
            if (permission === 'granted') {
                const rootFolder = await buildTree(rootHandle);
                set({ rootFolder, error: null });
            }
        } catch (err: any) {
            set({ error: err.message });
        }
    },
    
    refreshWorkspace: async () => {
        const { rootHandle } = get();
        if (!rootHandle) return;
        try {
            const rootFolder = await buildTree(rootHandle);
            set({ rootFolder });
        } catch (err) {
            console.error("Failed to refresh workspace", err);
        }
    },

    openTab: async (file: WorkspaceFile) => {
        const state = get();
        const existingTab = state.openTabs.find(t => t.path === file.path);
        if (existingTab) {
            set({ activeTabPath: file.path });
            return;
        }

        const adapter = formatRegistry.getAdapterForExtension(file.name);
        const isBinaryFormat = Boolean(adapter?.isBinary);

        let diskContent = '';
        let diskBinaryContent: ArrayBuffer | undefined;
        let diskTimestamp = Date.now();
        if (file.handle && typeof file.handle.getFile === 'function') {
            try {
                const readResult = await browserFileSystemAdapter.readFile(file.handle, {
                    binary: isBinaryFormat,
                });
                diskContent = readResult.content;
                diskBinaryContent = readResult.binaryContent;
                diskTimestamp = readResult.lastModified;
            } catch (err) {
                console.warn('Failed to read file from disk handle', err);
            }
        }

        if (isBinaryFormat && adapter) {
            let canonicalContent: CanonicalDocument | undefined;
            if (diskBinaryContent && diskBinaryContent.byteLength > 0) {
                canonicalContent = await adapter.import(diskBinaryContent);
            } else {
                canonicalContent = createEmptyDocument();
            }
            const cleanSnapshot = JSON.stringify(canonicalContent);
            const draft = await draftManager.getDraft(file.path);
            const draftSnapshot = draft?.canonicalContent
                ? JSON.stringify(draft.canonicalContent)
                : draft?.content;

            if (draft && draftSnapshot && draftSnapshot !== cleanSnapshot) {
                set({
                    pendingDraftRecovery: {
                        file,
                        draft,
                        diskContent: cleanSnapshot,
                        diskBinaryContent,
                        diskCanonicalContent: canonicalContent,
                        diskTimestamp,
                    }
                });
                return;
            }

            if (draft) {
                await draftManager.clearDraft(file.path);
            }

            set({
                openTabs: [
                    ...state.openTabs,
                    {
                        ...file,
                        id: file.id || crypto.randomUUID(),
                        canonicalContent,
                        isDirty: false,
                        cleanSnapshot,
                        diskBaselineTimestamp: diskTimestamp,
                        loadedLastModified: diskTimestamp,
                    }
                ],
                activeTabPath: file.path
            });
            return;
        }

        const normalizedDiskContent = diskContent.replace(/\r\n/g, '\n');
        const draft = await draftManager.getDraft(file.path);
        if (draft && draft.content.replace(/\r\n/g, '\n') !== normalizedDiskContent) {
            set({
                pendingDraftRecovery: {
                    file,
                    draft,
                    diskContent: normalizedDiskContent,
                    diskTimestamp,
                }
            });
            return;
        }

        if (draft) {
            await draftManager.clearDraft(file.path);
        }

        let canonicalContent;
        if (adapter) {
            canonicalContent = await adapter.import(normalizedDiskContent);
        }
        
        set({
            openTabs: [
                ...state.openTabs,
                {
                    ...file,
                    id: file.id || crypto.randomUUID(),
                    canonicalContent,
                    isDirty: false,
                    cleanSnapshot: normalizedDiskContent,
                    diskBaselineTimestamp: diskTimestamp,
                    loadedLastModified: diskTimestamp,
                }
            ],
            activeTabPath: file.path
        });
    },

    resolveDraftRecovery: async (restore: boolean) => {
        const { pendingDraftRecovery, openTabs } = get();
        if (!pendingDraftRecovery) return;

        const { file, draft, diskContent, diskBinaryContent, diskCanonicalContent, diskTimestamp } = pendingDraftRecovery;
        const adapter = formatRegistry.getAdapterForExtension(file.name);
        const isBinaryFormat = Boolean(adapter?.isBinary);

        if (isBinaryFormat) {
            if (restore) {
                let canonicalContent = draft.canonicalContent;
                if (!canonicalContent && draft.content) {
                    try {
                        canonicalContent = JSON.parse(draft.content) as CanonicalDocument;
                    } catch {
                        canonicalContent = diskCanonicalContent;
                    }
                }
                set({
                    openTabs: [
                        ...openTabs.filter(t => t.path !== file.path),
                        {
                            ...file,
                            id: file.id || crypto.randomUUID(),
                            canonicalContent,
                            isDirty: true,
                            cleanSnapshot: diskContent,
                            diskBaselineTimestamp: diskTimestamp,
                            loadedLastModified: diskTimestamp,
                        }
                    ],
                    activeTabPath: file.path,
                    pendingDraftRecovery: null,
                });
            } else {
                await draftManager.clearDraft(file.path);
                let canonicalContent = diskCanonicalContent;
                if (!canonicalContent && adapter && diskBinaryContent) {
                    canonicalContent = await adapter.import(diskBinaryContent);
                }
                set({
                    openTabs: [
                        ...openTabs.filter(t => t.path !== file.path),
                        {
                            ...file,
                            id: file.id || crypto.randomUUID(),
                            canonicalContent,
                            isDirty: false,
                            cleanSnapshot: diskContent,
                            diskBaselineTimestamp: diskTimestamp,
                            loadedLastModified: diskTimestamp,
                        }
                    ],
                    activeTabPath: file.path,
                    pendingDraftRecovery: null,
                });
            }
            return;
        }

        if (restore) {
            const contentToLoad = draft.content.replace(/\r\n/g, '\n');
            let canonicalContent;
            if (adapter) {
                canonicalContent = await adapter.import(contentToLoad);
            }
            set({
                openTabs: [
                    ...openTabs.filter(t => t.path !== file.path),
                    {
                        ...file,
                        id: file.id || crypto.randomUUID(),
                        canonicalContent,
                        isDirty: true,
                        cleanSnapshot: diskContent,
                        diskBaselineTimestamp: diskTimestamp,
                        loadedLastModified: diskTimestamp,
                    }
                ],
                activeTabPath: file.path,
                pendingDraftRecovery: null,
            });
        } else {
            await draftManager.clearDraft(file.path);
            let canonicalContent;
            if (adapter) {
                canonicalContent = await adapter.import(diskContent);
            }
            set({
                openTabs: [
                    ...openTabs.filter(t => t.path !== file.path),
                    {
                        ...file,
                        id: file.id || crypto.randomUUID(),
                        canonicalContent,
                        isDirty: false,
                        cleanSnapshot: diskContent,
                        diskBaselineTimestamp: diskTimestamp,
                        loadedLastModified: diskTimestamp,
                    }
                ],
                activeTabPath: file.path,
                pendingDraftRecovery: null,
            });
        }
    },

    setPendingConflict: (conflict: FileConflictState | null) => {
        set({ pendingConflict: conflict });
    },

    resolveConflictSaveAsCopy: async () => {
        const { pendingConflict } = get();
        if (!pendingConflict) return;

        const { file, currentContent, currentBinaryContent, currentCanonicalContent } = pendingConflict;
        if (!file.parentHandle) throw new Error("Cannot save copy without parent handle.");

        const dotIndex = file.name.lastIndexOf('.');
        const baseName = dotIndex !== -1 ? file.name.substring(0, dotIndex) : file.name;
        const ext = dotIndex !== -1 ? file.name.substring(dotIndex) : '';
        const copyName = `${baseName}.conflict-${Date.now()}${ext}`;

        const adapter = formatRegistry.getAdapterForExtension(copyName);
        const canonicalToUse = currentCanonicalContent ?? file.canonicalContent;
        let payloadToWrite: string | ArrayBuffer | Uint8Array | Blob = currentBinaryContent ?? currentContent;
        if (adapter?.isBinary && !currentBinaryContent && canonicalToUse) {
            payloadToWrite = await adapter.export(canonicalToUse);
        }

        const newFileHandle = await file.parentHandle.getFileHandle(copyName, { create: true });
        const writeResult = await browserFileSystemAdapter.writeFile(
            newFileHandle,
            payloadToWrite,
            { force: true },
            copyName
        );

        await draftManager.clearDraft(file.path);
        await get().refreshWorkspace();

        const parts = file.path.split('/');
        parts.pop();
        parts.push(copyName);
        const newPath = parts.join('/');

        const canonicalContent = currentCanonicalContent
            ?? (adapter && !adapter.isBinary ? await adapter.import(currentContent) : file.canonicalContent);

        set(state => {
            const remainingTabs = state.openTabs.filter(t => t.path !== file.path);
            const newTab: WorkspaceFile = {
                id: crypto.randomUUID(),
                path: newPath,
                name: copyName,
                handle: newFileHandle,
                parentHandle: file.parentHandle,
                canonicalContent,
                isDirty: false,
                cleanSnapshot: currentContent,
                diskBaselineTimestamp: writeResult.newLastModified,
                loadedLastModified: writeResult.newLastModified,
            };
            return {
                openTabs: [...remainingTabs, newTab],
                activeTabPath: newPath,
                pendingConflict: null,
            };
        });
    },

    resolveConflictReloadDisk: async () => {
        const { pendingConflict, openTabs } = get();
        if (!pendingConflict) return;

        const { file } = pendingConflict;
        const adapter = formatRegistry.getAdapterForExtension(file.name);
        const isBinaryFormat = Boolean(adapter?.isBinary);

        const readResult = await browserFileSystemAdapter.readFile(file.handle, {
            binary: isBinaryFormat,
        });

        let canonicalContent: CanonicalDocument | undefined;
        let cleanSnapshot: string;

        if (isBinaryFormat && adapter) {
            canonicalContent = readResult.binaryContent
                ? await adapter.import(readResult.binaryContent)
                : createEmptyDocument();
            cleanSnapshot = JSON.stringify(canonicalContent);
        } else {
            cleanSnapshot = readResult.content.replace(/\r\n/g, '\n');
            canonicalContent = adapter ? await adapter.import(cleanSnapshot) : undefined;
        }

        set({
            openTabs: openTabs.map(t =>
                t.path === file.path
                    ? {
                        ...t,
                        id: crypto.randomUUID(),
                        canonicalContent,
                        isDirty: false,
                        cleanSnapshot,
                        diskBaselineTimestamp: readResult.lastModified,
                        loadedLastModified: readResult.lastModified,
                    }
                    : t
            ),
            pendingConflict: null,
        });

        await draftManager.clearDraft(file.path);
    },

    resolveConflictOverwrite: async () => {
        const { pendingConflict, updateCleanSnapshot } = get();
        if (!pendingConflict) return;

        const { file, currentContent, currentBinaryContent, currentCanonicalContent } = pendingConflict;
        const adapter = formatRegistry.getAdapterForExtension(file.name);
        const canonicalToUse = currentCanonicalContent ?? file.canonicalContent;
        let payloadToWrite: string | ArrayBuffer | Uint8Array | Blob = currentBinaryContent ?? currentContent;
        if (adapter?.isBinary && !currentBinaryContent && canonicalToUse) {
            payloadToWrite = await adapter.export(canonicalToUse);
        }

        const writeResult = await browserFileSystemAdapter.writeFile(
            file.handle,
            payloadToWrite,
            { force: true },
            file.path
        );

        updateCleanSnapshot(file.path, currentContent, writeResult.newLastModified);
        await draftManager.clearDraft(file.path);
        set({ pendingConflict: null });
    },

    closeTab: (path: string) => {
        set(state => {
            const newTabs = state.openTabs.filter(t => t.path !== path);
            let newActive = state.activeTabPath;
            if (newActive === path) {
                newActive = newTabs.length > 0 ? newTabs[newTabs.length - 1].path : null;
            }
            const pendingDraft = state.pendingDraftRecovery?.file.path === path ? null : state.pendingDraftRecovery;
            const pendingConflict = state.pendingConflict?.file.path === path ? null : state.pendingConflict;
            return {
                openTabs: newTabs,
                activeTabPath: newActive,
                pendingDraftRecovery: pendingDraft,
                pendingConflict: pendingConflict,
            };
        });
    },

    setActiveTab: (path: string) => {
        set({ activeTabPath: path });
    },
    
    markDirty: (path: string, isDirty: boolean) => {
        const tab = get().openTabs.find(t => t.path === path);
        if (tab && tab.isDirty === isDirty) return;
        set(state => ({
            openTabs: state.openTabs.map(t =>
                t.path === path ? { ...t, isDirty, saveError: isDirty ? t.saveError : null } : t
            )
        }));
    },

    setTabSaving: (path: string, isSaving: boolean, error?: string | null) => {
        set(state => ({
            openTabs: state.openTabs.map(t =>
                t.path === path
                    ? {
                        ...t,
                        isSaving,
                        saveError: error !== undefined ? error : (isSaving ? null : t.saveError),
                    }
                    : t
            )
        }));
    },

    updateCleanSnapshot: (path: string, cleanSnapshot: string, diskBaselineTimestamp?: number) => {
        const normalized = cleanSnapshot.replace(/\r\n/g, '\n');
        set(state => ({
            openTabs: state.openTabs.map(t =>
                t.path === path
                    ? {
                        ...t,
                        cleanSnapshot: normalized,
                        diskBaselineTimestamp: diskBaselineTimestamp ?? t.diskBaselineTimestamp,
                        loadedLastModified: diskBaselineTimestamp ?? t.loadedLastModified,
                        isDirty: false,
                        isSaving: false,
                        saveError: null,
                    }
                    : t
            )
        }));
    },
    
    updateTabContent: (path: string, canonical: CanonicalDocument) => {
        set(state => ({
            openTabs: state.openTabs.map(t => t.path === path ? { ...t, canonicalContent: canonical } : t)
        }));
    },

    createFile: async (parentFolder, name) => {
        try {
            try {
                await parentFolder.handle.getFileHandle(name);
                throw new Error("A file with this name already exists.");
            } catch (e: any) {
                if (e.name !== 'NotFoundError') throw e;
            }
            
            const newHandle = await parentFolder.handle.getFileHandle(name, { create: true });
            const adapter = formatRegistry.getAdapterForExtension(name);
            if (adapter?.isBinary && newHandle && typeof newHandle.createWritable === 'function') {
                const initialPayload = await adapter.export(createEmptyDocument());
                await browserFileSystemAdapter.writeFile(newHandle, initialPayload, { force: true }, name);
            }
            await get().refreshWorkspace();
            
            const isRoot = !parentFolder.parentHandle || parentFolder.path === '';
            const newPath = (!isRoot && parentFolder.path) ? `${parentFolder.path}/${name}` : name;
            await get().openTab({
                path: newPath,
                name: name,
                handle: newHandle,
                parentHandle: parentFolder.handle,
                isDirty: false
            });
        } catch (e: any) {
            throw new Error("Failed to create file: " + e.message);
        }
    },

    createFolder: async (parentFolder, name) => {
        try {
            try {
                await parentFolder.handle.getDirectoryHandle(name);
                throw new Error("A folder with this name already exists.");
            } catch (e: any) {
                if (e.name !== 'NotFoundError') throw e;
            }
            await parentFolder.handle.getDirectoryHandle(name, { create: true });
            await get().refreshWorkspace();
        } catch (e: any) {
            throw new Error("Failed to create folder: " + e.message);
        }
    },

    renameFile: async (file, newName) => {
        if (!file.parentHandle) throw new Error("Cannot rename root folder or unparented file.");
        try {
            try {
                await file.parentHandle.getFileHandle(newName);
                throw new Error("A file with this name already exists.");
            } catch (e: any) {
                if (e.name !== 'NotFoundError') throw e;
            }
            
            const oldFileHandle = file.handle;
            const newFileHandle = await file.parentHandle.getFileHandle(newName, { create: true });
            
            const oldFileObj = await oldFileHandle.getFile();
            const writable = await newFileHandle.createWritable();
            await writable.write(await oldFileObj.arrayBuffer());
            await writable.close();
            
            await file.parentHandle.removeEntry(file.name);
            
            const parts = file.path.split('/');
            parts.pop();
            parts.push(newName);
            const newPath = parts.join('/');
            
            const oldDraft = await draftManager.getDraft(file.path);
            if (oldDraft) {
                await draftManager.saveDraft(newPath, oldDraft.content, oldDraft.diskBaselineTimestamp, {
                    canonicalContent: oldDraft.canonicalContent,
                    isBinary: oldDraft.isBinary,
                });
                await draftManager.clearDraft(file.path);
            }

            set(state => ({
                openTabs: state.openTabs.map(t => 
                    t.path === file.path 
                        ? { ...t, name: newName, path: newPath, handle: newFileHandle } 
                        : t
                ),
                activeTabPath: state.activeTabPath === file.path ? newPath : state.activeTabPath
            }));
            
            get().refreshWorkspace();
        } catch (e: any) {
            throw new Error("Failed to rename file: " + e.message);
        }
    },

    renameFolder: async (folder, newName) => {
        if (!folder.parentHandle) throw new Error("Cannot rename workspace root.");
        try {
            try {
                await folder.parentHandle.getDirectoryHandle(newName);
                throw new Error("A folder with this name already exists.");
            } catch (e: any) {
                if (e.name !== 'NotFoundError') throw e;
            }
            
            const copyDir = async (srcHandle: any, destHandle: any) => {
                for await (const [itemName, itemHandle] of srcHandle.entries()) {
                    if (itemHandle.kind === 'file') {
                        const newFileHandle = await destHandle.getFileHandle(itemName, { create: true });
                        const fileData = await itemHandle.getFile();
                        const writable = await newFileHandle.createWritable();
                        await writable.write(await fileData.arrayBuffer());
                        await writable.close();
                    } else if (itemHandle.kind === 'directory') {
                        const newDirHandle = await destHandle.getDirectoryHandle(itemName, { create: true });
                        await copyDir(itemHandle, newDirHandle);
                    }
                }
            };
            
            const newDirHandle = await folder.parentHandle.getDirectoryHandle(newName, { create: true });
            await copyDir(folder.handle, newDirHandle);
            await folder.parentHandle.removeEntry(folder.name, { recursive: true });
            
            const oldPrefix = folder.path + '/';
            set(state => {
                let newActivePath = state.activeTabPath;
                const newTabs = state.openTabs.map(t => {
                    if (t.path.startsWith(oldPrefix)) {
                        const restOfPath = t.path.substring(oldPrefix.length);
                        const parts = folder.path.split('/');
                        parts.pop();
                        parts.push(newName);
                        const newFolderPath = parts.join('/');
                        const newPath = newFolderPath + '/' + restOfPath;
                        
                        if (state.activeTabPath === t.path) {
                            newActivePath = newPath;
                        }
                        return { ...t, path: newPath }; 
                    }
                    return t;
                });
                
                return { 
                    openTabs: newTabs,
                    activeTabPath: newActivePath
                };
            });
            
            await get().refreshWorkspace();
            
            const freshRoot = get().rootFolder;
            if (freshRoot) {
                set(state => {
                    const mappedTabs = state.openTabs.map(t => {
                        const freshNode = findNodeByPath(freshRoot, t.path);
                        if (freshNode && !('children' in freshNode)) {
                            return { ...t, handle: (freshNode as WorkspaceFile).handle, parentHandle: (freshNode as WorkspaceFile).parentHandle };
                        }
                        return t;
                    });
                    return { openTabs: mappedTabs };
                });
            }
        } catch (e: any) {
            throw new Error("Failed to rename folder: " + e.message);
        }
    },

    deleteFile: async (file) => {
        if (!file.parentHandle) throw new Error("Cannot delete without parent handle.");
        try {
            await file.parentHandle.removeEntry(file.name);
            await draftManager.clearDraft(file.path);
            get().closeTab(file.path);
            get().refreshWorkspace();
        } catch (e: any) {
            throw new Error("Failed to delete file: " + e.message);
        }
    },

    deleteFolder: async (folder) => {
        if (!folder.parentHandle) throw new Error("Cannot delete workspace root.");
        try {
            await folder.parentHandle.removeEntry(folder.name, { recursive: true });
            
            const oldPrefix = folder.path + '/';
            set(state => {
                const newTabs = state.openTabs.filter(t => !t.path.startsWith(oldPrefix));
                let newActivePath = state.activeTabPath;
                if (newActivePath && newActivePath.startsWith(oldPrefix)) {
                    newActivePath = newTabs.length > 0 ? newTabs[newTabs.length-1].path : null;
                }
                return { openTabs: newTabs, activeTabPath: newActivePath };
            });
            
            get().refreshWorkspace();
        } catch (e: any) {
            throw new Error("Failed to delete folder: " + e.message);
        }
    }
}));


