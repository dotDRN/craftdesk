import { getFileSystemCapabilities } from '../features/workspace/FileSystemCapabilities';
import { del as idbDel, get as idbGet, set as idbSet } from 'idb-keyval';
import { formatRegistry } from '../features/formats/FormatRegistry';
import { MarkdownFormatAdapter } from '../features/formats/adapters/MarkdownFormatAdapter';
import {
    createEmptyDocument,
    extractCanonicalPlainText,
    type CanonicalDocument,
} from '../features/formats/CanonicalDocument';
import { extractDocxPlainText } from '../features/formats/extractContextFileText';
import { draftManager, type DraftRecord } from '../core/recovery/DraftManager';
import { browserFileSystemAdapter } from '../core/filesystem/BrowserFileSystemAdapter';
import { nativeFileSystemAdapter } from '../core/filesystem/NativeFileSystemAdapter';
import {
    getFileSystemAdapter,
    hasReadableFileTarget,
    resolveFileTarget,
} from '../core/filesystem/fileSystemProvider';
import {
    getParentPath,
    isDesktopRuntime,
    joinPath,
    normalizeSlashes,
    type FileEntryNode,
} from '../core/filesystem/IFileSystemAdapter';
import { workspaceIndexSync, type ProjectInfo } from '../core/filesystem/WorkspaceIndexSync';
import { useContextStore } from '../stores/useContextStore';
import { useChatStore } from '../stores/useChatStore';
import { useAIPermissionsStore } from '../stores/useAIPermissionsStore';
import { useAIAgentStore } from '../stores/useAIAgentStore';
import { useProposalStore } from '../stores/useProposalStore';
import { useUIStore } from '../stores/useUIStore';
import { create } from 'zustand';

export interface RecentProjectEntry {
    id: string;
    name: string;
    rootFolderName: string;
    workspacePath?: string | null;
    lastOpenedAt: number;
    documentCount?: number;
    memoryCount?: number;
    conversationCount?: number;
}

export interface WorkspaceFile {
    id?: string;
    parentHandle?: any;
    path: string; // e.g. "Chapter 1.md"
    absolutePath?: string; // e.g. "D:/MyNovel/Chapter 1.md"
    name: string;
    handle?: any; // FileSystemFileHandle (browser) or native path string (desktop)
    canonicalContent?: CanonicalDocument;
    isDirty: boolean;
    cleanSnapshot?: string | null;
    diskBaselineTimestamp?: number;
    loadedLastModified?: number;
    isSaving?: boolean;
    saveError?: string | null;
}

export interface WorkspaceFolder {
    parentHandle?: any | null;
    path: string;
    absolutePath?: string;
    name: string;
    handle?: any; // FileSystemDirectoryHandle (browser) or native path string (desktop)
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
    activeProjectId: string | null;
    recentProjects: RecentProjectEntry[];
    rootPath?: string | null;
    rootHandle: any | null;
    rootFolder: WorkspaceFolder | null;
    openTabs: WorkspaceFile[];
    activeTabPath: string | null;
    loading: boolean;
    error: string | null;
    pendingDraftRecovery: DraftRecoveryState | null;
    pendingConflict: FileConflictState | null;

