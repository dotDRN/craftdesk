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
    getBaseName,
    getParentPath,
    isDesktopRuntime,
    joinPath,
    normalizeSlashes,
    type FileEntryNode,
} from '../core/filesystem/IFileSystemAdapter';
import { trashManager, getExpiredTrashItems, type TrashItem } from '../core/filesystem/TrashManager';
import { workspaceIndexSync, type ProjectInfo } from '../core/filesystem/WorkspaceIndexSync';
import { useContextStore } from '../stores/useContextStore';
import { useChatStore } from '../stores/useChatStore';
import { useAIPermissionsStore } from '../stores/useAIPermissionsStore';
import { useAIAgentStore } from '../stores/useAIAgentStore';
import { useProposalStore } from '../stores/useProposalStore';
import { useFileClipboardStore } from '../stores/useFileClipboardStore';
import { useUIStore } from '../stores/useUIStore';
import { useSettingsStore } from '../stores/useSettingsStore';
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
    trashItems: TrashItem[];
    selectedNodePath: string;
    expandedFolders: string[];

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
    closeOtherTabs: (keepPath: string) => void;
    closeTabsToRight: (path: string) => void;
    closeSavedTabs: () => void;
    closeAllTabs: () => void;
    setActiveTab: (path: string) => void;
    markDirty: (path: string, isDirty: boolean) => void;
    setTabSaving: (path: string, isSaving: boolean, error?: string | null) => void;
    updateCleanSnapshot: (path: string, cleanSnapshot: string, diskBaselineTimestamp?: number) => void;
    updateTabContent: (path: string, canonical: CanonicalDocument) => void;
    saveTabNow: (path: string) => Promise<boolean>;
    saveAllTabs: () => Promise<number>;
    saveTabAs: (path: string, newRelativePath: string) => Promise<string>;
    createFile: (parentFolder: WorkspaceFolder, name: string) => Promise<void>;
    createFolder: (parentFolder: WorkspaceFolder, name: string) => Promise<void>;
    renameFile: (file: WorkspaceFile, newName: string) => Promise<void>;
    renameFolder: (folder: WorkspaceFolder, newName: string) => Promise<void>;
    deleteFile: (file: WorkspaceFile, options?: { permanent?: boolean }) => Promise<void>;
    deleteFolder: (folder: WorkspaceFolder, options?: { permanent?: boolean }) => Promise<void>;
    refreshTrash: () => Promise<void>;
    restoreFromTrash: (itemId: string) => Promise<{ restoredPath: string; renamed: boolean }>;
    permanentlyDeleteTrashItem: (itemId: string) => Promise<void>;
    emptyTrash: () => Promise<void>;
    purgeExpiredTrashNow: () => Promise<number>;
    restoreExpiredTrashItems: () => Promise<{ restored: number; failed: number }>;
    findNodeByRelativePath: (relativePath: string) => WorkspaceFile | WorkspaceFolder | null;
    getCompactWorkspaceTree: () => Array<{ path: string; type: 'file' | 'folder' }>;
    ensureFolderPath: (relativeFolderPath: string) => Promise<WorkspaceFolder>;
    createFileWithContent: (
        relativePath: string,
        content: string | CanonicalDocument,
        options?: { openTab?: boolean; overwrite?: boolean }
    ) => Promise<string>;
    moveFile: (file: WorkspaceFile, destinationFolderPath: string) => Promise<string>;
    moveFolder: (folder: WorkspaceFolder, destinationFolderPath: string) => Promise<string>;
    copyFile: (file: WorkspaceFile, destinationFolderPath: string, customName?: string) => Promise<string>;
    duplicateFile: (file: WorkspaceFile) => Promise<string>;
    copyFolder: (folder: WorkspaceFolder, destinationFolderPath: string, customName?: string) => Promise<string>;
    duplicateFolder: (folder: WorkspaceFolder) => Promise<string>;
    pasteFromClipboard: (targetFolder: WorkspaceFolder) => Promise<string[]>;
    importFilesToFolder: (
        targetFolder: WorkspaceFolder,
        options?: { files?: File[]; nativePaths?: string[]; convertToMarkdown?: boolean; openFirst?: boolean }
    ) => Promise<string[]>;
    convertFileFormat: (
        file: WorkspaceFile,
        targetFormatId: 'md' | 'docx' | 'rtf' | 'html' | 'txt',
        options?: { openTab?: boolean }
    ) => Promise<string>;
    downloadFile: (file: WorkspaceFile) => Promise<void>;
    setSelectedNodePath: (path: string) => void;
    toggleFolderExpanded: (path: string) => void;
    setFolderExpanded: (path: string, expanded: boolean) => void;
    expandAllFolders: () => void;
    collapseAllFolders: () => void;
    revealPathInExplorer: (path: string) => void;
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

const IGNORED_BROWSER_ENTRY_NAMES = new Set(['.git', '.studio', 'node_modules', '.DS_Store', '.trash']);

function isIgnoredBrowserEntry(name: string): boolean {
    if (IGNORED_BROWSER_ENTRY_NAMES.has(name)) return true;
    return useSettingsStore.getState().files.ignoredFolders.includes(name);
}

const buildTree = async (dirHandle: any, parentPath = '', parentHandle: any | null = null): Promise<WorkspaceFolder> => {
    const children: (WorkspaceFile | WorkspaceFolder)[] = [];
    
    // @ts-ignore
    for await (const [name, handle] of dirHandle.entries()) {
        if (isIgnoredBrowserEntry(name)) continue;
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

export const readIndexableFileText = async (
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
    const maxRecents = useSettingsStore.getState().general.maxRecentProjects;
    const next = [entry, ...filtered].slice(0, maxRecents);
    saveStoredRecentProjects(next);
    return next;
}

const EXPANDED_FOLDERS_STORAGE_PREFIX = 'writing-studio-expanded-folders';

function getExpandedFoldersStorageKey(projectId: string | null): string {
    return projectId ? `${EXPANDED_FOLDERS_STORAGE_PREFIX}:${projectId}` : EXPANDED_FOLDERS_STORAGE_PREFIX;
}

function loadExpandedFolders(projectId: string | null): string[] {
    try {
        if (typeof window !== 'undefined' && window.localStorage) {
            const raw = window.localStorage.getItem(getExpandedFoldersStorageKey(projectId));
            if (raw) {
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed)) return parsed.filter((x): x is string => typeof x === 'string');
            }
        }
    } catch {
        // Ignore
    }
    return [];
}

