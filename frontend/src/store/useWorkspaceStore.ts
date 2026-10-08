import { getFileSystemCapabilities } from '../features/workspace/FileSystemCapabilities';
import { get as idbGet, set as idbSet } from 'idb-keyval';
import { formatRegistry } from '../features/formats/FormatRegistry';
import type { CanonicalDocument } from '../features/formats/CanonicalDocument';
import { create } from 'zustand';

export interface WorkspaceFile {
    id?: string;
    parentHandle: any;
    path: string; // e.g. "Chapter 1.md"
    name: string;
    handle: any; // FileSystemFileHandle
    canonicalContent?: CanonicalDocument;
    isDirty: boolean;
}

export interface WorkspaceFolder {
    parentHandle: any | null;
    path: string;
    name: string;
    handle: any; // FileSystemDirectoryHandle
    children: (WorkspaceFile | WorkspaceFolder)[];
}

interface WorkspaceStore {
    rootHandle: any | null;
    rootFolder: WorkspaceFolder | null;
    openTabs: WorkspaceFile[];
    activeTabPath: string | null;
    loading: boolean;
    error: string | null;

    initWorkspace: () => Promise<void>;
    openWorkspace: () => Promise<void>;
    requestPermission: () => Promise<void>;
    refreshWorkspace: () => Promise<void>;
    openTab: (file: WorkspaceFile) => Promise<void>;
    closeTab: (path: string) => void;
    setActiveTab: (path: string) => void;
    markDirty: (path: string, isDirty: boolean) => void;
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
        path: parentPath || dirHandle.name,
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
                activeTabPath: null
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
        if (!state.openTabs.find(t => t.path === file.path)) {
            const diskFile = await file.handle.getFile();
            const contentString = await diskFile.text();
            const adapter = formatRegistry.getAdapterForExtension(file.name);
            let canonicalContent;
            if (adapter) {
                canonicalContent = await adapter.import(contentString);
            }
            
            set({
                openTabs: [...state.openTabs, { ...file, id: crypto.randomUUID(), canonicalContent }],
                activeTabPath: file.path
            });
        } else {
            set({ activeTabPath: file.path });
        }
    },

    closeTab: (path: string) => {
        set(state => {
            const newTabs = state.openTabs.filter(t => t.path !== path);
            let newActive = state.activeTabPath;
            if (newActive === path) {
                newActive = newTabs.length > 0 ? newTabs[newTabs.length - 1].path : null;
            }
            return { openTabs: newTabs, activeTabPath: newActive };
        });
    },

    setActiveTab: (path: string) => {
        set({ activeTabPath: path });
    },
    
    markDirty: (path: string, isDirty: boolean) => {
        set(state => ({
            openTabs: state.openTabs.map(t => t.path === path ? { ...t, isDirty } : t)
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
            get().refreshWorkspace();
            
            const newPath = parentFolder.path ? `${parentFolder.path}/${name}` : name;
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
            get().refreshWorkspace();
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