    initWorkspace: () => Promise<void>;
    refreshRecentProjects: () => Promise<void>;
    openWorkspace: () => Promise<void>;
    openWorkspaceByPath: (dirPath: string) => Promise<void>;
    openWorkspaceHandle: (dirHandle: any, preferredProjectId?: string | null) => Promise<void>;
    openRecentProject: (entry: RecentProjectEntry) => Promise<boolean>;
    createNewProject: (options: {
        name: string;
        parentPath?: string | null;
        parentHandle?: any;
        createStarterFile?: boolean;
    }) => Promise<void>;
    removeRecentProject: (projectId: string, deleteBackendData?: boolean) => Promise<void>;
    closeWorkspace: () => void;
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
    findNodeByRelativePath: (relativePath: string) => WorkspaceFile | WorkspaceFolder | null;
    getCompactWorkspaceTree: () => Array<{ path: string; type: 'file' | 'folder' }>;
    ensureFolderPath: (relativeFolderPath: string) => Promise<WorkspaceFolder>;
    createFileWithContent: (
        relativePath: string,
        content: string | CanonicalDocument,
        options?: { openTab?: boolean; overwrite?: boolean }
    ) => Promise<string>;
    moveFile: (file: WorkspaceFile, destinationFolderPath: string) => Promise<string>;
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

const convertEntryNodeToWorkspaceFolder = (
    node: FileEntryNode,
    parentAbsPath: string | null = null
): WorkspaceFolder => {
    const children: (WorkspaceFile | WorkspaceFolder)[] = (node.children ?? []).map((child) => {
        if (child.isDirectory) {
            return convertEntryNodeToWorkspaceFolder(child, node.absolutePath);
        }
        return {
            path: child.path,
            absolutePath: child.absolutePath,
            name: child.name,
            handle: child.absolutePath,
            parentHandle: node.absolutePath,
            isDirty: false,
        };
    });

    return {
        path: node.path,
        absolutePath: node.absolutePath,
        name: node.name,
        handle: node.absolutePath,
        parentHandle: parentAbsPath,
        children,
    };
};

const buildNativeTree = async (rootPath: string): Promise<WorkspaceFolder> => {
    const entryTree = await nativeFileSystemAdapter.readDirectoryTree(rootPath);
    return convertEntryNodeToWorkspaceFolder(entryTree, null);
};

const readIndexableFileText = async (
    file: WorkspaceFile
): Promise<{ content: string; lastModified: number } | null> => {
    if (!hasReadableFileTarget(file)) return null;
    const adapter = formatRegistry.getAdapterForExtension(file.name);
    const lower = file.name.toLowerCase();
    const isDocx = lower.endsWith('.docx');
    const isBinaryFormat = Boolean(adapter?.isBinary) || isDocx;
    const fsAdapter = getFileSystemAdapter(file);
    const res = await fsAdapter.readFile(resolveFileTarget(file), { binary: isBinaryFormat });
    if (isDocx) {
        if (res.binaryContent && res.binaryContent.byteLength > 0) {
            return {
                content: await extractDocxPlainText(res.binaryContent, file.name),
                lastModified: res.lastModified,
            };
        }
        return { content: '', lastModified: res.lastModified };
    }
    if (isBinaryFormat && adapter) {
        if (res.binaryContent && res.binaryContent.byteLength > 0) {
            const canonical = await adapter.import(res.binaryContent);
            return {
                content: extractCanonicalPlainText(canonical),
                lastModified: res.lastModified,
            };
        }
        return { content: '', lastModified: res.lastModified };
    }
    if ((lower.endsWith('.rtf') || lower.endsWith('.html') || lower.endsWith('.htm')) && adapter) {
        const canonical = await adapter.import(res.content);
        return {
            content: extractCanonicalPlainText(canonical),
            lastModified: res.lastModified,
        };
    }
    return { content: res.content, lastModified: res.lastModified };
};

const RECENT_PROJECTS_STORAGE_KEY = 'writing-studio-recent-projects';
const INVALID_PROJECT_NAME_REGEX = /[\\/:*?"<>|]/;

function loadStoredRecentProjects(): RecentProjectEntry[] {
    try {
        if (typeof window !== 'undefined' && window.localStorage) {
            const raw = window.localStorage.getItem(RECENT_PROJECTS_STORAGE_KEY);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed)) {
                    return parsed;
                }
            }
        }
    } catch {
        // Ignore storage read errors
    }
    return [];
}

function saveStoredRecentProjects(projects: RecentProjectEntry[]): void {
    try {
        if (typeof window !== 'undefined' && window.localStorage) {
            window.localStorage.setItem(RECENT_PROJECTS_STORAGE_KEY, JSON.stringify(projects));
        }
    } catch {
        // Ignore storage write errors
    }
}

function projectInfoToRecent(p: ProjectInfo): RecentProjectEntry {
    return {
        id: p.id,
        name: p.name,
        rootFolderName: p.root_folder_name,
        workspacePath: p.workspace_path ?? null,
        lastOpenedAt: p.updated_at || p.created_at || Date.now(),
        documentCount: p.document_count,
        memoryCount: p.memory_count,
        conversationCount: p.conversation_count,
    };
}

function upsertRecentProjectList(
    existing: RecentProjectEntry[],
    entry: RecentProjectEntry
): RecentProjectEntry[] {
    const normPath = entry.workspacePath ? normalizeSlashes(entry.workspacePath).toLowerCase() : null;
    const filtered = existing.filter((item) => {
        if (item.id === entry.id) return false;
        if (normPath && item.workspacePath && normalizeSlashes(item.workspacePath).toLowerCase() === normPath) {
            return false;
        }
        return true;
    });
    const next = [entry, ...filtered].slice(0, 40);
    saveStoredRecentProjects(next);
    return next;
}

const teardownActiveProjectState = () => {
    workspaceIndexSync.setCurrentProjectId(null);
    useAIAgentStore.getState().resetRun();
    useAIAgentStore.getState().keepChanges();
    useProposalStore.getState().reset();
    useContextStore.getState().resetLocalContext();
    useUIStore.getState().setContextPopoverOpen(false);
    useChatStore.getState().switchProject(null);
    useAIPermissionsStore.getState().switchProject(null);
    draftManager.setProjectScope(null);
};

const syncExistingProjectTree = (
    projectId: string | null,
    rootFolder: WorkspaceFolder,
    workspacePath: string | null
) => {
    if (import.meta.env.MODE === 'test') return;
    if (projectId) {
        workspaceIndexSync.syncWorkspaceTree(projectId, rootFolder, readIndexableFileText).catch(() => {});
        return;
    }
    workspaceIndexSync
        .resolveProject(rootFolder.name, rootFolder.name, workspacePath)
        .then((proj) => {
            if (useWorkspaceStore.getState().rootFolder?.name !== rootFolder.name) return;
            workspaceIndexSync.syncWorkspaceTree(proj.id, rootFolder, readIndexableFileText);
        })
        .catch(() => {});
};

