import { create } from 'zustand';

export interface WorkspaceFile {
    path: string; // e.g. "Chapter 1.md"
    name: string;
    handle: any; // FileSystemFileHandle
    content?: string;
    isDirty: boolean;
}

export interface WorkspaceFolder {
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

    openWorkspace: () => Promise<void>;
    refreshWorkspace: () => Promise<void>;
    openTab: (file: WorkspaceFile) => Promise<void>;
    closeTab: (path: string) => void;
    setActiveTab: (path: string) => void;
    markDirty: (path: string, isDirty: boolean) => void;
    updateTabContent: (path: string, content: string) => void;
}

const buildTree = async (dirHandle: any, parentPath = ''): Promise<WorkspaceFolder> => {
    const children: (WorkspaceFile | WorkspaceFolder)[] = [];
    
    // @ts-ignore
    for await (const [name, handle] of dirHandle.entries()) {
        const path = parentPath ? `${parentPath}/${name}` : name;
        if (handle.kind === 'file') {
            children.push({ path, name, handle, isDirty: false });
        } else if (handle.kind === 'directory') {
            children.push(await buildTree(handle, path));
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

    openWorkspace: async () => {
        set({ loading: true, error: null });
        try {
            if (!('showDirectoryPicker' in window)) {
                throw new Error("Your browser does not support the File System Access API. Please use a Chromium-based browser (Chrome, Edge, Brave).");
            }
            
            // @ts-ignore
            const dirHandle = await window.showDirectoryPicker();
            
            // For MVP, we don't persist the handle in IDB yet, but we will soon
            const rootFolder = await buildTree(dirHandle);

            set({
                rootHandle: dirHandle,
                rootFolder,
                loading: false,
                openTabs: [],
                activeTabPath: null
            });
        } catch (err: any) {
            if (err.name !== 'AbortError') {
                set({ error: err.message, loading: false });
            } else {
                set({ loading: false });
            }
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
            // Need to read the content to initially load it
            const diskFile = await file.handle.getFile();
            const content = await diskFile.text();
            
            set({
                openTabs: [...state.openTabs, { ...file, content }],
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
    
    updateTabContent: (path: string, content: string) => {
        set(state => ({
            openTabs: state.openTabs.map(t => t.path === path ? { ...t, content } : t)
        }));
    }
}));