function saveExpandedFolders(projectId: string | null, expanded: string[]): void {
    try {
        if (typeof window !== 'undefined' && window.localStorage) {
            window.localStorage.setItem(getExpandedFoldersStorageKey(projectId), JSON.stringify(expanded));
        }
    } catch {
        // Ignore
    }
}

const tabSaveFlushers = new Map<string, () => Promise<boolean>>();

export function registerTabSaveFlusher(path: string, flusher: () => Promise<boolean>): () => void {
    tabSaveFlushers.set(path, flusher);
    return () => {
        if (tabSaveFlushers.get(path) === flusher) {
            tabSaveFlushers.delete(path);
        }
    };
}

async function migrateFileMetadata(oldPath: string, newPath: string, newName: string): Promise<void> {
    const oldDraft = await draftManager.getDraft(oldPath);
    if (oldDraft) {
        await draftManager.saveDraft(newPath, oldDraft.content, oldDraft.diskBaselineTimestamp, {
            canonicalContent: oldDraft.canonicalContent,
            isBinary: oldDraft.isBinary,
        });
        await draftManager.clearDraft(oldPath);
    }

    const ctxStore = useContextStore.getState();
    const existingPin = ctxStore.attachedFiles.find((f) => f.path === oldPath);
    if (existingPin) {
        const { content, scope } = existingPin;
        ctxStore.detachFile(oldPath);
        ctxStore.attachFile(newPath, newName, content, scope);
    }

    if (import.meta.env.MODE !== 'test') {
        const activeProjId = workspaceIndexSync.getCurrentProjectId();
        if (activeProjId) {
            workspaceIndexSync.deleteDocument(activeProjId, oldPath).catch(() => {});
        }
    }
}

async function migrateFolderMetadata(
    oldFolderPath: string,
    newFolderPath: string,
    tabsInFolder: WorkspaceFile[],
): Promise<void> {
    const oldPrefix = oldFolderPath + '/';
    for (const tab of tabsInFolder) {
        if (tab.path.startsWith(oldPrefix)) {
            const rest = tab.path.slice(oldPrefix.length);
            const nextPath = `${newFolderPath}/${rest}`;
            const oldDraft = await draftManager.getDraft(tab.path);
            if (oldDraft) {
                await draftManager.saveDraft(nextPath, oldDraft.content, oldDraft.diskBaselineTimestamp, {
                    canonicalContent: oldDraft.canonicalContent,
                    isBinary: oldDraft.isBinary,
                });
                await draftManager.clearDraft(tab.path);
            }
            if (import.meta.env.MODE !== 'test') {
                const activeProjId = workspaceIndexSync.getCurrentProjectId();
                if (activeProjId) {
                    workspaceIndexSync.deleteDocument(activeProjId, tab.path).catch(() => {});
                }
            }
        }
    }

    const ctxStore = useContextStore.getState();
    const matchingPins = ctxStore.attachedFiles.filter((f) => f.path.startsWith(oldPrefix));
    for (const pin of matchingPins) {
        const rest = pin.path.slice(oldPrefix.length);
        const nextPath = `${newFolderPath}/${rest}`;
        ctxStore.detachFile(pin.path);
        ctxStore.attachFile(nextPath, pin.name, pin.content, pin.scope);
    }
}

async function cleanupDeletedFileMetadata(filePath: string): Promise<void> {
    await draftManager.clearDraft(filePath);
    const ctxStore = useContextStore.getState();
    if (ctxStore.isAttached(filePath)) {
        ctxStore.detachFile(filePath);
    }
    if (import.meta.env.MODE !== 'test') {
        const activeProjId = workspaceIndexSync.getCurrentProjectId();
        if (activeProjId) {
            workspaceIndexSync.deleteDocument(activeProjId, filePath).catch(() => {});
        }
    }
}

function collectFolderFilePaths(folder: WorkspaceFolder): string[] {
    const out: string[] = [];
    for (const child of folder.children) {
        if ('children' in child) {
            out.push(...collectFolderFilePaths(child as WorkspaceFolder));
        } else {
            out.push(child.path);
        }
    }
    return out;
}

async function cleanupDeletedFolderMetadata(folder: WorkspaceFolder): Promise<void> {
    const oldPrefix = folder.path + '/';
    const filePaths = collectFolderFilePaths(folder);
    const ctxStore = useContextStore.getState();
    const attachedUnder = ctxStore.attachedFiles
        .filter((f) => f.path.startsWith(oldPrefix))
        .map((f) => f.path);

    const allPaths = Array.from(new Set([...filePaths, ...attachedUnder]));
    for (const p of allPaths) {
        await draftManager.clearDraft(p);
        if (ctxStore.isAttached(p)) {
            ctxStore.detachFile(p);
        }
        if (import.meta.env.MODE !== 'test') {
            const activeProjId = workspaceIndexSync.getCurrentProjectId();
            if (activeProjId) {
                workspaceIndexSync.deleteDocument(activeProjId, p).catch(() => {});
            }
        }
    }
}

function generateUniqueChildName(
    existingChildren: Array<{ name: string }>,
    desiredName: string,
    suffixWord = 'copy',
): string {
    const existingNames = new Set(existingChildren.map((c) => c.name.toLowerCase()));
    if (!existingNames.has(desiredName.toLowerCase())) {
        return desiredName;
    }
    const dotIdx = desiredName.lastIndexOf('.');
    const hasExt = dotIdx > 0;
    const stem = hasExt ? desiredName.slice(0, dotIdx) : desiredName;
    const ext = hasExt ? desiredName.slice(dotIdx) : '';

    let candidate = `${stem} ${suffixWord}${ext}`;
    let counter = 2;
    while (existingNames.has(candidate.toLowerCase())) {
        candidate = `${stem} ${suffixWord} ${counter}${ext}`;
        counter += 1;
    }
    return candidate;
}