async function activateProjectSession(
    rootFolder: WorkspaceFolder,
    workspacePath: string | null,
    dirHandle?: any,
    preferredProjectId?: string | null
): Promise<string> {
    const cleanPath = workspacePath ? normalizeSlashes(workspacePath) : null;
    let resolvedProj: ProjectInfo | null = null;
    let projectId = preferredProjectId || cleanPath || `local:${rootFolder.name}`;

    if (import.meta.env.MODE !== 'test') {
        try {
            resolvedProj = await workspaceIndexSync.resolveProject(
                rootFolder.name,
                rootFolder.name,
                cleanPath
            );
            projectId = resolvedProj.id;
        } catch {
            // Backend may still be booting; keep deterministic local scope until ready
            workspaceIndexSync.setCurrentProjectId(null);
        }
    } else {
        workspaceIndexSync.setCurrentProjectId(projectId);
    }

    draftManager.setProjectScope(projectId);
    useAIPermissionsStore.getState().switchProject(projectId);
    await useChatStore.getState().switchProject(projectId);

    if (dirHandle && typeof dirHandle !== 'string' && projectId) {
        idbSet(`workspace-handle:${projectId}`, dirHandle).catch(() => {});
    }

    if (resolvedProj && import.meta.env.MODE !== 'test') {
        useContextStore.getState().hydrateProjectPins(resolvedProj.id).catch(() => {});
        workspaceIndexSync
            .syncWorkspaceTree(resolvedProj.id, rootFolder, readIndexableFileText)
            .catch(() => {});
    }

    const recentEntry: RecentProjectEntry = resolvedProj
        ? projectInfoToRecent(resolvedProj)
        : {
              id: projectId,
              name: rootFolder.name,
              rootFolderName: rootFolder.name,
              workspacePath: cleanPath,
              lastOpenedAt: Date.now(),
          };

    useWorkspaceStore.setState((state) => ({
        activeProjectId: projectId,
        recentProjects: upsertRecentProjectList(state.recentProjects, recentEntry),
    }));

    return projectId;
}

