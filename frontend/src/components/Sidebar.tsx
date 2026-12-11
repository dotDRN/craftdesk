import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useWorkspaceStore } from '../stores/useWorkspaceStore';
import type { WorkspaceFile, WorkspaceFolder } from '../stores/useWorkspaceStore';
import {
  Folder,
  FileText,
  ChevronRight,
  ChevronDown,
  FolderOpen,
  FilePlus,
  FolderPlus,
  RefreshCw,
  Pin,
  Upload,
  ChevronsDownUp,
  ListFilter,
  ArrowUpDown,
  X,
  Trash2,
} from 'lucide-react';
import { formatRegistry } from '../features/formats/FormatRegistry';
import { useContextStore, isContextSupportedFile } from '../stores/useContextStore';
import { extractTextFromWorkspaceFile } from '../features/formats/extractContextFileText';
import { useUIStore } from '../stores/useUIStore';
import { useFileClipboardStore } from '../stores/useFileClipboardStore';
import { useToastStore } from '../stores/useToastStore';
import { useSettingsStore } from '../stores/useSettingsStore';
import { getParentPath, isDesktopRuntime } from '../core/filesystem/IFileSystemAdapter';
import { revealInOSExplorer } from '../core/filesystem/NativeFileSystemAdapter';
import { DocumentOutlinePanel } from './workspace/DocumentOutlinePanel';
import { InlineTreeInput } from './sidebar/InlineTreeInput';
import { SidebarContextMenu, type ContextTarget } from './sidebar/SidebarContextMenu';
import { WorkspaceSearchPanel } from './sidebar/WorkspaceSearchPanel';

type SortMode = 'nameAsc' | 'nameDesc' | 'type';

interface InlineEditState {
  mode: 'newFile' | 'newFolder' | 'renameFile' | 'renameFolder';
  parentFolderPath: string; // For newFile/newFolder
  targetPath?: string; // For renameFile/renameFolder
  initialValue: string;
}

interface PendingTrashConfirm {
  kind: 'file' | 'folder';
  node: WorkspaceFile | WorkspaceFolder;
  hasDirtyTabs: boolean;
}

interface ActiveDragState {
  kind: 'file' | 'folder';
  path: string;
  name: string;
  x: number;
  y: number;
}

function getFileIconColor(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) return 'text-sky-500';
  if (lower.endsWith('.docx')) return 'text-blue-500';
  if (lower.endsWith('.rtf')) return 'text-amber-500';
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'text-orange-500';
  if (lower.endsWith('.txt')) return 'text-[var(--text-muted)]';
  return 'text-[var(--text-muted)]/60';
}

function sortChildren(
  children: (WorkspaceFile | WorkspaceFolder)[],
  sortMode: SortMode,
): (WorkspaceFile | WorkspaceFolder)[] {
  const copy = [...children];
  copy.sort((a, b) => {
    const aDir = 'children' in a;
    const bDir = 'children' in b;
    if (aDir !== bDir) return aDir ? -1 : 1;

    if (sortMode === 'nameDesc') {
      return b.name.localeCompare(a.name);
    }
    if (sortMode === 'type' && !aDir && !bDir) {
      const extA = a.name.includes('.') ? a.name.split('.').pop()!.toLowerCase() : '';
      const extB = b.name.includes('.') ? b.name.split('.').pop()!.toLowerCase() : '';
      if (extA !== extB) return extA.localeCompare(extB);
    }
    return a.name.localeCompare(b.name);
  });
  return copy;
}

function folderMatchesFilter(node: WorkspaceFile | WorkspaceFolder, query: string): boolean {
  if (!query) return true;
  if (node.name.toLowerCase().includes(query)) return true;
  if ('children' in node) {
    return node.children.some((child) => folderMatchesFilter(child, query));
  }
  return false;
}