function triggerBrowserBlobDownload(blob: Blob, filename: string): void {
    if (typeof URL.createObjectURL !== 'function') return;
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const teardownActiveProjectState = () => {
    workspaceIndexSync.setCurrentProjectId(null);
    useAIAgentStore.getState().resetRun();
    useAIAgentStore.getState().keepChanges();
    useProposalStore.getState().reset();
    useContextStore.getState().resetLocalContext();
    useFileClipboardStore.getState().clearClipboard();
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

    const savedExpanded = loadExpandedFolders(projectId);
    useWorkspaceStore.setState((state) => ({
        activeProjectId: projectId,
        expandedFolders: savedExpanded,
        selectedNodePath: '',
        recentProjects: upsertRecentProjectList(state.recentProjects, recentEntry),
    }));

    trashManager
        .listTrashItems({ rootPath: cleanPath, rootHandle: dirHandle })
        .then((items) => {
            if (useWorkspaceStore.getState().activeProjectId === projectId) {
                useWorkspaceStore.setState({ trashItems: items });
            }
        })
        .catch(() => {});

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
    trashItems: [],
    selectedNodePath: '',
    expandedFolders: [],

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
                const starterName = useSettingsStore.getState().files.starterFileName || 'Chapter 1.md';
                if (createStarterFile) {
                    await nativeFileSystemAdapter.createFile(
                        newDirPath,
                        starterName,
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
            const starterName = useSettingsStore.getState().files.starterFileName || 'Chapter 1.md';
            if (createStarterFile) {
                const fileHandle = await newHandle.getFileHandle(starterName, { create: true });
                await browserFileSystemAdapter.writeFile(
                    fileHandle,
                    `# ${trimmedName}\n\n`,
                    { force: true },
                    starterName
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
            trashItems: [],
            selectedNodePath: '',
            expandedFolders: [],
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

    closeOtherTabs: (keepPath: string) => {
        set(state => {
            const kept = state.openTabs.filter(t => t.path === keepPath);
            return {
                openTabs: kept,
                activeTabPath: kept.length > 0 ? keepPath : null,
            };
        });
    },

    closeTabsToRight: (path: string) => {
        set(state => {
            const idx = state.openTabs.findIndex(t => t.path === path);
            if (idx === -1) return state;
            const newTabs = state.openTabs.slice(0, idx + 1);
            const activeStillOpen = newTabs.some(t => t.path === state.activeTabPath);
            return {
                openTabs: newTabs,
                activeTabPath: activeStillOpen ? state.activeTabPath : path,
            };
        });
    },

    closeSavedTabs: () => {
        set(state => {
            const newTabs = state.openTabs.filter(t => t.isDirty);
            const activeStillOpen = newTabs.some(t => t.path === state.activeTabPath);
            return {
                openTabs: newTabs,
                activeTabPath: activeStillOpen
                    ? state.activeTabPath
                    : newTabs.length > 0
                      ? newTabs[newTabs.length - 1].path
                      : null,
            };
        });
    },

    closeAllTabs: () => {
        set({
            openTabs: [],
            activeTabPath: null,
            pendingDraftRecovery: null,
            pendingConflict: null,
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

    saveTabNow: async (path: string) => {
        const flusher = tabSaveFlushers.get(path);
        if (flusher) {
            return flusher();
        }
        const currentTab = get().openTabs.find(t => t.path === path);
        if (!currentTab) return false;
        if (!currentTab.isDirty) return true;
        if (!hasReadableFileTarget(currentTab)) return false;

        const adapter = formatRegistry.getAdapterForExtension(currentTab.name);
        if (!adapter || !currentTab.canonicalContent) return false;

        const fsAdapter = getFileSystemAdapter(currentTab);
        const target = resolveFileTarget(currentTab);
        try {
            get().setTabSaving(path, true, null);
            const exported = await adapter.export(currentTab.canonicalContent);
            const snapshot = adapter.isBinary
                ? JSON.stringify(currentTab.canonicalContent)
                : (typeof exported === 'string' ? exported : await (exported as Blob).text()).replace(/\r\n/g, '\n');

            const expected = currentTab.loadedLastModified || currentTab.diskBaselineTimestamp;
            const writeRes = await fsAdapter.writeFile(
                target,
                exported,
                { expectedLastModified: expected },
                currentTab.path
            );
            get().updateCleanSnapshot(path, snapshot, writeRes.newLastModified);
            await draftManager.clearDraft(path);
            return true;
        } catch (err: any) {
            get().setTabSaving(path, false, err?.message || 'Save failed');
            return false;
        }
    },

    saveAllTabs: async () => {
        const dirtyTabs = get().openTabs.filter(t => t.isDirty);
        let saved = 0;
        for (const tab of dirtyTabs) {
            const ok = await get().saveTabNow(tab.path);
            if (ok) saved += 1;
        }
        return saved;
    },

    saveTabAs: async (path: string, newRelativePath: string) => {
        const tab = get().openTabs.find(t => t.path === path);
        if (!tab) {
            throw new Error(`Open tab "${path}" not found.`);
        }
        const contentToSave = tab.canonicalContent ?? createEmptyDocument();
        return get().createFileWithContent(newRelativePath, contentToSave, {
            openTab: true,
            overwrite: true,
        });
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

                await migrateFileMetadata(file.path, newPath, newName);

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
                    selectedNodePath: state.selectedNodePath === file.path ? newPath : state.selectedNodePath,
                }));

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
            
            await migrateFileMetadata(file.path, newPath, newName);

            set(state => ({
                openTabs: state.openTabs.map(t => 
                    t.path === file.path 
                        ? { ...t, name: newName, path: newPath, handle: newFileHandle } 
                        : t
                ),
                activeTabPath: state.activeTabPath === file.path ? newPath : state.activeTabPath,
                selectedNodePath: state.selectedNodePath === file.path ? newPath : state.selectedNodePath,
            }));
            
            await get().refreshWorkspace();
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

                await migrateFolderMetadata(folder.path, newFolderPath, get().openTabs);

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
                    const newExpanded = state.expandedFolders.map(p =>
                        p === folder.path ? newFolderPath : p.startsWith(oldPrefix) ? `${newFolderPath}/${p.slice(oldPrefix.length)}` : p
                    );
                    saveExpandedFolders(state.activeProjectId, newExpanded);
                    return {
                        openTabs: newTabs,
                        activeTabPath: newActivePath,
                        expandedFolders: newExpanded,
                        selectedNodePath: state.selectedNodePath === folder.path ? newFolderPath : state.selectedNodePath,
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
            const parts = folder.path.split('/');
            parts.pop();
            parts.push(newName);
            const newFolderPath = parts.join('/');
            await migrateFolderMetadata(folder.path, newFolderPath, get().openTabs);

            set(state => {
                let newActivePath = state.activeTabPath;
                const newTabs = state.openTabs.map(t => {
                    if (t.path.startsWith(oldPrefix)) {
                        const restOfPath = t.path.substring(oldPrefix.length);
                        const newPath = newFolderPath + '/' + restOfPath;
                        
                        if (state.activeTabPath === t.path) {
                            newActivePath = newPath;
                        }
                        return { ...t, path: newPath }; 
                    }
                    return t;
                });
                const newExpanded = state.expandedFolders.map(p =>
                    p === folder.path ? newFolderPath : p.startsWith(oldPrefix) ? `${newFolderPath}/${p.slice(oldPrefix.length)}` : p
                );
                saveExpandedFolders(state.activeProjectId, newExpanded);
                
                return { 
                    openTabs: newTabs,
                    activeTabPath: newActivePath,
                    expandedFolders: newExpanded,
                    selectedNodePath: state.selectedNodePath === folder.path ? newFolderPath : state.selectedNodePath,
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

    deleteFile: async (file, options) => {
        const nativeAbsPath =
            file.absolutePath || (typeof file.handle === 'string' ? file.handle : null);

        if (!file.parentHandle && !nativeAbsPath) {
            throw new Error("Cannot delete without parent handle.");
        }

        try {
            const { rootPath, rootHandle } = get();
            const permanent = Boolean(options?.permanent);

            if (!permanent && (rootPath || rootHandle)) {
                if (file.parentHandle && typeof file.parentHandle.queryPermission === 'function') {
                    const perm = await file.parentHandle.queryPermission({ mode: 'readwrite' });
                    if (perm !== 'granted' && typeof file.parentHandle.requestPermission === 'function') {
                        const granted = await file.parentHandle.requestPermission({ mode: 'readwrite' });
                        if (granted !== 'granted') {
                            throw new Error('Write permission is required to move files to Trash.');
                        }
                    }
                }
                const retentionDays = useSettingsStore.getState().files.trashRetentionDays;
                await trashManager.moveToTrash({ rootPath, rootHandle }, file, Date.now(), retentionDays);
                await cleanupDeletedFileMetadata(file.path);
                get().closeTab(file.path);
                await get().refreshTrash();
                await get().refreshWorkspace();
                return;
            }

            if (nativeAbsPath && (!file.parentHandle || typeof file.parentHandle.removeEntry !== 'function')) {
                await nativeFileSystemAdapter.deleteEntry(nativeAbsPath, false);
                await cleanupDeletedFileMetadata(file.path);
                get().closeTab(file.path);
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
            await cleanupDeletedFileMetadata(file.path);
            get().closeTab(file.path);
            await get().refreshWorkspace();
        } catch (e: any) {
            throw new Error("Failed to delete file: " + e.message);
        }
    },

    deleteFolder: async (folder, options) => {
        const nativeAbsPath =
            folder.absolutePath || (typeof folder.handle === 'string' ? folder.handle : null);

        if (!folder.parentHandle && (!nativeAbsPath || folder.path === '')) {
            throw new Error("Cannot delete workspace root.");
        }

        try {
            const { rootPath, rootHandle } = get();
            const permanent = Boolean(options?.permanent);

            if (!permanent && (rootPath || rootHandle)) {
                const retentionDays = useSettingsStore.getState().files.trashRetentionDays;
                await trashManager.moveToTrash({ rootPath, rootHandle }, folder, Date.now(), retentionDays);
            } else if (nativeAbsPath && (!folder.parentHandle || typeof folder.parentHandle.removeEntry !== 'function')) {
                await nativeFileSystemAdapter.deleteEntry(nativeAbsPath, true);
            } else {
                await folder.parentHandle.removeEntry(folder.name, { recursive: true });
            }

            await cleanupDeletedFolderMetadata(folder);

            const oldPrefix = folder.path + '/';
            set(state => {
                const newTabs = state.openTabs.filter(t => !t.path.startsWith(oldPrefix));
                let newActivePath = state.activeTabPath;
                if (newActivePath && newActivePath.startsWith(oldPrefix)) {
                    newActivePath = newTabs.length > 0 ? newTabs[newTabs.length-1].path : null;
                }
                const newExpanded = state.expandedFolders.filter(p => p !== folder.path && !p.startsWith(oldPrefix));
                saveExpandedFolders(state.activeProjectId, newExpanded);
                return {
                    openTabs: newTabs,
                    activeTabPath: newActivePath,
                    expandedFolders: newExpanded,
                    selectedNodePath: state.selectedNodePath === folder.path || state.selectedNodePath.startsWith(oldPrefix) ? '' : state.selectedNodePath,
                };
            });

            if (!permanent) {
                await get().refreshTrash();
            }
            await get().refreshWorkspace();
        } catch (e: any) {
            throw new Error("Failed to delete folder: " + e.message);
        }
    },

    refreshTrash: async () => {
        const { rootPath, rootHandle } = get();
        if (!rootPath && !rootHandle) {
            set({ trashItems: [] });
            return;
        }
        try {
            const items = await trashManager.listTrashItems({ rootPath, rootHandle });
            set({ trashItems: items });
        } catch {
            // Ignore trash read failure
        }
    },

    restoreFromTrash: async (itemId: string) => {
        const { rootPath, rootHandle } = get();
        const res = await trashManager.restoreTrashItem({ rootPath, rootHandle }, itemId);
        await get().refreshTrash();
        await get().refreshWorkspace();
        return { restoredPath: res.restoredPath, renamed: res.renamed };
    },

    permanentlyDeleteTrashItem: async (itemId: string) => {
        const { rootPath, rootHandle } = get();
        await trashManager.permanentlyDeleteTrashItem({ rootPath, rootHandle }, itemId);
        await get().refreshTrash();
    },

    emptyTrash: async () => {
        const { rootPath, rootHandle } = get();
        await trashManager.emptyTrash({ rootPath, rootHandle });
        set({ trashItems: [] });
    },

    purgeExpiredTrashNow: async () => {
        const { rootPath, rootHandle } = get();
        if (!rootPath && !rootHandle) return 0;
        const retentionDays = useSettingsStore.getState().files.trashRetentionDays;
        const { purgedCount, remaining } = await trashManager.purgeExpiredTrash(
            { rootPath, rootHandle },
            Date.now(),
            retentionDays,
        );
        set({ trashItems: remaining });
        return purgedCount;
    },

    restoreExpiredTrashItems: async () => {
        const { rootPath, rootHandle, trashItems } = get();
        if (!rootPath && !rootHandle) return { restored: 0, failed: 0 };
        const retentionDays = useSettingsStore.getState().files.trashRetentionDays;
        const expired = getExpiredTrashItems(trashItems, retentionDays);
        let restored = 0;
        let failed = 0;
        for (const item of expired) {
            try {
                await trashManager.restoreTrashItem({ rootPath, rootHandle }, item.id);
                restored += 1;
            } catch {
                failed += 1;
            }
        }
        await get().refreshTrash();
        await get().refreshWorkspace();
        return { restored, failed };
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

        await migrateFileMetadata(file.path, newRelPath, file.name);
        await get().refreshWorkspace();
        return newRelPath;
    },

    moveFolder: async (folder, destinationFolderPath) => {
        if (!folder.path) {
            throw new Error('Cannot move workspace root.');
        }
        const cleanDestFolder = destinationFolderPath.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
        if (cleanDestFolder === folder.path || cleanDestFolder.startsWith(folder.path + '/')) {
            throw new Error('Cannot move a folder into itself or one of its subfolders.');
        }

        const newFolderPath = cleanDestFolder ? `${cleanDestFolder}/${folder.name}` : folder.name;
        if (newFolderPath === folder.path) return newFolderPath;

        const destFolder = await get().ensureFolderPath(cleanDestFolder);
        const conflict = destFolder.children.find((c) => c.name === folder.name);
        if (conflict) {
            throw new Error(`Destination already contains "${newFolderPath}".`);
        }

        const nativeParentDir =
            typeof folder.parentHandle === 'string'
                ? folder.parentHandle
                : folder.absolutePath
                  ? getParentPath(folder.absolutePath)
                  : null;

        const destNativeDir =
            destFolder.absolutePath ||
            (typeof destFolder.handle === 'string' ? destFolder.handle : null);

        const oldPrefix = folder.path + '/';
        await migrateFolderMetadata(folder.path, newFolderPath, get().openTabs);

        if (
            nativeParentDir &&
            destNativeDir &&
            (!folder.parentHandle || typeof folder.parentHandle.getDirectoryHandle !== 'function')
        ) {
            const oldAbsPath = folder.absolutePath || joinPath(nativeParentDir, folder.name);
            const newAbsPath = joinPath(destNativeDir, folder.name);
            await nativeFileSystemAdapter.renameEntry(oldAbsPath, newAbsPath, true);

            set((state) => {
                let newActivePath = state.activeTabPath;
                const newTabs = state.openTabs.map((t) => {
                    if (t.path.startsWith(oldPrefix)) {
                        const rest = t.path.slice(oldPrefix.length);
                        const nextTabPath = `${newFolderPath}/${rest}`;
                        const nextAbsPath = joinPath(newAbsPath, rest);
                        if (state.activeTabPath === t.path) newActivePath = nextTabPath;
                        return {
                            ...t,
                            path: nextTabPath,
                            absolutePath: nextAbsPath,
                            handle: nextAbsPath,
                            parentHandle: getParentPath(nextAbsPath),
                        };
                    }
                    return t;
                });
                const newExpanded = state.expandedFolders.map((p) =>
                    p === folder.path
                        ? newFolderPath
                        : p.startsWith(oldPrefix)
                          ? `${newFolderPath}/${p.slice(oldPrefix.length)}`
                          : p
                );
                saveExpandedFolders(state.activeProjectId, newExpanded);
                return {
                    openTabs: newTabs,
                    activeTabPath: newActivePath,
                    expandedFolders: newExpanded,
                    selectedNodePath: state.selectedNodePath === folder.path ? newFolderPath : state.selectedNodePath,
                };
            });
        } else {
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

            const newDirHandle = await destFolder.handle.getDirectoryHandle(folder.name, { create: true });
            await copyDir(folder.handle, newDirHandle);
            await folder.parentHandle.removeEntry(folder.name, { recursive: true });

            set((state) => {
                let newActivePath = state.activeTabPath;
                const newTabs = state.openTabs.map((t) => {
                    if (t.path.startsWith(oldPrefix)) {
                        const rest = t.path.slice(oldPrefix.length);
                        const nextTabPath = `${newFolderPath}/${rest}`;
                        if (state.activeTabPath === t.path) newActivePath = nextTabPath;
                        return { ...t, path: nextTabPath };
                    }
                    return t;
                });
                const newExpanded = state.expandedFolders.map((p) =>
                    p === folder.path
                        ? newFolderPath
                        : p.startsWith(oldPrefix)
                          ? `${newFolderPath}/${p.slice(oldPrefix.length)}`
                          : p
                );
                saveExpandedFolders(state.activeProjectId, newExpanded);
                return {
                    openTabs: newTabs,
                    activeTabPath: newActivePath,
                    expandedFolders: newExpanded,
                    selectedNodePath: state.selectedNodePath === folder.path ? newFolderPath : state.selectedNodePath,
                };
            });

            await get().refreshWorkspace();
            const freshRoot = get().rootFolder;
            if (freshRoot) {
                set((state) => ({
                    openTabs: state.openTabs.map((t) => {
                        const freshNode = findNodeByPath(freshRoot, t.path);
                        if (freshNode && !('children' in freshNode)) {
                            return {
                                ...t,
                                handle: (freshNode as WorkspaceFile).handle,
                                parentHandle: (freshNode as WorkspaceFile).parentHandle,
                            };
                        }
                        return t;
                    }),
                }));
            }
            return newFolderPath;
        }

        await get().refreshWorkspace();
        return newFolderPath;
    },

    copyFile: async (file, destinationFolderPath, customName) => {
        const cleanDestFolder = destinationFolderPath.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
        const destFolder = await get().ensureFolderPath(cleanDestFolder);
        const targetName = customName
            ? customName
            : generateUniqueChildName(destFolder.children, file.name, 'copy');
        const newRelPath = cleanDestFolder ? `${cleanDestFolder}/${targetName}` : targetName;

        const destNativeDir =
            destFolder.absolutePath ||
            (typeof destFolder.handle === 'string' ? destFolder.handle : null);
        const srcNativePath =
            file.absolutePath || (typeof file.handle === 'string' ? file.handle : null);

        if (destNativeDir && srcNativePath && (!destFolder.handle || typeof destFolder.handle.getFileHandle !== 'function')) {
            const destAbs = joinPath(destNativeDir, targetName);
            await nativeFileSystemAdapter.copyFileEntry(srcNativePath, destAbs);
        } else if (file.handle && typeof file.handle.getFile === 'function' && destFolder.handle) {
            const fileObj = await file.handle.getFile();
            const newHandle = await destFolder.handle.getFileHandle(targetName, { create: true });
            const writable = await newHandle.createWritable();
            await writable.write(await fileObj.arrayBuffer());
            await writable.close();
        } else {
            throw new Error(`Cannot copy file "${file.path}".`);
        }

        await get().refreshWorkspace();
        return newRelPath;
    },

    duplicateFile: async (file) => {
        const parentRel = getParentPath(file.path);
        return get().copyFile(file, parentRel);
    },

    copyFolder: async (folder, destinationFolderPath, customName) => {
        if (!folder.path) {
            throw new Error('Cannot copy workspace root.');
        }
        const cleanDestFolder = destinationFolderPath.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
        if (cleanDestFolder === folder.path || cleanDestFolder.startsWith(folder.path + '/')) {
            throw new Error('Cannot copy a folder into itself or one of its subfolders.');
        }
        const destFolder = await get().ensureFolderPath(cleanDestFolder);
        const targetName = customName
            ? customName
            : generateUniqueChildName(destFolder.children, folder.name, 'copy');
        const newRelPath = cleanDestFolder ? `${cleanDestFolder}/${targetName}` : targetName;

        const destNativeDir =
            destFolder.absolutePath ||
            (typeof destFolder.handle === 'string' ? destFolder.handle : null);
        const srcNativePath =
            folder.absolutePath || (typeof folder.handle === 'string' ? folder.handle : null);

        if (destNativeDir && srcNativePath && (!destFolder.handle || typeof destFolder.handle.getDirectoryHandle !== 'function')) {
            const destAbs = joinPath(destNativeDir, targetName);
            await nativeFileSystemAdapter.copyDirectoryEntry(srcNativePath, destAbs);
        } else if (folder.handle && destFolder.handle && typeof destFolder.handle.getDirectoryHandle === 'function') {
            const copyDir = async (srcHandle: any, destParentHandle: any, dirName: string) => {
                const createdDir = await destParentHandle.getDirectoryHandle(dirName, { create: true });
                for await (const [entryName, entryHandle] of srcHandle.entries()) {
                    if (entryHandle.kind === 'file') {
                        const fileData = await entryHandle.getFile();
                        const targetFile = await createdDir.getFileHandle(entryName, { create: true });
                        const writable = await targetFile.createWritable();
                        await writable.write(await fileData.arrayBuffer());
                        await writable.close();
                    } else if (entryHandle.kind === 'directory') {
                        await copyDir(entryHandle, createdDir, entryName);
                    }
                }
            };
            await copyDir(folder.handle, destFolder.handle, targetName);
        } else {
            throw new Error(`Cannot copy folder "${folder.path}".`);
        }

        await get().refreshWorkspace();
        return newRelPath;
    },

    duplicateFolder: async (folder) => {
        const parentRel = getParentPath(folder.path);
        return get().copyFolder(folder, parentRel);
    },

    pasteFromClipboard: async (targetFolder) => {
        const clipboard = useFileClipboardStore.getState();
        if (!clipboard.mode || clipboard.items.length === 0) return [];

        const destPath = targetFolder.path || '';
        const resultingPaths: string[] = [];

        for (const entry of clipboard.items) {
            const node = get().findNodeByRelativePath(entry.path);
            if (!node) continue;

            if (clipboard.mode === 'cut') {
                if ('children' in node) {
                    resultingPaths.push(await get().moveFolder(node as WorkspaceFolder, destPath));
                } else {
                    resultingPaths.push(await get().moveFile(node as WorkspaceFile, destPath));
                }
            } else {
                if ('children' in node) {
                    resultingPaths.push(await get().copyFolder(node as WorkspaceFolder, destPath));
                } else {
                    resultingPaths.push(await get().copyFile(node as WorkspaceFile, destPath));
                }
            }
        }

        if (clipboard.mode === 'cut') {
            clipboard.clearClipboard();
        }
        return resultingPaths;
    },

    importFilesToFolder: async (targetFolder, options) => {
        const destRel = targetFolder.path || '';
        const destFolder = await get().ensureFolderPath(destRel);
        const importedPaths: string[] = [];

        const writeImportedBytes = async (
            rawName: string,
            bytes: Uint8Array,
            textContent?: string,
        ) => {
            let finalName = rawName;
            let payload: string | Uint8Array = bytes;

            if (options?.convertToMarkdown) {
                const sourceAdapter = formatRegistry.getAdapterForExtension(rawName);
                if (sourceAdapter && sourceAdapter.id !== 'md') {
                    const input = sourceAdapter.isBinary
                        ? new Uint8Array(bytes).buffer
                        : (textContent ?? new TextDecoder().decode(bytes));
                    const canonical = await sourceAdapter.import(input);
                    const mdAdapter = formatRegistry.getAdapter('md');
                    if (mdAdapter) {
                        const exportedMd = await mdAdapter.export(canonical);
                        payload = typeof exportedMd === 'string' ? exportedMd : new TextDecoder().decode(exportedMd as any);
                        const dotIdx = rawName.lastIndexOf('.');
                        finalName = `${dotIdx > 0 ? rawName.slice(0, dotIdx) : rawName}.md`;
                    }
                }
            } else if (!formatRegistry.getAdapterForExtension(rawName)?.isBinary && textContent !== undefined) {
                payload = textContent;
            }

            const existingChildren = (get().findNodeByRelativePath(destRel) as WorkspaceFolder | null)?.children ?? destFolder.children;
            const uniqueName = generateUniqueChildName(existingChildren, finalName, 'imported');
            const relPath = destRel ? `${destRel}/${uniqueName}` : uniqueName;

            const destNativeDir =
                destFolder.absolutePath ||
                (typeof destFolder.handle === 'string' ? destFolder.handle : null);

            if (destNativeDir && (!destFolder.handle || typeof destFolder.handle.getFileHandle !== 'function')) {
                const absPath = joinPath(destNativeDir, uniqueName);
                await nativeFileSystemAdapter.writeFile(absPath, payload, { force: true }, relPath);
            } else if (destFolder.handle && typeof destFolder.handle.getFileHandle === 'function') {
                const newHandle = await destFolder.handle.getFileHandle(uniqueName, { create: true });
                await browserFileSystemAdapter.writeFile(newHandle, payload, { force: true }, relPath);
            }
            importedPaths.push(relPath);
        };

        if (options?.nativePaths && options.nativePaths.length > 0) {
            for (const srcPath of options.nativePaths) {
                const name = getBaseName(srcPath);
                if (!name) continue;
                const readRes = await nativeFileSystemAdapter.readFile(srcPath, { binary: true });
                const bytes = readRes.binaryContent ? new Uint8Array(readRes.binaryContent) : new Uint8Array(0);
                const isBin = Boolean(formatRegistry.getAdapterForExtension(name)?.isBinary);
                const text = isBin ? undefined : new TextDecoder().decode(bytes);
                await writeImportedBytes(name, bytes, text);
            }
        } else if (options?.files && options.files.length > 0) {
            for (const fileObj of options.files) {
                const buf = await fileObj.arrayBuffer();
                const bytes = new Uint8Array(buf);
                const isBin = Boolean(formatRegistry.getAdapterForExtension(fileObj.name)?.isBinary);
                const text = isBin ? undefined : await fileObj.text();
                await writeImportedBytes(fileObj.name, bytes, text);
            }
        } else if (isDesktopRuntime()) {
            const picked = await nativeFileSystemAdapter.pickFiles('Import Files into Workspace', [
                { name: 'Documents', extensions: ['md', 'markdown', 'txt', 'docx', 'rtf', 'html', 'htm', 'fountain'] },
                { name: 'All Files', extensions: ['*'] },
            ]);
            for (const srcPath of picked) {
                const name = getBaseName(srcPath);
                if (!name) continue;
                const readRes = await nativeFileSystemAdapter.readFile(srcPath, { binary: true });
                const bytes = readRes.binaryContent ? new Uint8Array(readRes.binaryContent) : new Uint8Array(0);
                const isBin = Boolean(formatRegistry.getAdapterForExtension(name)?.isBinary);
                const text = isBin ? undefined : new TextDecoder().decode(bytes);
                await writeImportedBytes(name, bytes, text);
            }
        } else if (typeof window !== 'undefined') {
            let pickedFiles: File[] = [];
            if ('showOpenFilePicker' in window) {
                try {
                    // @ts-expect-error File System Access API
                    const handles = await window.showOpenFilePicker({
                        multiple: true,
                        types: [
                            {
                                description: 'Supported Documents',
                                accept: {
                                    'text/markdown': ['.md', '.markdown'],
                                    'text/plain': ['.txt', '.fountain'],
                                    'text/html': ['.html', '.htm'],
                                    'application/rtf': ['.rtf'],
                                    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
                                },
                            },
                        ],
                    });
                    pickedFiles = await Promise.all(handles.map((h: any) => h.getFile()));
                } catch (err: any) {
                    if (err?.name === 'AbortError') return [];
                }
            } else {
                pickedFiles = await new Promise<File[]>((resolve) => {
                    const input = document.createElement('input');
                    input.type = 'file';
                    input.multiple = true;
                    input.accept = '.md,.markdown,.txt,.docx,.rtf,.html,.htm,.fountain';
                    input.onchange = () => resolve(Array.from(input.files || []));
                    input.oncancel = () => resolve([]);
                    input.click();
                });
            }
            for (const fileObj of pickedFiles) {
                const buf = await fileObj.arrayBuffer();
                const bytes = new Uint8Array(buf);
                const isBin = Boolean(formatRegistry.getAdapterForExtension(fileObj.name)?.isBinary);
                const text = isBin ? undefined : await fileObj.text();
                await writeImportedBytes(fileObj.name, bytes, text);
            }
        }

        if (importedPaths.length > 0) {
            await get().refreshWorkspace();
            if (options?.openFirst !== false) {
                const firstNode = get().findNodeByRelativePath(importedPaths[0]);
                if (firstNode && !('children' in firstNode)) {
                    const adapter = formatRegistry.getAdapterForExtension(firstNode.name);
                    if (adapter) {
                        await get().openTab(firstNode as WorkspaceFile);
                    }
                }
            }
        }

        return importedPaths;
    },

    convertFileFormat: async (file, targetFormatId, options) => {
        const targetAdapter = formatRegistry.getAdapter(targetFormatId);
        if (!targetAdapter) {
            throw new Error(`Unsupported target format: "${targetFormatId}".`);
        }
        const sourceAdapter = formatRegistry.getAdapterForExtension(file.name);
        const openTab = get().openTabs.find((t) => t.path === file.path);

        let canonical: CanonicalDocument;
        if (openTab?.canonicalContent) {
            canonical = openTab.canonicalContent;
        } else {
            const isBinary = Boolean(sourceAdapter?.isBinary);
            const fsAdapter = getFileSystemAdapter(file);
            const res = await fsAdapter.readFile(resolveFileTarget(file), { binary: isBinary });
            if (sourceAdapter) {
                if (isBinary) {
                    canonical = res.binaryContent && res.binaryContent.byteLength > 0
                        ? await sourceAdapter.import(res.binaryContent)
                        : createEmptyDocument();
                } else {
                    canonical = await sourceAdapter.import(res.content.replace(/\r\n/g, '\n'));
                }
            } else {
                const lines = res.content.replace(/\r\n/g, '\n').split(/\n\n+/);
                canonical = {
                    type: 'document',
                    children: lines.map((l) => ({
                        type: 'paragraph',
                        children: [{ type: 'text', text: l }],
                    })),
                };
            }
        }

        const parentRel = getParentPath(file.path);
        const parentFolder = await get().ensureFolderPath(parentRel);
        const dotIdx = file.name.lastIndexOf('.');
        const stem = dotIdx > 0 ? file.name.slice(0, dotIdx) : file.name;
        const desiredExt = targetAdapter.extensions[0] || `.${targetFormatId}`;
        const desiredName = `${stem}${desiredExt.startsWith('.') ? desiredExt : `.${desiredExt}`}`;
        const finalName = generateUniqueChildName(parentFolder.children, desiredName, 'converted');
        const newRelPath = parentRel ? `${parentRel}/${finalName}` : finalName;

        return get().createFileWithContent(newRelPath, canonical, {
            openTab: options?.openTab ?? false,
            overwrite: false,
        });
    },

    downloadFile: async (file) => {
        const adapter = formatRegistry.getAdapterForExtension(file.name);
        const isBinary = Boolean(adapter?.isBinary);
        const openTab = get().openTabs.find((t) => t.path === file.path);

        let payload: string | ArrayBuffer | Uint8Array | Blob;
        if (openTab?.canonicalContent && adapter) {
            payload = await adapter.export(openTab.canonicalContent);
        } else if (hasReadableFileTarget(file)) {
            const fsAdapter = getFileSystemAdapter(file);
            const res = await fsAdapter.readFile(resolveFileTarget(file), { binary: isBinary });
            payload = isBinary ? (res.binaryContent ?? new ArrayBuffer(0)) : res.content;
        } else {
            throw new Error(`File "${file.name}" cannot be read for download.`);
        }

        if (isDesktopRuntime()) {
            const ext = file.name.includes('.') ? file.name.split('.').pop() || 'txt' : 'txt';
            const savePath = await nativeFileSystemAdapter.pickSaveFile(file.name, [
                { name: adapter?.name || 'Document', extensions: [ext] },
            ]);
            if (!savePath) return;
            await nativeFileSystemAdapter.writeFile(savePath, payload, { force: true }, file.name);
            return;
        }

        if (typeof window !== 'undefined' && 'showSaveFilePicker' in window) {
            try {
                // @ts-expect-error File System Access API
                const handle = await window.showSaveFilePicker({ suggestedName: file.name });
                await browserFileSystemAdapter.writeFile(handle, payload, { force: true }, file.name);
                return;
            } catch (err: any) {
                if (err?.name === 'AbortError') return;
            }
        }

        const blobPart = payload instanceof Uint8Array ? new Uint8Array(payload) : payload;
        const blob = blobPart instanceof Blob ? blobPart : new Blob([blobPart]);
        triggerBrowserBlobDownload(blob, file.name);
    },

    setSelectedNodePath: (path: string) => {
        set({ selectedNodePath: path });
    },

    toggleFolderExpanded: (path: string) => {
        set((state) => {
            const exists = state.expandedFolders.includes(path);
            const next = exists
                ? state.expandedFolders.filter((p) => p !== path)
                : [...state.expandedFolders, path];
            saveExpandedFolders(state.activeProjectId, next);
            return { expandedFolders: next };
        });
    },

    setFolderExpanded: (path: string, expanded: boolean) => {
        if (!path) return;
        set((state) => {
            const exists = state.expandedFolders.includes(path);
            if (expanded && exists) return state;
            if (!expanded && !exists) return state;
            const next = expanded
                ? [...state.expandedFolders, path]
                : state.expandedFolders.filter((p) => p !== path);
            saveExpandedFolders(state.activeProjectId, next);
            return { expandedFolders: next };
        });
    },

    expandAllFolders: () => {
        const root = get().rootFolder;
        if (!root) return;
        const allFolders: string[] = [];
        const walk = (folder: WorkspaceFolder) => {
            for (const child of folder.children) {
                if ('children' in child) {
                    allFolders.push(child.path);
                    walk(child as WorkspaceFolder);
                }
            }
        };
        walk(root);
        saveExpandedFolders(get().activeProjectId, allFolders);
        set({ expandedFolders: allFolders });
    },

    collapseAllFolders: () => {
        saveExpandedFolders(get().activeProjectId, []);
        set({ expandedFolders: [] });
    },

    revealPathInExplorer: (path: string) => {
        const clean = normalizeSlashes(path);
        const parts = clean.split('/').filter(Boolean);
        const ancestors: string[] = [];
        for (let i = 1; i < parts.length; i++) {
            ancestors.push(parts.slice(0, i).join('/'));
        }
        set((state) => {
            const next = Array.from(new Set([...state.expandedFolders, ...ancestors]));
            saveExpandedFolders(state.activeProjectId, next);
            return { expandedFolders: next, selectedNodePath: clean };
        });
    },
}));