export const useWorkspaceStore = create<WorkspaceStore>((set, get) => ({
    activeProjectId: null,
    recentProjects: loadStoredRecentProjects(),
    rootPath: null,
    rootHandle: null,
    rootFolder: null,
    openTabs: [],
    activeTabPath: null,
    loading: false,
    error: null,
    pendingDraftRecovery: null,
    pendingConflict: null,

    initWorkspace: async () => {
        // App always starts on the Home Screen instead of auto-opening the previous folder.
        set({ recentProjects: loadStoredRecentProjects(), loading: false });
        await get().refreshRecentProjects();
    },

    refreshRecentProjects: async () => {
        const localCached = loadStoredRecentProjects();
        if (import.meta.env.MODE === 'test') {
            set({ recentProjects: localCached });
            return;
        }
        try {
            const res = await workspaceIndexSync.listProjects();
            const serverList = (res?.projects || []).map(projectInfoToRecent);
            if (serverList.length > 0) {
                const byKey = new Map<string, RecentProjectEntry>();
                for (const sp of serverList) {
                    const key = sp.workspacePath
                        ? normalizeSlashes(sp.workspacePath).toLowerCase()
                        : sp.id;
                    byKey.set(key, sp);
                }
                for (const lp of localCached) {
                    const key = lp.workspacePath
                        ? normalizeSlashes(lp.workspacePath).toLowerCase()
                        : lp.id;
                    if (!byKey.has(key)) {
                        byKey.set(key, lp);
                    }
                }
                const merged = Array.from(byKey.values()).sort(
                    (a, b) => (b.lastOpenedAt || 0) - (a.lastOpenedAt || 0)
                );
                saveStoredRecentProjects(merged);
                set({ recentProjects: merged });
            } else {
                set({ recentProjects: localCached });
            }
        } catch {
            set({ recentProjects: localCached });
        }
    },

    openWorkspaceByPath: async (dirPath: string) => {
        const cleanDir = normalizeSlashes(dirPath);
        set({ loading: true, error: null });
        try {
            teardownActiveProjectState();
            const rootFolder = await buildNativeTree(cleanDir);
            set({
                rootPath: cleanDir,
                rootHandle: cleanDir,
                rootFolder,
                loading: false,
                openTabs: [],
                activeTabPath: null,
                pendingDraftRecovery: null,
                pendingConflict: null,
            });
            await activateProjectSession(rootFolder, cleanDir, undefined, null);
            useUIStore.getState().setActiveDestination('workspace');
        } catch (err: any) {
            set({ error: err.message, loading: false });
        }
    },

    openWorkspaceHandle: async (dirHandle: any, preferredProjectId?: string | null) => {
        set({ loading: true, error: null });
        try {
            teardownActiveProjectState();
            const rootFolder = await buildTree(dirHandle);
            set({
                rootPath: null,
                rootHandle: dirHandle,
                rootFolder,
                loading: false,
                openTabs: [],
                activeTabPath: null,
                pendingDraftRecovery: null,
                pendingConflict: null,
            });
            await activateProjectSession(rootFolder, null, dirHandle, preferredProjectId);
            useUIStore.getState().setActiveDestination('workspace');
        } catch (err: any) {
            set({ error: err.message, loading: false });
        }
    },

    openRecentProject: async (entry: RecentProjectEntry) => {
        set({ loading: true, error: null });
        try {
            if (isDesktopRuntime() && entry.workspacePath) {
                const exists = await nativeFileSystemAdapter.exists(entry.workspacePath);
                if (!exists) {
                    set({
                        loading: false,
                        error: `Project folder no longer exists on disk: ${entry.workspacePath}`,
                    });
                    return false;
                }
                await get().openWorkspaceByPath(entry.workspacePath);
                return true;
            }

            if (!isDesktopRuntime()) {
                const savedHandle = await idbGet(`workspace-handle:${entry.id}`);
                if (savedHandle) {
                    // @ts-ignore
                    let perm = await savedHandle.queryPermission({ mode: 'readwrite' });
                    if (perm !== 'granted') {
                        // @ts-ignore
                        perm = await savedHandle.requestPermission({ mode: 'readwrite' });
                    }
                    if (perm === 'granted') {
                        await get().openWorkspaceHandle(savedHandle, entry.id);
                        return true;
                    }
                    set({ loading: false, error: 'Permission required to open project folder.' });
                    return false;
                }
            }

            await get().openWorkspace();
            return Boolean(get().rootFolder);
        } catch (err: any) {
            set({ loading: false, error: err?.message || 'Failed to open project.' });
            return false;
        }
    },

    createNewProject: async ({ name, parentPath, parentHandle, createStarterFile = true }) => {
        const trimmedName = name.trim();
        if (!trimmedName) {
            throw new Error('Project name cannot be empty.');
        }
        if (INVALID_PROJECT_NAME_REGEX.test(trimmedName) || trimmedName === '.' || trimmedName === '..') {
            throw new Error('Project name contains invalid folder characters.');
        }

        set({ loading: true, error: null });
        try {
            if (isDesktopRuntime()) {
                if (!parentPath || !parentPath.trim()) {
                    throw new Error('Please choose a destination folder.');
                }
                const newDirPath = await nativeFileSystemAdapter.createDirectory(parentPath, trimmedName);
                if (createStarterFile) {
                    await nativeFileSystemAdapter.createFile(
                        newDirPath,
                        'Chapter 1.md',
                        `# ${trimmedName}\n\n`
                    );
                }
                await get().openWorkspaceByPath(newDirPath);
                return;
            }

            if (!parentHandle || typeof parentHandle.getDirectoryHandle !== 'function') {
                throw new Error('Please choose a destination folder.');
            }
            const newHandle = await parentHandle.getDirectoryHandle(trimmedName, { create: true });
            if (createStarterFile) {
                const fileHandle = await newHandle.getFileHandle('Chapter 1.md', { create: true });
                await browserFileSystemAdapter.writeFile(
                    fileHandle,
                    `# ${trimmedName}\n\n`,
                    { force: true },
                    'Chapter 1.md'
                );
            }
            await get().openWorkspaceHandle(newHandle);
        } catch (err: any) {
            set({ loading: false, error: err?.message || 'Failed to create project.' });
            throw err;
        }
    },

    removeRecentProject: async (projectId: string, deleteBackendData = false) => {
        set((state) => {
            const next = state.recentProjects.filter((p) => p.id !== projectId);
            saveStoredRecentProjects(next);
            return { recentProjects: next };
        });
        await idbDel(`workspace-handle:${projectId}`).catch(() => {});
        if (deleteBackendData && import.meta.env.MODE !== 'test') {
            await workspaceIndexSync.deleteProject(projectId).catch(() => {});
        }
    },

    closeWorkspace: () => {
        teardownActiveProjectState();
        set({
            activeProjectId: null,
            rootPath: null,
            rootHandle: null,
            rootFolder: null,
            openTabs: [],
            activeTabPath: null,
            loading: false,
            error: null,
            pendingDraftRecovery: null,
            pendingConflict: null,
        });
        useUIStore.getState().setActiveDestination('home');
    },

    openWorkspace: async () => {
        set({ loading: true, error: null });
        
        const caps = getFileSystemCapabilities();
        if (!caps.supported) {
            set({ error: caps.reason, loading: false });
            return;
        }

        try {
            if (isDesktopRuntime()) {
                const selectedDir = await nativeFileSystemAdapter.pickDirectory();
                if (!selectedDir) {
                    set({ loading: false });
                    return;
                }
                await get().openWorkspaceByPath(selectedDir);
                return;
            }

            // @ts-ignore
            const dirHandle = await window.showDirectoryPicker({ mode: 'readwrite' }).catch(() =>
                // @ts-ignore
                window.showDirectoryPicker()
            );

            await get().openWorkspaceHandle(dirHandle);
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
        const { rootHandle, rootPath, activeProjectId } = get();
        if (rootPath || typeof rootHandle === 'string') {
            const targetPath = rootPath || rootHandle;
            try {
                const rootFolder = await buildNativeTree(targetPath);
                syncExistingProjectTree(activeProjectId, rootFolder, targetPath);
                set({ rootFolder, error: null });
            } catch (err: any) {
                set({ error: err.message });
            }
            return;
        }
        if (!rootHandle) return;
        try {
            // @ts-ignore
            const permission = await rootHandle.requestPermission({ mode: 'readwrite' });
            if (permission === 'granted') {
                const rootFolder = await buildTree(rootHandle);
                syncExistingProjectTree(activeProjectId, rootFolder, null);
                set({ rootFolder, error: null });
            }
        } catch (err: any) {
            set({ error: err.message });
        }
    },
    
    refreshWorkspace: async () => {
        const { rootHandle, rootPath, activeProjectId } = get();
        if (rootPath || typeof rootHandle === 'string') {
            try {
                const targetPath = rootPath || rootHandle;
                const rootFolder = await buildNativeTree(targetPath);
                syncExistingProjectTree(activeProjectId, rootFolder, targetPath);
                set({ rootFolder });
            } catch (err) {
                console.error("Failed to refresh native workspace", err);
            }
            return;
        }
        if (!rootHandle) return;
        try {
            const rootFolder = await buildTree(rootHandle);
            syncExistingProjectTree(activeProjectId, rootFolder, null);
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
        if (hasReadableFileTarget(file)) {
            try {
                const fsAdapter = getFileSystemAdapter(file);
                const readResult = await fsAdapter.readFile(resolveFileTarget(file), {
                    binary: isBinaryFormat,
                });
                diskContent = readResult.content;
                diskBinaryContent = readResult.binaryContent;
                diskTimestamp = readResult.lastModified;
            } catch (err) {
                console.warn('Failed to read file from disk target', err);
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

            if (import.meta.env.MODE !== 'test') {
                const activeProjId = workspaceIndexSync.getCurrentProjectId();
                const plainText = extractCanonicalPlainText(canonicalContent);
                if (activeProjId && plainText.trim()) {
                    workspaceIndexSync
                        .syncDocument(activeProjId, file.path, file.name, plainText, diskTimestamp)
                        .catch(() => {});
                }
                if (plainText.trim() && useContextStore.getState().isAttached(file.path)) {
                    useContextStore.getState().attachFile(file.path, file.name, plainText);
                }
            }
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

        if (import.meta.env.MODE !== 'test') {
            const activeProjId = workspaceIndexSync.getCurrentProjectId();
            const lower = file.name.toLowerCase();
            const indexableText =
                lower.endsWith('.rtf') || lower.endsWith('.html') || lower.endsWith('.htm')
                    ? extractCanonicalPlainText(canonicalContent)
                    : normalizedDiskContent;
            if (activeProjId && indexableText.trim()) {
                workspaceIndexSync
                    .syncDocument(activeProjId, file.path, file.name, indexableText, diskTimestamp)
                    .catch(() => {});
            }
            if (indexableText.trim() && useContextStore.getState().isAttached(file.path)) {
                useContextStore.getState().attachFile(file.path, file.name, indexableText);
            }
        }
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
        const nativeParentDir =
            typeof file.parentHandle === 'string'
                ? file.parentHandle
                : file.absolutePath
                  ? getParentPath(file.absolutePath)
                  : null;

        if (!file.parentHandle && !nativeParentDir) {
            throw new Error("Cannot save copy without parent handle.");
        }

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

        let newFileHandle: any;
        let newAbsolutePath: string | undefined;
        let writeResult: { success: boolean; newLastModified: number };

        if (nativeParentDir && (!file.parentHandle || typeof file.parentHandle.getFileHandle !== 'function')) {
            newAbsolutePath = joinPath(nativeParentDir, copyName);
            newFileHandle = newAbsolutePath;
            writeResult = await nativeFileSystemAdapter.writeFile(
                newAbsolutePath,
                payloadToWrite,
                { force: true },
                copyName
            );
        } else {
            newFileHandle = await file.parentHandle.getFileHandle(copyName, { create: true });
            writeResult = await browserFileSystemAdapter.writeFile(
                newFileHandle,
                payloadToWrite,
                { force: true },
                copyName
            );
        }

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
                absolutePath: newAbsolutePath,
                name: copyName,
                handle: newFileHandle,
                parentHandle: file.parentHandle ?? nativeParentDir,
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

        const fsAdapter = getFileSystemAdapter(file);
        const readResult = await fsAdapter.readFile(resolveFileTarget(file), {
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

        if (import.meta.env.MODE !== 'test' && useContextStore.getState().isAttached(file.path)) {
            const lower = file.name.toLowerCase();
            const refreshedText =
                isBinaryFormat || lower.endsWith('.rtf') || lower.endsWith('.html') || lower.endsWith('.htm')
                    ? extractCanonicalPlainText(canonicalContent)
                    : cleanSnapshot;
            if (refreshedText.trim()) {
                useContextStore.getState().attachFile(file.path, file.name, refreshedText);
            }
        }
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

        const fsAdapter = getFileSystemAdapter(file);
        const writeResult = await fsAdapter.writeFile(
            resolveFileTarget(file),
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
            const adapter = formatRegistry.getAdapterForExtension(name);
            const nativeDirPath =
                parentFolder.absolutePath ||
                (typeof parentFolder.handle === 'string' ? parentFolder.handle : null);

            if (nativeDirPath && (!parentFolder.handle || typeof parentFolder.handle.getFileHandle !== 'function')) {
                const initialPayload = adapter?.isBinary
                    ? await adapter.export(createEmptyDocument())
                    : '';
                const newAbsPath = await nativeFileSystemAdapter.createFile(
                    nativeDirPath,
                    name,
                    initialPayload
                );
                await get().refreshWorkspace();

                const isRoot = !parentFolder.parentHandle || parentFolder.path === '';
                const newPath = (!isRoot && parentFolder.path) ? `${parentFolder.path}/${name}` : name;
                await get().openTab({
                    path: newPath,
                    absolutePath: newAbsPath,
                    name,
                    handle: newAbsPath,
                    parentHandle: nativeDirPath,
                    isDirty: false,
                });
                return;
            }

            try {
                await parentFolder.handle.getFileHandle(name);
                throw new Error("A file with this name already exists.");
            } catch (e: any) {
                if (e.name !== 'NotFoundError') throw e;
            }
            
            const newHandle = await parentFolder.handle.getFileHandle(name, { create: true });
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
            const nativeDirPath =
                parentFolder.absolutePath ||
                (typeof parentFolder.handle === 'string' ? parentFolder.handle : null);

            if (nativeDirPath && (!parentFolder.handle || typeof parentFolder.handle.getDirectoryHandle !== 'function')) {
                await nativeFileSystemAdapter.createDirectory(nativeDirPath, name);
                await get().refreshWorkspace();
                return;
            }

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
        const nativeParentDir =
            typeof file.parentHandle === 'string'
                ? file.parentHandle
                : file.absolutePath
                  ? getParentPath(file.absolutePath)
                  : null;

        if (!file.parentHandle && !nativeParentDir) {
            throw new Error("Cannot rename root folder or unparented file.");
        }

        try {
            const parts = file.path.split('/');
            parts.pop();
            parts.push(newName);
            const newPath = parts.join('/');

            if (nativeParentDir && (!file.parentHandle || typeof file.parentHandle.getFileHandle !== 'function')) {
                const oldAbsPath = file.absolutePath || joinPath(nativeParentDir, file.name);
                const newAbsPath = joinPath(nativeParentDir, newName);
                await nativeFileSystemAdapter.renameEntry(oldAbsPath, newAbsPath, false);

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
                            ? {
                                  ...t,
                                  name: newName,
                                  path: newPath,
                                  absolutePath: newAbsPath,
                                  handle: newAbsPath,
                              }
                            : t
                    ),
                    activeTabPath: state.activeTabPath === file.path ? newPath : state.activeTabPath,
                }));

                if (import.meta.env.MODE !== 'test') {
                    const activeProjId = workspaceIndexSync.getCurrentProjectId();
                    if (activeProjId) {
                        workspaceIndexSync.deleteDocument(activeProjId, file.path).catch(() => {});
                    }
                }
                await get().refreshWorkspace();
                return;
            }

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
            
            if (import.meta.env.MODE !== 'test') {
                const activeProjId = workspaceIndexSync.getCurrentProjectId();
                if (activeProjId) {
                    workspaceIndexSync.deleteDocument(activeProjId, file.path).catch(() => {});
                }
            }
            get().refreshWorkspace();
        } catch (e: any) {
            throw new Error("Failed to rename file: " + e.message);
        }
    },

    renameFolder: async (folder, newName) => {
        const nativeParentDir =
            typeof folder.parentHandle === 'string'
                ? folder.parentHandle
                : folder.absolutePath && folder.path !== ''
                  ? getParentPath(folder.absolutePath)
                  : null;

        if (!folder.parentHandle && !nativeParentDir) {
            throw new Error("Cannot rename workspace root.");
        }

        try {
            if (nativeParentDir && (!folder.parentHandle || typeof folder.parentHandle.getDirectoryHandle !== 'function')) {
                const oldAbsPath = folder.absolutePath || joinPath(nativeParentDir, folder.name);
                const newAbsPath = joinPath(nativeParentDir, newName);
                await nativeFileSystemAdapter.renameEntry(oldAbsPath, newAbsPath, true);

                const oldPrefix = folder.path + '/';
                const parts = folder.path.split('/');
                parts.pop();
                parts.push(newName);
                const newFolderPath = parts.join('/');

                set(state => {
                    let newActivePath = state.activeTabPath;
                    const newTabs = state.openTabs.map(t => {
                        if (t.path.startsWith(oldPrefix)) {
                            const restOfPath = t.path.substring(oldPrefix.length);
                            const newPath = newFolderPath + '/' + restOfPath;
                            const updatedAbsPath = joinPath(newAbsPath, restOfPath);
                            if (state.activeTabPath === t.path) {
                                newActivePath = newPath;
                            }
                            return {
                                ...t,
                                path: newPath,
                                absolutePath: updatedAbsPath,
                                handle: updatedAbsPath,
                                parentHandle: getParentPath(updatedAbsPath),
                            };
                        }
                        return t;
                    });
                    return {
                        openTabs: newTabs,
                        activeTabPath: newActivePath,
                    };
                });

                await get().refreshWorkspace();
                return;
            }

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
        const nativeAbsPath =
            file.absolutePath || (typeof file.handle === 'string' ? file.handle : null);

        if (!file.parentHandle && !nativeAbsPath) {
            throw new Error("Cannot delete without parent handle.");
        }

        try {
            if (nativeAbsPath && (!file.parentHandle || typeof file.parentHandle.removeEntry !== 'function')) {
                await nativeFileSystemAdapter.deleteEntry(nativeAbsPath, false);
                await draftManager.clearDraft(file.path);
                get().closeTab(file.path);
                if (import.meta.env.MODE !== 'test') {
                    const activeProjId = workspaceIndexSync.getCurrentProjectId();
                    if (activeProjId) {
                        workspaceIndexSync.deleteDocument(activeProjId, file.path).catch(() => {});
                    }
                }
                await get().refreshWorkspace();
                return;
            }

            if (typeof file.parentHandle.queryPermission === 'function') {
                const perm = await file.parentHandle.queryPermission({ mode: 'readwrite' });
                if (perm !== 'granted' && typeof file.parentHandle.requestPermission === 'function') {
                    const granted = await file.parentHandle.requestPermission({ mode: 'readwrite' });
                    if (granted !== 'granted') {
                        throw new Error('Write permission is required to delete files from this folder.');
                    }
                }
            }
            await file.parentHandle.removeEntry(file.name);
            await draftManager.clearDraft(file.path);
            get().closeTab(file.path);
            if (import.meta.env.MODE !== 'test') {
                const activeProjId = workspaceIndexSync.getCurrentProjectId();
                if (activeProjId) {
                    workspaceIndexSync.deleteDocument(activeProjId, file.path).catch(() => {});
                }
            }
            await get().refreshWorkspace();
        } catch (e: any) {
            throw new Error("Failed to delete file: " + e.message);
        }
    },

    deleteFolder: async (folder) => {
        const nativeAbsPath =
            folder.absolutePath || (typeof folder.handle === 'string' ? folder.handle : null);

        if (!folder.parentHandle && (!nativeAbsPath || folder.path === '')) {
            throw new Error("Cannot delete workspace root.");
        }

        try {
            if (nativeAbsPath && (!folder.parentHandle || typeof folder.parentHandle.removeEntry !== 'function')) {
                await nativeFileSystemAdapter.deleteEntry(nativeAbsPath, true);
            } else {
                await folder.parentHandle.removeEntry(folder.name, { recursive: true });
            }
            
            const oldPrefix = folder.path + '/';
            set(state => {
                const newTabs = state.openTabs.filter(t => !t.path.startsWith(oldPrefix));
                let newActivePath = state.activeTabPath;
                if (newActivePath && newActivePath.startsWith(oldPrefix)) {
                    newActivePath = newTabs.length > 0 ? newTabs[newTabs.length-1].path : null;
                }
                return { openTabs: newTabs, activeTabPath: newActivePath };
            });
            
            await get().refreshWorkspace();
        } catch (e: any) {
            throw new Error("Failed to delete folder: " + e.message);
        }
    },

    findNodeByRelativePath: (relativePath: string) => {
        const root = get().rootFolder;
        if (!root) return null;
        const clean = relativePath.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
        if (!clean || clean === '.') return root;
        return findNodeByPath(root, clean);
    },

    getCompactWorkspaceTree: () => {
        const root = get().rootFolder;
        if (!root) return [];
        const items: Array<{ path: string; type: 'file' | 'folder' }> = [];
        const walk = (folder: WorkspaceFolder) => {
            for (const child of folder.children) {
                if ('children' in child) {
                    items.push({ path: child.path, type: 'folder' });
                    walk(child as WorkspaceFolder);
                } else {
                    items.push({ path: child.path, type: 'file' });
                }
            }
        };
        walk(root);
        return items;
    },

    ensureFolderPath: async (relativeFolderPath: string) => {
        const root = get().rootFolder;
        if (!root) {
            throw new Error('No workspace is currently open.');
        }
        const clean = relativeFolderPath.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
        if (!clean || clean === '.') return root;

        const segments = clean.split('/').filter(Boolean);
        let currentRel = '';
        let currentFolder: WorkspaceFolder = root;

        for (const seg of segments) {
            currentRel = currentRel ? `${currentRel}/${seg}` : seg;
            const existing = currentFolder.children.find(
                (c) => c.name === seg && 'children' in c
            ) as WorkspaceFolder | undefined;
            if (existing) {
                currentFolder = existing;
                continue;
            }
            const conflictFile = currentFolder.children.find(
                (c) => c.name === seg && !('children' in c)
            );
            if (conflictFile) {
                throw new Error(`Cannot create folder "${currentRel}": a file already exists with that name.`);
            }
            await get().createFolder(currentFolder, seg);
            const refreshedRoot = get().rootFolder;
            const created = refreshedRoot ? findNodeByPath(refreshedRoot, currentRel) : null;
            if (!created || !('children' in created)) {
                throw new Error(`Failed to locate created folder "${currentRel}".`);
            }
            currentFolder = created as WorkspaceFolder;
        }
        return currentFolder;
    },

    createFileWithContent: async (relativePath, content, options) => {
        const clean = relativePath.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
        if (!clean) {
            throw new Error('File path cannot be empty.');
        }
        const lastSlash = clean.lastIndexOf('/');
        const parentRel = lastSlash === -1 ? '' : clean.slice(0, lastSlash);
        const fileName = lastSlash === -1 ? clean : clean.slice(lastSlash + 1);

        const parentFolder = await get().ensureFolderPath(parentRel);
        const existingNode = parentFolder.children.find(
            (c) => c.name === fileName && !('children' in c)
        ) as WorkspaceFile | undefined;

        if (existingNode && !options?.overwrite) {
            throw new Error(`File "${clean}" already exists.`);
        }

        const adapter = formatRegistry.getAdapterForExtension(fileName);
        const mdAdapter = new MarkdownFormatAdapter();
        let canonical: CanonicalDocument;
        if (typeof content === 'string') {
            canonical = content.trim() ? await mdAdapter.import(content) : createEmptyDocument();
        } else {
            canonical = content;
        }

        let payload: string | ArrayBuffer | Uint8Array | Blob;
        if (adapter?.isBinary) {
            payload = await adapter.export(canonical);
        } else if (typeof content === 'string' && (!adapter || adapter.id === 'md')) {
            payload = content;
        } else if (adapter) {
            payload = await adapter.export(canonical);
        } else {
            payload = typeof content === 'string' ? content : extractCanonicalPlainText(canonical);
        }

        const nativeDirPath =
            parentFolder.absolutePath ||
            (typeof parentFolder.handle === 'string' ? parentFolder.handle : null);

        let fileTarget: WorkspaceFile;
        if (nativeDirPath && (!parentFolder.handle || typeof parentFolder.handle.getFileHandle !== 'function')) {
            const absPath = joinPath(nativeDirPath, fileName);
            if (existingNode) {
                await nativeFileSystemAdapter.writeFile(absPath, payload, { force: true }, clean);
            } else {
                await nativeFileSystemAdapter.createFile(nativeDirPath, fileName, payload);
            }
            fileTarget = {
                path: clean,
                absolutePath: absPath,
                name: fileName,
                handle: absPath,
                parentHandle: nativeDirPath,
                isDirty: false,
            };
        } else {
            const handle = await parentFolder.handle.getFileHandle(fileName, { create: true });
            await browserFileSystemAdapter.writeFile(handle, payload, { force: true }, clean);
            fileTarget = {
                path: clean,
                name: fileName,
                handle,
                parentHandle: parentFolder.handle,
                isDirty: false,
            };
        }

        await get().refreshWorkspace();

        // Update open tab if overwriting an open file
        const existingTab = get().openTabs.find((t) => t.path === clean);
        if (existingTab) {
            set((state) => ({
                openTabs: state.openTabs.map((t) =>
                    t.path === clean
                        ? {
                              ...t,
                              canonicalContent: canonical,
                              isDirty: false,
                              cleanSnapshot:
                                  typeof payload === 'string' ? payload : JSON.stringify(canonical),
                          }
                        : t
                ),
            }));
        } else if (options?.openTab) {
            await get().openTab(fileTarget);
        }

        if (import.meta.env.MODE !== 'test') {
            const activeProjId = workspaceIndexSync.getCurrentProjectId();
            const plain = extractCanonicalPlainText(canonical);
            if (activeProjId && plain.trim()) {
                workspaceIndexSync
                    .syncDocument(activeProjId, clean, fileName, plain, Date.now())
                    .catch(() => {});
            }
        }

        return clean;
    },

    moveFile: async (file, destinationFolderPath) => {
        const cleanDestFolder = destinationFolderPath.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
        const newRelPath = cleanDestFolder ? `${cleanDestFolder}/${file.name}` : file.name;
        if (newRelPath === file.path) return newRelPath;

        const destFolder = await get().ensureFolderPath(cleanDestFolder);
        const conflict = destFolder.children.find((c) => c.name === file.name);
        if (conflict) {
            throw new Error(`Destination already contains "${newRelPath}".`);
        }

        const nativeParentDir =
            typeof file.parentHandle === 'string'
                ? file.parentHandle
                : file.absolutePath
                  ? getParentPath(file.absolutePath)
                  : null;

        const destNativeDir =
            destFolder.absolutePath ||
            (typeof destFolder.handle === 'string' ? destFolder.handle : null);

        if (
            nativeParentDir &&
            destNativeDir &&
            (!file.parentHandle || typeof file.parentHandle.getFileHandle !== 'function')
        ) {
            const oldAbsPath = file.absolutePath || joinPath(nativeParentDir, file.name);
            const newAbsPath = joinPath(destNativeDir, file.name);
            await nativeFileSystemAdapter.renameEntry(oldAbsPath, newAbsPath, false);

            const oldDraft = await draftManager.getDraft(file.path);
            if (oldDraft) {
                await draftManager.saveDraft(newRelPath, oldDraft.content, oldDraft.diskBaselineTimestamp, {
                    canonicalContent: oldDraft.canonicalContent,
                    isBinary: oldDraft.isBinary,
                });
                await draftManager.clearDraft(file.path);
            }

            set((state) => ({
                openTabs: state.openTabs.map((t) =>
                    t.path === file.path
                        ? {
                              ...t,
                              path: newRelPath,
                              absolutePath: newAbsPath,
                              handle: newAbsPath,
                              parentHandle: destNativeDir,
                          }
                        : t
                ),
                activeTabPath: state.activeTabPath === file.path ? newRelPath : state.activeTabPath,
            }));
        } else {
            const oldFileObj = await file.handle.getFile();
            const newFileHandle = await destFolder.handle.getFileHandle(file.name, { create: true });
            const writable = await newFileHandle.createWritable();
            await writable.write(await oldFileObj.arrayBuffer());
            await writable.close();
            await file.parentHandle.removeEntry(file.name);

            const oldDraft = await draftManager.getDraft(file.path);
            if (oldDraft) {
                await draftManager.saveDraft(newRelPath, oldDraft.content, oldDraft.diskBaselineTimestamp, {
                    canonicalContent: oldDraft.canonicalContent,
                    isBinary: oldDraft.isBinary,
                });
                await draftManager.clearDraft(file.path);
            }

            set((state) => ({
                openTabs: state.openTabs.map((t) =>
                    t.path === file.path
                        ? {
                              ...t,
                              path: newRelPath,
                              handle: newFileHandle,
                              parentHandle: destFolder.handle,
                          }
                        : t
                ),
                activeTabPath: state.activeTabPath === file.path ? newRelPath : state.activeTabPath,
            }));
        }

        if (import.meta.env.MODE !== 'test') {
            const activeProjId = workspaceIndexSync.getCurrentProjectId();
            if (activeProjId) {
                workspaceIndexSync.deleteDocument(activeProjId, file.path).catch(() => {});
            }
        }

        await get().refreshWorkspace();
        return newRelPath;
    },
}));