export const Sidebar = () => {
  const {
    rootFolder,
    rootHandle,
    openTabs,
    selectedNodePath,
    expandedFolders,
    loading,
    error,
    openWorkspace,
    requestPermission,
    refreshWorkspace,
    openTab,
    createFile,
    createFolder,
    createFileWithContent,
    ensureFolderPath,
    renameFile,
    renameFolder,
    deleteFile,
    deleteFolder,
    restoreFromTrash,
    moveFile,
    moveFolder,
    duplicateFile,
    duplicateFolder,
    pasteFromClipboard,
    importFilesToFolder,
    convertFileFormat,
    downloadFile,
    findNodeByRelativePath,
    setSelectedNodePath,
    toggleFolderExpanded,
    setFolderExpanded,
    collapseAllFolders,
  } = useWorkspaceStore();

  const isLeftSidebarOpen = useUIStore((s) => s.isLeftSidebarOpen);
  const leftSidebarWidth = useUIStore((s) => s.leftSidebarWidth);
  const setLeftSidebarWidth = useUIStore((s) => s.setLeftSidebarWidth);
  const sidebarTab = useUIStore((s) => s.sidebarTab);
  const setSidebarTab = useUIStore((s) => s.setSidebarTab);
  const openExportModalForFile = useUIStore((s) => s.openExportModalForFile);
  const setMoveTargetNode = useUIStore((s) => s.setMoveTargetNode);
  const pendingSidebarAction = useUIStore((s) => s.pendingSidebarAction);
  const clearSidebarAction = useUIStore((s) => s.clearSidebarAction);

  const clipboardMode = useFileClipboardStore((s) => s.mode);
  const clipboardItems = useFileClipboardStore((s) => s.items);
  const setClipboard = useFileClipboardStore((s) => s.setClipboard);
  const addToast = useToastStore((s) => s.addToast);

  const [contextMenu, setContextMenu] = useState<ContextTarget | null>(null);
  const [inlineEdit, setInlineEdit] = useState<InlineEditState | null>(null);
  const [trashConfirm, setTrashConfirm] = useState<PendingTrashConfirm | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const [showFilterBar, setShowFilterBar] = useState(false);
  const [filterQuery, setFilterQuery] = useState('');
  const defaultSortMode = useSettingsStore((s) => s.files.defaultSortMode);
  const [sortMode, setSortMode] = useState<SortMode>(defaultSortMode);

  useEffect(() => {
    setSortMode(defaultSortMode);
  }, [defaultSortMode]);

  // Pointer drag state for internal tree drag-and-drop
  const [activeDrag, setActiveDrag] = useState<ActiveDragState | null>(null);
  const [dropTargetFolderPath, setDropTargetFolderPath] = useState<string | null>(null);
  const [osDropFolderPath, setOsDropFolderPath] = useState<string | null>(null);

  const treeContainerRef = useRef<HTMLDivElement>(null);
  const pendingDragRef = useRef<{
    kind: 'file' | 'folder';
    path: string;
    name: string;
    startX: number;
    startY: number;
  } | null>(null);
  const activeDragRef = useRef<ActiveDragState | null>(null);
  const dropTargetRef = useRef<string | null>(null);
  const autoExpandTimerRef = useRef<number | null>(null);
  const autoExpandCandidateRef = useRef<string | null>(null);
  const isResizingRef = useRef(false);

  // Close context menu on outside click / Escape
  useEffect(() => {
    const handleClick = () => setContextMenu(null);
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setContextMenu(null);
        if (trashConfirm && !isDeleting) setTrashConfirm(null);
      }
    };
    document.addEventListener('click', handleClick);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('click', handleClick);
      window.removeEventListener('keydown', handleKey);
    };
  }, [trashConfirm, isDeleting]);

  const resolveTargetFolder = useCallback(
    (explicitPath?: string): WorkspaceFolder | null => {
      if (!rootFolder) return null;
      const candidatePath = explicitPath !== undefined ? explicitPath : selectedNodePath;
      if (!candidatePath) return rootFolder;
      const node = findNodeByRelativePath(candidatePath);
      if (!node) return rootFolder;
      if ('children' in node) return node as WorkspaceFolder;
      const parentRel = getParentPath(node.path);
      if (!parentRel) return rootFolder;
      const parentNode = findNodeByRelativePath(parentRel);
      return parentNode && 'children' in parentNode ? (parentNode as WorkspaceFolder) : rootFolder;
    },
    [rootFolder, selectedNodePath, findNodeByRelativePath],
  );

  const startInlineCreate = useCallback(
    (mode: 'newFile' | 'newFolder', targetFolder?: WorkspaceFolder | null) => {
      const folder = targetFolder ?? resolveTargetFolder();
      if (!folder) return;
      setSidebarTab('files');
      if (folder.path) {
        setFolderExpanded(folder.path, true);
      }
      setInlineEdit({
        mode,
        parentFolderPath: folder.path,
        initialValue: '',
      });
    },
    [resolveTargetFolder, setFolderExpanded, setSidebarTab],
  );

  const startInlineRename = useCallback(
    (node: WorkspaceFile | WorkspaceFolder, kind: 'file' | 'folder') => {
      if (!node.path) return;
      const parentRel = getParentPath(node.path);
      setSidebarTab('files');
      setInlineEdit({
        mode: kind === 'file' ? 'renameFile' : 'renameFolder',
        parentFolderPath: parentRel,
        targetPath: node.path,
        initialValue: node.name,
      });
    },
    [setSidebarTab],
  );

  // React to pending actions requested from Menu Bar / Command Palette / Ctrl+N
  useEffect(() => {
    if (!pendingSidebarAction || !rootFolder) return;
    if (pendingSidebarAction.type === 'newFile') {
      const target = pendingSidebarAction.targetPath
        ? resolveTargetFolder(pendingSidebarAction.targetPath)
        : resolveTargetFolder();
      startInlineCreate('newFile', target);
    } else if (pendingSidebarAction.type === 'newFolder') {
      const target = pendingSidebarAction.targetPath
        ? resolveTargetFolder(pendingSidebarAction.targetPath)
        : resolveTargetFolder();
      startInlineCreate('newFolder', target);
    } else if (pendingSidebarAction.type === 'rename' && pendingSidebarAction.targetPath) {
      const node = findNodeByRelativePath(pendingSidebarAction.targetPath);
      if (node && node.path) {
        startInlineRename(node, 'children' in node ? 'folder' : 'file');
      }
    }
    clearSidebarAction();
  }, [
    pendingSidebarAction,
    rootFolder,
    resolveTargetFolder,
    startInlineCreate,
    startInlineRename,
    findNodeByRelativePath,
    clearSidebarAction,
  ]);

  const handleTogglePin = async (file: WorkspaceFile) => {
    if (!isContextSupportedFile(file.name)) {
      useContextStore.getState().setError(`Cannot attach unsupported file "${file.name}".`);
      addToast(`Unsupported file format for AI context: ${file.name}`, { type: 'warning' });
      return;
    }

    const contextStore = useContextStore.getState();
    if (contextStore.isAttached(file.path)) {
      contextStore.detachFile(file.path);
      addToast(`Unpinned "${file.name}" from AI context`, { type: 'info' });
    } else {
      try {
        const tabs = useWorkspaceStore.getState().openTabs;
        const content = await extractTextFromWorkspaceFile(file, tabs);
        contextStore.attachFile(file.path, file.name, content);
        addToast(`Pinned "${file.name}" to AI context`, { type: 'success' });
      } catch (err: any) {
        contextStore.setError(`Failed to read "${file.name}": ${err.message}`);
        addToast(`Failed to pin "${file.name}": ${err.message}`, { type: 'error' });
      }
    }
  };

  const hasUnsavedChanges = useCallback(
    (node: WorkspaceFile | WorkspaceFolder): boolean => {
      if ('children' in node) {
        const prefix = node.path ? node.path + '/' : '';
        return openTabs.some((t) => (prefix ? t.path.startsWith(prefix) : true) && t.isDirty);
      }
      const tab = openTabs.find((t) => t.path === node.path);
      return Boolean(tab?.isDirty);
    },
    [openTabs],
  );

  const executeMoveToTrash = useCallback(
    async (node: WorkspaceFile | WorkspaceFolder, kind: 'file' | 'folder') => {
      const label = node.name;
      if (kind === 'folder') {
        await deleteFolder(node as WorkspaceFolder);
      } else {
        await deleteFile(node as WorkspaceFile);
      }
      const latestTrash = useWorkspaceStore.getState().trashItems;
      const latestItem = latestTrash.find((item) => item.originalPath === node.path);
      const retentionDays = useSettingsStore.getState().files.trashRetentionDays;
      const retentionText =
        retentionDays <= 0
          ? 'kept in Trash until manually deleted'
          : `auto-deletes in ${retentionDays} ${retentionDays === 1 ? 'day' : 'days'}`;

      addToast(`Moved "${label}" to Trash (${retentionText})`, {
        type: 'info',
        action: latestItem
          ? {
              label: 'Undo',
              onClick: async () => {
                try {
                  const res = await restoreFromTrash(latestItem.id);
                  addToast(`Restored "${res.restoredPath}"`, { type: 'success' });
                } catch (err: any) {
                  addToast(err?.message || 'Failed to restore item.', { type: 'error' });
                }
              },
            }
          : undefined,
      });
    },
    [deleteFile, deleteFolder, restoreFromTrash, addToast],
  );

  const requestMoveToTrash = useCallback(
    (node: WorkspaceFile | WorkspaceFolder, kind: 'file' | 'folder') => {
      const dirty = hasUnsavedChanges(node);
      const filesCfg = useSettingsStore.getState().files;
      const mustConfirm =
        dirty ||
        (kind === 'folder' ? filesCfg.confirmBeforeTrashFolder : filesCfg.confirmBeforeTrashFile);
      if (mustConfirm) {
        setTrashConfirm({ kind, node, hasDirtyTabs: dirty });
        return;
      }
      void executeMoveToTrash(node, kind).catch((err: any) => {
        addToast(err?.message || 'Failed to move item to Trash.', { type: 'error' });
      });
    },
    [hasUnsavedChanges, executeMoveToTrash, addToast],
  );

  const confirmTrashSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trashConfirm || isDeleting) return;
    setIsDeleting(true);
    try {
      await executeMoveToTrash(trashConfirm.node, trashConfirm.kind);
      setTrashConfirm(null);
    } catch (err: any) {
      addToast(err?.message || 'Failed to move item to Trash.', { type: 'error' });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleInlineCommit = async (finalName: string) => {
    if (!inlineEdit || !rootFolder) return;

    if (inlineEdit.mode === 'newFile') {
      if (finalName.includes('/')) {
        const fullRel = inlineEdit.parentFolderPath
          ? `${inlineEdit.parentFolderPath}/${finalName}`
          : finalName;
        await createFileWithContent(fullRel, '', { openTab: true, overwrite: false });
      } else {
        const parent = inlineEdit.parentFolderPath
          ? (findNodeByRelativePath(inlineEdit.parentFolderPath) as WorkspaceFolder | null)
          : rootFolder;
        if (!parent || !('children' in parent)) {
          throw new Error('Target folder not found.');
        }
        await createFile(parent, finalName);
      }
      setInlineEdit(null);
      return;
    }

    if (inlineEdit.mode === 'newFolder') {
      if (finalName.includes('/')) {
        const fullRel = inlineEdit.parentFolderPath
          ? `${inlineEdit.parentFolderPath}/${finalName}`
          : finalName;
        await ensureFolderPath(fullRel);
        setFolderExpanded(fullRel, true);
      } else {
        const parent = inlineEdit.parentFolderPath
          ? (findNodeByRelativePath(inlineEdit.parentFolderPath) as WorkspaceFolder | null)
          : rootFolder;
        if (!parent || !('children' in parent)) {
          throw new Error('Target folder not found.');
        }
        await createFolder(parent, finalName);
        const createdPath = parent.path ? `${parent.path}/${finalName}` : finalName;
        setFolderExpanded(createdPath, true);
      }
      setInlineEdit(null);
      return;
    }

    if (inlineEdit.mode === 'renameFile' && inlineEdit.targetPath) {
      const targetNode = findNodeByRelativePath(inlineEdit.targetPath);
      if (!targetNode || 'children' in targetNode) {
        throw new Error('Target file not found.');
      }
      await renameFile(targetNode as WorkspaceFile, finalName);
      setInlineEdit(null);
      return;
    }

    if (inlineEdit.mode === 'renameFolder' && inlineEdit.targetPath) {
      const targetNode = findNodeByRelativePath(inlineEdit.targetPath);
      if (!targetNode || !('children' in targetNode)) {
        throw new Error('Target folder not found.');
      }
      await renameFolder(targetNode as WorkspaceFolder, finalName);
      setInlineEdit(null);
    }
  };

  // Validate whether dragging sourcePath into destFolderPath is legal
  const isValidDropDestination = useCallback(
    (dragged: { kind: 'file' | 'folder'; path: string }, destFolderPath: string): boolean => {
      const currentParent = getParentPath(dragged.path);
      if (currentParent === destFolderPath) return false;
      if (dragged.kind === 'folder') {
        if (destFolderPath === dragged.path) return false;
        if (destFolderPath.startsWith(dragged.path + '/')) return false;
      }
      return true;
    },
    [],
  );

  // Global pointer tracking for internal drag & drop
  useEffect(() => {
    const clearAutoExpand = () => {
      if (autoExpandTimerRef.current !== null) {
        window.clearTimeout(autoExpandTimerRef.current);
        autoExpandTimerRef.current = null;
      }
      autoExpandCandidateRef.current = null;
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (pendingDragRef.current && !activeDragRef.current) {
        const dx = e.clientX - pendingDragRef.current.startX;
        const dy = e.clientY - pendingDragRef.current.startY;
        const dragThreshold = useSettingsStore.getState().files.dragThresholdPx;
        if (Math.hypot(dx, dy) >= dragThreshold) {
          const started: ActiveDragState = {
            kind: pendingDragRef.current.kind,
            path: pendingDragRef.current.path,
            name: pendingDragRef.current.name,
            x: e.clientX,
            y: e.clientY,
          };
          activeDragRef.current = started;
          setActiveDrag(started);
        }
      }

      if (!activeDragRef.current) return;

      const updated: ActiveDragState = {
        ...activeDragRef.current,
        x: e.clientX,
        y: e.clientY,
      };
      activeDragRef.current = updated;
      setActiveDrag(updated);

      const elUnder = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
      const dropEl = elUnder?.closest('[data-drop-folder-path]') as HTMLElement | null;
      const candidatePath = dropEl ? dropEl.getAttribute('data-drop-folder-path') : null;

      if (
        candidatePath !== null &&
        isValidDropDestination(activeDragRef.current, candidatePath)
      ) {
        dropTargetRef.current = candidatePath;
        setDropTargetFolderPath(candidatePath);

        if (candidatePath && autoExpandCandidateRef.current !== candidatePath) {
          clearAutoExpand();
          autoExpandCandidateRef.current = candidatePath;
          const expandDelay = useSettingsStore.getState().files.folderAutoExpandDelayMs;
          autoExpandTimerRef.current = window.setTimeout(() => {
            useWorkspaceStore.getState().setFolderExpanded(candidatePath, true);
          }, expandDelay);
        }
      } else {
        dropTargetRef.current = null;
        setDropTargetFolderPath(null);
        clearAutoExpand();
      }
    };

    const handlePointerUp = async () => {
      const dragged = activeDragRef.current;
      const destPath = dropTargetRef.current;

      pendingDragRef.current = null;
      activeDragRef.current = null;
      dropTargetRef.current = null;
      setActiveDrag(null);
      setDropTargetFolderPath(null);
      clearAutoExpand();

      if (!dragged || destPath === null) return;

      const node = useWorkspaceStore.getState().findNodeByRelativePath(dragged.path);
      if (!node) return;

      try {
        if (dragged.kind === 'file' && !('children' in node)) {
          await moveFile(node as WorkspaceFile, destPath);
        } else if (dragged.kind === 'folder' && 'children' in node) {
          await moveFolder(node as WorkspaceFolder, destPath);
        }
        if (destPath) {
          useWorkspaceStore.getState().setFolderExpanded(destPath, true);
        }
        addToast(`Moved "${dragged.name}" to ${destPath || 'workspace root'}`, {
          type: 'success',
        });
      } catch (err: any) {
        addToast(err?.message || `Failed to move "${dragged.name}".`, { type: 'error' });
      }
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
      clearAutoExpand();
    };
  }, [isValidDropDestination, moveFile, moveFolder, addToast]);

  // Desktop Tauri external OS drag-and-drop listener
  useEffect(() => {
    if (!isDesktopRuntime() || !rootFolder) return;
    let unlisten: (() => void) | null = null;
    let disposed = false;

    (async () => {
      try {
        const { getCurrentWebview } = await import('@tauri-apps/api/webview');
        if (disposed) return;
        unlisten = await getCurrentWebview().onDragDropEvent(async (event) => {
          const payload = event.payload;
          if (payload.type === 'over' || payload.type === 'enter') {
            const pos = payload.position;
            const el = document.elementFromPoint(pos.x, pos.y) as HTMLElement | null;
            const dropEl = el?.closest('[data-drop-folder-path]') as HTMLElement | null;
            if (dropEl) {
              setOsDropFolderPath(dropEl.getAttribute('data-drop-folder-path'));
            } else {
              setOsDropFolderPath(null);
            }
          } else if (payload.type === 'leave') {
            setOsDropFolderPath(null);
          } else if (payload.type === 'drop') {
            const pos = payload.position;
            const el = document.elementFromPoint(pos.x, pos.y) as HTMLElement | null;
            const dropEl = el?.closest('[data-drop-folder-path]') as HTMLElement | null;
            const folderPath = dropEl?.getAttribute('data-drop-folder-path') ?? '';
            setOsDropFolderPath(null);
            if (!dropEl && !treeContainerRef.current?.contains(el)) return;
            const targetFolder = resolveTargetFolder(folderPath);
            if (!targetFolder || !payload.paths?.length) return;
            try {
              const imported = await importFilesToFolder(targetFolder, {
                nativePaths: payload.paths,
              });
              if (imported.length > 0) {
                addToast(
                  `Imported ${imported.length} file${imported.length === 1 ? '' : 's'} into ${targetFolder.path || 'workspace'}`,
                  { type: 'success' },
                );
              }
            } catch (err: any) {
              addToast(err?.message || 'Failed to import dropped files.', { type: 'error' });
            }
          }
        });
      } catch {
        // Ignore in non-Tauri browser or test environments
      }
    })();

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [rootFolder, resolveTargetFolder, importFilesToFolder, addToast]);

  // Sidebar right-border resize drag
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!isResizingRef.current) return;
      setLeftSidebarWidth(e.clientX);
    };
    const onUp = () => {
      isResizingRef.current = false;
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [setLeftSidebarWidth]);

  // Build visible flat list for keyboard navigation
  const visibleNodes = useMemo(() => {
    if (!rootFolder) return [];
    const normalizedFilter = filterQuery.trim().toLowerCase();
    const items: Array<{ path: string; kind: 'file' | 'folder'; node: WorkspaceFile | WorkspaceFolder }> = [];

    const walk = (folder: WorkspaceFolder) => {
      const sorted = sortChildren(folder.children, sortMode).filter((c) =>
        folderMatchesFilter(c, normalizedFilter),
      );
      for (const child of sorted) {
        const isDir = 'children' in child;
        items.push({ path: child.path, kind: isDir ? 'folder' : 'file', node: child });
        if (isDir && (normalizedFilter || expandedFolders.includes(child.path))) {
          walk(child as WorkspaceFolder);
        }
      }
    };
    walk(rootFolder);
    return items;
  }, [rootFolder, expandedFolders, filterQuery, sortMode]);

  const handleTreeKeyDown = async (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (inlineEdit) return;
    if ((e.target as HTMLElement)?.tagName === 'INPUT') return;

    const currentIdx = visibleNodes.findIndex((n) => n.path === selectedNodePath);
    const currentItem = currentIdx >= 0 ? visibleNodes[currentIdx] : null;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const next = visibleNodes[Math.min(visibleNodes.length - 1, currentIdx + 1)];
      if (next) setSelectedNodePath(next.path);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prev = visibleNodes[Math.max(0, currentIdx <= 0 ? 0 : currentIdx - 1)];
      if (prev) setSelectedNodePath(prev.path);
    } else if (e.key === 'ArrowRight' && currentItem?.kind === 'folder') {
      e.preventDefault();
      setFolderExpanded(currentItem.path, true);
    } else if (e.key === 'ArrowLeft' && currentItem) {
      e.preventDefault();
      if (currentItem.kind === 'folder' && expandedFolders.includes(currentItem.path)) {
        setFolderExpanded(currentItem.path, false);
      } else {
        const parentRel = getParentPath(currentItem.path);
        setSelectedNodePath(parentRel);
      }
    } else if (e.key === 'Enter' && currentItem) {
      e.preventDefault();
      if (currentItem.kind === 'folder') {
        toggleFolderExpanded(currentItem.path);
      } else {
        const file = currentItem.node as WorkspaceFile;
        if (!formatRegistry.getAdapterForExtension(file.name)) {
          addToast(`Unsupported file format: ${file.name}`, { type: 'warning' });
        } else {
          void openTab(file);
        }
      }
    } else if (e.key === 'F2' && currentItem) {
      e.preventDefault();
      startInlineRename(currentItem.node, currentItem.kind);
    } else if (e.key === 'Delete' && currentItem) {
      e.preventDefault();
      requestMoveToTrash(currentItem.node, currentItem.kind);
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'x' && currentItem) {
      e.preventDefault();
      setClipboard('cut', [{ path: currentItem.path, name: currentItem.node.name, kind: currentItem.kind }]);
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && currentItem) {
      e.preventDefault();
      setClipboard('copy', [{ path: currentItem.path, name: currentItem.node.name, kind: currentItem.kind }]);
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
      e.preventDefault();
      const dest = resolveTargetFolder();
      if (dest) {
        try {
          const pasted = await pasteFromClipboard(dest);
          if (pasted.length > 0) {
            addToast(`Pasted ${pasted.length} item${pasted.length === 1 ? '' : 's'}`, { type: 'success' });
          }
        } catch (err: any) {
          addToast(err?.message || 'Paste failed.', { type: 'error' });
        }
      }
    }
  };

  const handleBrowserOsDrop = async (e: React.DragEvent, destFolderPath: string) => {
    if (!e.dataTransfer?.files || e.dataTransfer.files.length === 0) return;
    e.preventDefault();
    e.stopPropagation();
    setOsDropFolderPath(null);
    const targetFolder = resolveTargetFolder(destFolderPath);
    if (!targetFolder) return;
    try {
      const imported = await importFilesToFolder(targetFolder, {
        files: Array.from(e.dataTransfer.files),
      });
      if (imported.length > 0) {
        addToast(
          `Imported ${imported.length} file${imported.length === 1 ? '' : 's'} into ${targetFolder.path || 'workspace'}`,
          { type: 'success' },
        );
      }
    } catch (err: any) {
      addToast(err?.message || 'Failed to import dropped files.', { type: 'error' });
    }
  };

  const sidebarStyle: React.CSSProperties | undefined =
    isLeftSidebarOpen && leftSidebarWidth !== 240
      ? { width: `${leftSidebarWidth}px` }
      : undefined;

  const sidebarContainerClass = `bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-primary)] h-full flex flex-col relative shrink-0 overflow-hidden transition-[width,opacity] duration-150 ease-in-out ${
    isLeftSidebarOpen
      ? 'w-60 border-r opacity-100'
      : 'w-0 border-r-0 opacity-0 pointer-events-none'
  }`;

  if (!rootFolder) {
    return (
      <aside
        data-testid="left-sidebar"
        aria-hidden={!isLeftSidebarOpen}
        style={sidebarStyle}
        className={sidebarContainerClass}
      >
        <div className="w-full h-full flex flex-col p-4 items-center justify-center text-center">
          <FolderOpen size={48} className="text-[var(--text-muted)] mb-4" />
          <p className="text-[var(--text-secondary)] mb-4 text-sm">No workspace opened.</p>
          <button
            onClick={openWorkspace}
            disabled={loading}
            className="px-4 py-2 bg-[var(--accent-primary)] text-white rounded text-sm hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            {loading ? 'Opening...' : 'Open Folder'}
          </button>
          {error && <p className="text-[var(--status-error)] text-xs mt-4">{error}</p>}
          {rootHandle && error?.includes('Permission') && (
            <button
              onClick={requestPermission}
              className="px-4 py-2 mt-2 bg-[var(--status-warning)] text-white rounded-md text-sm hover:opacity-90 cursor-pointer"
            >
              Grant Permission
            </button>
          )}
        </div>
      </aside>
    );
  }

  const handleContextMenu = (
    e: React.MouseEvent,
    type: 'file' | 'folder' | 'workspace',
    target: any,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    if (type !== 'workspace' && target?.path !== undefined) {
      setSelectedNodePath(target.path);
    }
    setContextMenu({
      type,
      target,
      x: e.clientX,
      y: e.clientY,
    });
  };

  const contextMenuPinned =
    contextMenu?.type === 'file'
      ? useContextStore.getState().isAttached(contextMenu.target.path)
      : false;

  const targetFolderForHeader = resolveTargetFolder();

  return (
    <aside
      data-testid="left-sidebar"
      aria-hidden={!isLeftSidebarOpen}
      style={sidebarStyle}
      className={sidebarContainerClass}
    >
      <div className="w-full h-full flex flex-col relative min-w-0">
        {/* Explorer Header */}
        <div className="px-2 py-1.5 border-b border-[var(--border-subtle)] flex justify-between items-center bg-[var(--bg-surface)] shrink-0 gap-1">
          <h2
            className="font-semibold text-[var(--text-secondary)] text-[11px] uppercase tracking-wider truncate flex-1 cursor-pointer"
            title={`${rootFolder.name}${selectedNodePath ? ` — Selected: ${selectedNodePath}` : ''}`}
            onClick={() => setSelectedNodePath('')}
          >
            {rootFolder.name}
          </h2>
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={() => startInlineCreate('newFile', targetFolderForHeader)}
              className="p-1 text-[var(--text-muted)] hover:text-[var(--accent-primary)] rounded hover:bg-[var(--accent-subtle)] cursor-pointer"
              title="New File"
              aria-label="New File"
            >
              <FilePlus size={14} />
            </button>
            <button
              type="button"
              onClick={() => startInlineCreate('newFolder', targetFolderForHeader)}
              className="p-1 text-[var(--text-muted)] hover:text-[var(--accent-primary)] rounded hover:bg-[var(--accent-subtle)] cursor-pointer"
              title="New Folder"
              aria-label="New Folder"
            >
              <FolderPlus size={14} />
            </button>
            <button
              type="button"
              onClick={async () => {
                const dest = targetFolderForHeader ?? rootFolder;
                try {
                  const imported = await importFilesToFolder(dest);
                  if (imported.length > 0) {
                    addToast(
                      `Imported ${imported.length} file${imported.length === 1 ? '' : 's'}`,
                      { type: 'success' },
                    );
                  }
                } catch (err: any) {
                  addToast(err?.message || 'Import failed.', { type: 'error' });
                }
              }}
              className="p-1 text-[var(--text-muted)] hover:text-[var(--accent-primary)] rounded hover:bg-[var(--accent-subtle)] cursor-pointer"
              title="Import Files"
              aria-label="Import Files"
            >
              <Upload size={13} />
            </button>
            <button
              type="button"
              onClick={() => setShowFilterBar((prev) => !prev)}
              className={`p-1 rounded cursor-pointer ${
                showFilterBar || filterQuery
                  ? 'text-[var(--accent-primary)] bg-[var(--accent-subtle)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--accent-primary)] hover:bg-[var(--accent-subtle)]'
              }`}
              title="Filter & Sort Explorer"
              aria-label="Filter and sort explorer"
            >
              <ListFilter size={13} />
            </button>
            <button
              type="button"
              onClick={collapseAllFolders}
              className="p-1 text-[var(--text-muted)] hover:text-[var(--accent-primary)] rounded hover:bg-[var(--accent-subtle)] cursor-pointer"
              title="Collapse All Folders"
              aria-label="Collapse All Folders"
            >
              <ChevronsDownUp size={13} />
            </button>
            <button
              type="button"
              onClick={refreshWorkspace}
              className="p-1 text-[var(--text-muted)] hover:text-[var(--accent-primary)] rounded hover:bg-[var(--accent-subtle)] cursor-pointer"
              title="Refresh"
              aria-label="Refresh"
            >
              <RefreshCw size={13} />
            </button>
          </div>
        </div>

        {/* Segmented Switcher: Files | Outline | Search */}
        <div className="px-2 py-1.5 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50 shrink-0">
          <div className="grid grid-cols-3 gap-1 p-0.5 rounded-md bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[11px]">
            <button
              type="button"
              data-testid="sidebar-tab-files"
              onClick={() => setSidebarTab('files')}
              className={`py-1 rounded text-center font-medium transition-colors cursor-pointer ${
                sidebarTab === 'files'
                  ? 'bg-[var(--bg-surface)] text-[var(--accent-primary)] shadow-2xs font-semibold'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Files
            </button>
            <button
              type="button"
              data-testid="sidebar-tab-outline"
              onClick={() => setSidebarTab('outline')}
              className={`py-1 rounded text-center font-medium transition-colors cursor-pointer ${
                sidebarTab === 'outline'
                  ? 'bg-[var(--bg-surface)] text-[var(--accent-primary)] shadow-2xs font-semibold'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Outline
            </button>
            <button
              type="button"
              data-testid="sidebar-tab-search"
              onClick={() => setSidebarTab('search')}
              className={`py-1 rounded text-center font-medium transition-colors cursor-pointer ${
                sidebarTab === 'search'
                  ? 'bg-[var(--bg-surface)] text-[var(--accent-primary)] shadow-2xs font-semibold'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Search
            </button>
          </div>
        </div>

        {/* Optional Quick Filter + Sort Bar */}
        {sidebarTab === 'files' && showFilterBar && (
          <div className="px-2 py-1.5 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]/40 flex items-center gap-1.5 shrink-0">
            <div className="flex-1 flex items-center gap-1 bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded px-1.5 py-0.5">
              <input
                type="text"
                data-testid="sidebar-filter-input"
                value={filterQuery}
                onChange={(e) => setFilterQuery(e.target.value)}
                placeholder="Filter files..."
                className="w-full min-w-0 bg-transparent text-[11px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
              />
              {filterQuery && (
                <button
                  type="button"
                  onClick={() => setFilterQuery('')}
                  className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  aria-label="Clear filter"
                >
                  <X size={11} />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() =>
                setSortMode((prev) =>
                  prev === 'nameAsc' ? 'nameDesc' : prev === 'nameDesc' ? 'type' : 'nameAsc',
                )
              }
              title={`Sort: ${sortMode === 'nameAsc' ? 'A–Z' : sortMode === 'nameDesc' ? 'Z–A' : 'Type'}`}
              className="flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[10px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
            >
              <ArrowUpDown size={10} />
              <span>{sortMode === 'nameAsc' ? 'A-Z' : sortMode === 'nameDesc' ? 'Z-A' : 'Type'}</span>
            </button>
          </div>
        )}

        {/* Active Sidebar Panel */}
        {sidebarTab === 'outline' ? (
          <DocumentOutlinePanel />
        ) : sidebarTab === 'search' ? (
          <WorkspaceSearchPanel />
        ) : (
          <div
            ref={treeContainerRef}
            tabIndex={0}
            data-testid="sidebar-file-tree"
            data-drop-folder-path=""
            onKeyDown={handleTreeKeyDown}
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setSelectedNodePath('');
              }
            }}
            onContextMenu={(e) => {
              if (e.target === e.currentTarget) {
                handleContextMenu(e, 'workspace', rootFolder);
              }
            }}
            onDragOver={(e) => {
              if (e.dataTransfer?.types?.includes('Files')) {
                e.preventDefault();
                setOsDropFolderPath('');
              }
            }}
            onDragLeave={() => setOsDropFolderPath(null)}
            onDrop={(e) => void handleBrowserOsDrop(e, '')}
            className={`flex-1 overflow-y-auto p-1.5 outline-none transition-colors ${
              dropTargetFolderPath === '' || osDropFolderPath === ''
                ? 'ring-1 ring-inset ring-[var(--accent-primary)]/60 bg-[var(--accent-subtle)]/20'
                : ''
            }`}
          >
            <FolderNode
              folder={rootFolder}
              isRoot={true}
              expandedFolders={expandedFolders}
              selectedNodePath={selectedNodePath}
              filterQuery={filterQuery.trim().toLowerCase()}
              sortMode={sortMode}
              inlineEdit={inlineEdit}
              dropTargetFolderPath={dropTargetFolderPath ?? osDropFolderPath}
              onSelectNode={setSelectedNodePath}
              onToggleFolder={toggleFolderExpanded}
              onContextMenu={handleContextMenu}
              onTogglePin={handleTogglePin}
              onInlineCommit={handleInlineCommit}
              onInlineCancel={() => setInlineEdit(null)}
              onStartPendingDrag={(drag) => {
                pendingDragRef.current = drag;
              }}
              onBrowserOsDrop={handleBrowserOsDrop}
              onOsDragOverFolder={(folderPath) => setOsDropFolderPath(folderPath)}
            />
          </div>
        )}

        {/* Context Menu */}
        {contextMenu && (
          <SidebarContextMenu
            menu={contextMenu}
            isPinned={contextMenuPinned}
            hasClipboardItems={Boolean(clipboardMode && clipboardItems.length > 0)}
            onClose={() => setContextMenu(null)}
            onOpenFile={(file) => {
              if (!formatRegistry.getAdapterForExtension(file.name)) {
                addToast(`Unsupported file format: ${file.name}`, { type: 'warning' });
                return;
              }
              void openTab(file);
            }}
            onTogglePin={(file) => void handleTogglePin(file)}
            onNewFile={(folder) => startInlineCreate('newFile', folder)}
            onNewFolder={(folder) => startInlineCreate('newFolder', folder)}
            onImportFiles={(folder) => {
              void importFilesToFolder(folder)
                .then((imported) => {
                  if (imported.length > 0) {
                    addToast(
                      `Imported ${imported.length} file${imported.length === 1 ? '' : 's'}`,
                      { type: 'success' },
                    );
                  }
                })
                .catch((err: any) =>
                  addToast(err?.message || 'Import failed.', { type: 'error' }),
                );
            }}
            onCut={(node, kind) => {
              setClipboard('cut', [{ path: node.path, name: node.name, kind }]);
              addToast(`Cut "${node.name}"`, { type: 'info' });
            }}
            onCopy={(node, kind) => {
              setClipboard('copy', [{ path: node.path, name: node.name, kind }]);
              addToast(`Copied "${node.name}"`, { type: 'info' });
            }}
            onPaste={(folder) => {
              void pasteFromClipboard(folder)
                .then((pasted) => {
                  if (pasted.length > 0) {
                    addToast(`Pasted ${pasted.length} item${pasted.length === 1 ? '' : 's'}`, {
                      type: 'success',
                    });
                  }
                })
                .catch((err: any) =>
                  addToast(err?.message || 'Paste failed.', { type: 'error' }),
                );
            }}
            onDuplicate={(node, kind) => {
              const p =
                kind === 'file'
                  ? duplicateFile(node as WorkspaceFile)
                  : duplicateFolder(node as WorkspaceFolder);
              void p
                .then((newPath) => addToast(`Duplicated to "${newPath}"`, { type: 'success' }))
                .catch((err: any) =>
                  addToast(err?.message || 'Duplicate failed.', { type: 'error' }),
                );
            }}
            onRename={(node, kind) => startInlineRename(node, kind)}
            onMoveTo={(node, kind) =>
              setMoveTargetNode({ kind, path: node.path, name: node.name })
            }
            onConvertFormat={(file, fmt) => {
              void convertFileFormat(file, fmt, { openTab: true })
                .then((outPath) => addToast(`Converted to "${outPath}"`, { type: 'success' }))
                .catch((err: any) =>
                  addToast(err?.message || 'Conversion failed.', { type: 'error' }),
                );
            }}
            onDownload={(file) => {
              void downloadFile(file).catch((err: any) =>
                addToast(err?.message || 'Download failed.', { type: 'error' }),
              );
            }}
            onExportAs={(file) => openExportModalForFile(file)}
            onCopyPath={(relPath) => {
              if (navigator?.clipboard?.writeText) {
                void navigator.clipboard.writeText(relPath);
                addToast(`Copied path: ${relPath}`, { type: 'info' });
              }
            }}
            onRevealInExplorer={(node) => {
              const abs = node.absolutePath;
              if (abs) {
                void revealInOSExplorer(abs).catch((err: any) =>
                  addToast(err?.message || 'Could not reveal in File Explorer.', {
                    type: 'error',
                  }),
                );
              }
            }}
            onCollapseChildren={(folder) => {
              const prefix = folder.path + '/';
              setFolderExpanded(folder.path, false);
              for (const exp of expandedFolders) {
                if (exp.startsWith(prefix)) setFolderExpanded(exp, false);
              }
            }}
            onCollapseAll={collapseAllFolders}
            onRefresh={refreshWorkspace}
            onDelete={(node, kind) => requestMoveToTrash(node, kind)}
          />
        )}

        {/* Destructive Folder / Unsaved File Trash Confirmation Dialog */}
        {trashConfirm && (
          <div
            className="fixed inset-0 bg-[var(--bg-overlay)] backdrop-blur-xs z-50 flex items-center justify-center p-4"
            onClick={() => !isDeleting && setTrashConfirm(null)}
          >
            <div
              role="dialog"
              aria-modal="true"
              className="bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-subtle)] rounded-xl shadow-2xl w-full max-w-sm p-5"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center gap-2 mb-3">
                <Trash2 size={18} className="text-[var(--status-error)]" />
                <h3 className="font-semibold text-base">
                  Move {trashConfirm.kind === 'folder' ? 'Folder' : 'File'} to Trash?
                </h3>
              </div>
              <form onSubmit={confirmTrashSubmit}>
                <p className="text-[var(--text-secondary)] text-sm mb-4">
                  <span className="font-semibold text-[var(--text-primary)]">
                    "{trashConfirm.node.name}"
                  </span>{' '}
                  {trashConfirm.kind === 'folder' && 'and all of its contents '}
                  will be moved to Trash and kept for 30 days before permanent deletion.
                  {trashConfirm.hasDirtyTabs && (
                    <span className="block mt-2 text-xs text-[var(--status-warning)] font-medium">
                      Warning: This item has unsaved changes in an open editor tab.
                    </span>
                  )}
                </p>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setTrashConfirm(null)}
                    disabled={isDeleting}
                    className="cursor-pointer px-4 py-2 text-[var(--text-secondary)] hover:bg-[var(--accent-subtle)] border border-[var(--border-subtle)] rounded-lg text-xs font-medium"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isDeleting}
                    className="cursor-pointer px-4 py-2 bg-[var(--status-error)] text-white rounded-lg text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                  >
                    {isDeleting ? 'Moving...' : 'Move to Trash'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Drag Ghost Pill */}
        {activeDrag && (
          <div
            data-testid="sidebar-drag-ghost"
            style={{ top: activeDrag.y + 12, left: activeDrag.x + 12 }}
            className="fixed z-[90] pointer-events-none flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[var(--bg-surface)] border border-[var(--accent-primary)] shadow-lg text-xs font-medium text-[var(--text-primary)]"
          >
            {activeDrag.kind === 'folder' ? (
              <Folder size={13} className="text-[var(--accent-primary)]" />
            ) : (
              <FileText size={13} className="text-[var(--text-muted)]" />
            )}
            <span>{activeDrag.name}</span>
          </div>
        )}
      </div>

      {/* Resizable Right Edge Handle */}
      {isLeftSidebarOpen && (
        <div
          data-testid="sidebar-resize-handle"
          onMouseDown={(e) => {
            e.preventDefault();
            isResizingRef.current = true;
          }}
          className="absolute top-0 right-0 w-1 h-full cursor-col-resize hover:bg-[var(--accent-primary)]/40 transition-colors z-20"
          title="Drag to resize sidebar"
        />
      )}
    </aside>
  );
};

interface FolderNodeProps {
  folder: WorkspaceFolder;
  isRoot?: boolean;
  expandedFolders: string[];
  selectedNodePath: string;
  filterQuery: string;
  sortMode: SortMode;
  inlineEdit: InlineEditState | null;
  dropTargetFolderPath: string | null;
  onSelectNode: (path: string) => void;
  onToggleFolder: (path: string) => void;
  onContextMenu: (e: React.MouseEvent, type: 'file' | 'folder' | 'workspace', target: any) => void;
  onTogglePin: (file: WorkspaceFile) => void;
  onInlineCommit: (finalName: string) => Promise<void>;
  onInlineCancel: () => void;
  onStartPendingDrag: (drag: {
    kind: 'file' | 'folder';
    path: string;
    name: string;
    startX: number;
    startY: number;
  }) => void;
  onBrowserOsDrop: (e: React.DragEvent, destFolderPath: string) => void;
  onOsDragOverFolder: (folderPath: string | null) => void;
}

const FolderNode: React.FC<FolderNodeProps> = ({
  folder,
  isRoot = false,
  expandedFolders,
  selectedNodePath,
  filterQuery,
  sortMode,
  inlineEdit,
  dropTargetFolderPath,
  onSelectNode,
  onToggleFolder,
  onContextMenu,
  onTogglePin,
  onInlineCommit,
  onInlineCancel,
  onStartPendingDrag,
  onBrowserOsDrop,
  onOsDragOverFolder,
}) => {
  const isCut = useFileClipboardStore((s) => s.isCutPath(folder.path));
  const isExpanded = isRoot || Boolean(filterQuery) || expandedFolders.includes(folder.path);
  const isSelected = !isRoot && selectedNodePath === folder.path;
  const isRenamingThis =
    !isRoot &&
    inlineEdit?.mode === 'renameFolder' &&
    inlineEdit.targetPath === folder.path;
  const isCreatingInsideThis =
    (inlineEdit?.mode === 'newFile' || inlineEdit?.mode === 'newFolder') &&
    inlineEdit.parentFolderPath === folder.path;
  const isDropTarget = !isRoot && dropTargetFolderPath === folder.path;

  const siblingNames = useMemo(() => {
    return folder.children.map((c) => c.name);
  }, [folder.children]);

  const visibleChildren = useMemo(() => {
    const filtered = filterQuery
      ? folder.children.filter((c) => folderMatchesFilter(c, filterQuery))
      : folder.children;
    return sortChildren(filtered, sortMode);
  }, [folder.children, filterQuery, sortMode]);

  return (
    <div className="mb-0.5">
      {!isRoot && (
        isRenamingThis ? (
          <InlineTreeInput
            mode="renameFolder"
            initialValue={inlineEdit.initialValue}
            siblingNames={siblingNames}
            onCommit={onInlineCommit}
            onCancel={onInlineCancel}
          />
        ) : (
          <div
            data-testid={`folder-row-${folder.path}`}
            data-drop-folder-path={folder.path}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              onStartPendingDrag({
                kind: 'folder',
                path: folder.path,
                name: folder.name,
                startX: e.clientX,
                startY: e.clientY,
              });
            }}
            onClick={(e) => {
              e.stopPropagation();
              onSelectNode(folder.path);
              onToggleFolder(folder.path);
            }}
            onContextMenu={(e) => onContextMenu(e, 'folder', folder)}
            onDragOver={(e) => {
              if (e.dataTransfer?.types?.includes('Files')) {
                e.preventDefault();
                e.stopPropagation();
                onOsDragOverFolder(folder.path);
              }
            }}
            onDrop={(e) => onBrowserOsDrop(e, folder.path)}
            className={`flex items-center gap-1.5 px-1.5 py-1 rounded cursor-pointer transition-colors select-none ${
              isDropTarget
                ? 'ring-1 ring-[var(--accent-primary)] bg-[var(--accent-subtle)] text-[var(--accent-text)]'
                : isSelected
                  ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)] font-medium'
                  : 'hover:bg-[var(--accent-subtle)]/60 text-[var(--text-primary)]'
            } ${isCut ? 'opacity-50' : ''}`}
          >
            {isExpanded ? (
              <ChevronDown size={13} className="text-[var(--text-muted)] shrink-0" />
            ) : (
              <ChevronRight size={13} className="text-[var(--text-muted)] shrink-0" />
            )}
            <Folder size={14} className="text-[var(--accent-primary)] shrink-0" />
            <span className="text-xs truncate">{folder.name}</span>
          </div>
        )
      )}

      {isExpanded && (
        <div
          className={
            isRoot
              ? ''
              : 'ml-3.5 border-l border-[var(--border-subtle)] pl-1.5 mt-0.5'
          }
        >
          {isCreatingInsideThis && inlineEdit && (
            <InlineTreeInput
              mode={inlineEdit.mode}
              initialValue={inlineEdit.initialValue}
              siblingNames={siblingNames}
              onCommit={onInlineCommit}
              onCancel={onInlineCancel}
            />
          )}

          {visibleChildren.map((child) =>
            'children' in child ? (
              <FolderNode
                key={child.path}
                folder={child as WorkspaceFolder}
                expandedFolders={expandedFolders}
                selectedNodePath={selectedNodePath}
                filterQuery={filterQuery}
                sortMode={sortMode}
                inlineEdit={inlineEdit}
                dropTargetFolderPath={dropTargetFolderPath}
                onSelectNode={onSelectNode}
                onToggleFolder={onToggleFolder}
                onContextMenu={onContextMenu}
                onTogglePin={onTogglePin}
                onInlineCommit={onInlineCommit}
                onInlineCancel={onInlineCancel}
                onStartPendingDrag={onStartPendingDrag}
                onBrowserOsDrop={onBrowserOsDrop}
                onOsDragOverFolder={onOsDragOverFolder}
              />
            ) : (
              <FileNode
                key={child.path}
                file={child as WorkspaceFile}
                siblingNames={siblingNames}
                isSelected={selectedNodePath === child.path}
                inlineEdit={inlineEdit}
                onSelect={() => onSelectNode(child.path)}
                onContextMenu={onContextMenu}
                onTogglePin={onTogglePin}
                onInlineCommit={onInlineCommit}
                onInlineCancel={onInlineCancel}
                onStartPendingDrag={onStartPendingDrag}
              />
            ),
          )}
        </div>
      )}
    </div>
  );
};

interface FileNodeProps {
  file: WorkspaceFile;
  siblingNames: string[];
  isSelected: boolean;
  inlineEdit: InlineEditState | null;
  onSelect: () => void;
  onContextMenu: (e: React.MouseEvent, type: 'file' | 'folder' | 'workspace', target: any) => void;
  onTogglePin: (file: WorkspaceFile) => void;
  onInlineCommit: (finalName: string) => Promise<void>;
  onInlineCancel: () => void;
  onStartPendingDrag: (drag: {
    kind: 'file' | 'folder';
    path: string;
    name: string;
    startX: number;
    startY: number;
  }) => void;
}

const FileNode: React.FC<FileNodeProps> = ({
  file,
  siblingNames,
  isSelected,
  inlineEdit,
  onSelect,
  onContextMenu,
  onTogglePin,
  onInlineCommit,
  onInlineCancel,
  onStartPendingDrag,
}) => {
  const { openTab, activeTabPath, openTabs } = useWorkspaceStore();
  const isPinned = useContextStore((s) => s.isAttached(file.path));
  const isCut = useFileClipboardStore((s) => s.isCutPath(file.path));
  const isActive = activeTabPath === file.path;
  const openTabEntry = openTabs.find((t) => t.path === file.path);
  const isDirty = Boolean(openTabEntry?.isDirty);
  const adapter = formatRegistry.getAdapterForExtension(file.name);
  const isSupported = isContextSupportedFile(file.name);
  const addToast = useToastStore((s) => s.addToast);

  const isRenamingThis =
    inlineEdit?.mode === 'renameFile' && inlineEdit.targetPath === file.path;

  if (isRenamingThis && inlineEdit) {
    return (
      <InlineTreeInput
        mode="renameFile"
        initialValue={inlineEdit.initialValue}
        siblingNames={siblingNames}
        onCommit={onInlineCommit}
        onCancel={onInlineCancel}
      />
    );
  }

  const handleOpen = (e: React.MouseEvent) => {
    e.stopPropagation();
    onSelect();
    if (!adapter) {
      addToast(`Unsupported file format: ${file.name}`, { type: 'warning' });
      return;
    }
    void openTab(file);
  };

  return (
    <div
      data-testid={`file-row-${file.path}`}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        if ((e.target as HTMLElement)?.closest('button')) return;
        onStartPendingDrag({
          kind: 'file',
          path: file.path,
          name: file.name,
          startX: e.clientX,
          startY: e.clientY,
        });
      }}
      className={`group flex items-center justify-between px-1.5 py-1 rounded cursor-pointer transition-colors select-none ${
        isActive
          ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)] font-semibold'
          : isSelected
            ? 'bg-[var(--accent-subtle)]/70 text-[var(--text-primary)]'
            : 'hover:bg-[var(--accent-subtle)]/50 text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
      } ${isCut ? 'opacity-50' : ''}`}
      onClick={handleOpen}
      onContextMenu={(e) => onContextMenu(e, 'file', file)}
      title={file.path}
    >
      <div className="flex items-center gap-1.5 overflow-hidden flex-1 min-w-0">
        <FileText size={13} className={`${getFileIconColor(file.name)} shrink-0`} />
        <span className={`text-xs truncate ${adapter ? '' : 'italic opacity-70'}`}>
          {file.name}
        </span>
      </div>

      <div className="flex items-center gap-1 shrink-0">
        {isDirty && (
          <span
            className="w-1.5 h-1.5 rounded-full bg-[var(--status-warning)]"
            title="Unsaved changes"
          />
        )}
        {isSupported && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onTogglePin(file);
            }}
            className={`p-0.5 rounded transition-colors shrink-0 cursor-pointer ${
              isPinned
                ? 'text-[var(--accent-primary)] hover:opacity-80 bg-[var(--accent-subtle)] opacity-100'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] opacity-0 group-hover:opacity-100'
            }`}
            title={isPinned ? 'Pinned to AI context (Click to unpin)' : 'Pin to AI context'}
            aria-label={
              isPinned
                ? `Unpin ${file.name} from AI context`
                : `Pin ${file.name} to AI context`
            }
          >
            <Pin size={11} className={isPinned ? 'fill-[var(--accent-primary)]' : ''} />
          </button>
        )}
      </div>
    </div>
  );
};
