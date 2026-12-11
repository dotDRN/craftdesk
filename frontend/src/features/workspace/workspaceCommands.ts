import { useWorkspaceStore, type WorkspaceFile, type WorkspaceFolder } from '../../stores/useWorkspaceStore';
import { useUIStore } from '../../stores/useUIStore';
import { useThemeStore, THEMES, type ThemeMode } from '../../stores/useThemeStore';
import { useContextStore, isContextSupportedFile } from '../../stores/useContextStore';
import { useToastStore } from '../../stores/useToastStore';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { extractTextFromWorkspaceFile } from '../formats/extractContextFileText';
import { formatRegistry } from '../formats/FormatRegistry';
import { createEmptyDocument } from '../formats/CanonicalDocument';
import { getParentPath, isDesktopRuntime } from '../../core/filesystem/IFileSystemAdapter';
import { revealInOSExplorer } from '../../core/filesystem/NativeFileSystemAdapter';
import {
  runEditorAlignment,
  runEditorBlockStyle,
  runEditorClearFormatting,
  runEditorCopy,
  runEditorIndent,
  runEditorInlineFormat,
  runEditorInsertBookmark,
  runEditorInsertCallout,
  runEditorInsertFootnote,
  runEditorInsertHorizontalRule,
  runEditorInsertPageBreak,
  runEditorInsertTable,
  runEditorInsertToc,
  runEditorLineSpacing,
  runEditorList,
  runEditorPaste,
  runEditorRedo,
  runEditorSelectAll,
  runEditorUndo,
  triggerFindDialog,
} from '../../core/editor/editorMenuActions';
import type { PaletteCommand } from '../../components/dialogs/CommandPaletteModal';

export async function exportWorkspaceFileAsFormat(
  file: WorkspaceFile,
  formatId: 'md' | 'docx' | 'rtf' | 'html' | 'txt',
): Promise<void> {
  const adapter = formatRegistry.getAdapter(formatId);
  if (!adapter) {
    throw new Error(`Unsupported format "${formatId}".`);
  }
  let canonical = file.canonicalContent;
  if (!canonical) {
    const srcAdapter = formatRegistry.getAdapterForExtension(file.name);
    if (srcAdapter) {
      const { getFileSystemAdapter, resolveFileTarget } = await import(
        '../../core/filesystem/fileSystemProvider'
      );
      const fsAdapter = getFileSystemAdapter(file);
      const res = await fsAdapter.readFile(resolveFileTarget(file), {
        binary: Boolean(srcAdapter.isBinary),
      });
      canonical = srcAdapter.isBinary
        ? (res.binaryContent && res.binaryContent.byteLength > 0
            ? await srcAdapter.import(res.binaryContent)
            : createEmptyDocument())
        : await srcAdapter.import(res.content.replace(/\r\n/g, '\n'));
    } else {
      canonical = createEmptyDocument();
    }
  }

  const ext = adapter.extensions[0] || `.${formatId}`;
  const dotIdx = file.name.lastIndexOf('.');
  const baseName = dotIdx > 0 ? file.name.slice(0, dotIdx) : file.name;
  const suggestedName = `${baseName}${ext.startsWith('.') ? ext : `.${ext}`}`;
  const data = await adapter.export(canonical);

  if (isDesktopRuntime()) {
    const { nativeFileSystemAdapter } = await import(
      '../../core/filesystem/NativeFileSystemAdapter'
    );
    const savePath = await nativeFileSystemAdapter.pickSaveFile(suggestedName, [
      { name: adapter.name, extensions: [ext.replace(/^\./, '')] },
    ]);
    if (!savePath) return;
    await nativeFileSystemAdapter.writeFile(savePath, data, { force: true }, suggestedName);
    return;
  }

  if (typeof window !== 'undefined' && 'showSaveFilePicker' in window) {
    try {
      // @ts-expect-error File System Access API
      const handle = await window.showSaveFilePicker({ suggestedName });
      const { browserFileSystemAdapter } = await import(
        '../../core/filesystem/BrowserFileSystemAdapter'
      );
      await browserFileSystemAdapter.writeFile(handle, data, { force: true }, suggestedName);
      return;
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
    }
  }

  const blobPart = data instanceof Uint8Array ? new Uint8Array(data) : data;
  const blob = blobPart instanceof Blob ? blobPart : new Blob([blobPart]);
  if (typeof URL.createObjectURL === 'function') {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = suggestedName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export function resolveTargetFolderForMenu(): WorkspaceFolder | null {
  const ws = useWorkspaceStore.getState();
  if (!ws.rootFolder) return null;
  if (!ws.selectedNodePath) return ws.rootFolder;
  const node = ws.findNodeByRelativePath(ws.selectedNodePath);
  if (!node) return ws.rootFolder;
  if ('children' in node) return node as WorkspaceFolder;
  const parentRel = getParentPath(node.path);
  if (!parentRel) return ws.rootFolder;
  const parent = ws.findNodeByRelativePath(parentRel);
  return parent && 'children' in parent ? (parent as WorkspaceFolder) : ws.rootFolder;
}

export async function toggleActiveFilePin(): Promise<void> {
  const ws = useWorkspaceStore.getState();
  const activeTab = ws.openTabs.find((t) => t.path === ws.activeTabPath);
  if (!activeTab) return;
  const addToast = useToastStore.getState().addToast;

  if (!isContextSupportedFile(activeTab.name)) {
    addToast(`Unsupported format for AI context: ${activeTab.name}`, { type: 'warning' });
    return;
  }
  const ctx = useContextStore.getState();
  if (ctx.isAttached(activeTab.path)) {
    ctx.detachFile(activeTab.path);
    addToast(`Unpinned "${activeTab.name}" from AI context`, { type: 'info' });
  } else {
    const text = await extractTextFromWorkspaceFile(activeTab, ws.openTabs);
    ctx.attachFile(activeTab.path, activeTab.name, text);
    addToast(`Pinned "${activeTab.name}" to AI context`, { type: 'success' });
  }
}

export async function closeTabWithSaveGuard(path: string): Promise<boolean> {
  const ws = useWorkspaceStore.getState();
  const tab = ws.openTabs.find((t) => t.path === path);
  if (!tab) return true;
  if (tab.isDirty) {
    const saved = await ws.saveTabNow(path);
    if (!saved) {
      const proceed =
        typeof window !== 'undefined' && typeof window.confirm === 'function'
          ? window.confirm(`"${tab.name}" has unsaved changes that could not be saved automatically. Close anyway?`)
          : true;
      if (!proceed) return false;
    }
  }
  ws.closeTab(path);
  return true;
}

export function buildWorkspacePaletteCommands(): PaletteCommand[] {
  const ws = useWorkspaceStore.getState();
  const ui = useUIStore.getState();
  const addToast = useToastStore.getState().addToast;
  const activeTab = ws.openTabs.find((t) => t.path === ws.activeTabPath) || null;

  const cmds: PaletteCommand[] = [
    {
      id: 'file-new-file',
      category: 'File',
      label: 'New File',
      shortcut: 'Ctrl+N',
      run: () => ui.triggerSidebarAction('newFile'),
    },
    {
      id: 'file-new-folder',
      category: 'File',
      label: 'New Folder',
      run: () => ui.triggerSidebarAction('newFolder'),
    },
    {
      id: 'file-import',
      category: 'File',
      label: 'Import Files into Workspace…',
      run: async () => {
        const folder = resolveTargetFolderForMenu();
        if (!folder) return;
        const imported = await ws.importFilesToFolder(folder);
        if (imported.length > 0) {
          addToast(`Imported ${imported.length} file${imported.length === 1 ? '' : 's'}`, {
            type: 'success',
          });
        }
      },
    },
    {
      id: 'file-open-project',
      category: 'File',
      label: 'Open Project Folder…',
      shortcut: 'Ctrl+O',
      run: () => ws.openWorkspace(),
    },
    {
      id: 'file-save',
      category: 'File',
      label: 'Save Active File',
      shortcut: 'Ctrl+S',
      run: async () => {
        if (!activeTab) return;
        const ok = await ws.saveTabNow(activeTab.path);
        addToast(ok ? `Saved "${activeTab.name}"` : `Failed to save "${activeTab.name}"`, {
          type: ok ? 'success' : 'error',
        });
      },
    },
    {
      id: 'file-save-all',
      category: 'File',
      label: 'Save All Open Files',
      shortcut: 'Ctrl+Alt+S',
      run: async () => {
        const count = await ws.saveAllTabs();
        addToast(count > 0 ? `Saved ${count} file(s)` : 'All files are already saved', {
          type: 'success',
        });
      },
    },
    {
      id: 'file-duplicate',
      category: 'File',
      label: 'Duplicate Active File',
      run: async () => {
        if (!activeTab) return;
        const newPath = await ws.duplicateFile(activeTab);
        addToast(`Duplicated to "${newPath}"`, { type: 'success' });
      },
    },
    {
      id: 'file-trash',
      category: 'File',
      label: 'Open Trash (Deleted Items)',
      run: () => ui.setTrashModalOpen(true),
    },
    {
      id: 'file-export',
      category: 'File',
      label: 'Export Document…',
      run: () => {
        if (activeTab) ui.openExportModalForFile(activeTab);
      },
    },
    {
      id: 'file-print',
      category: 'File',
      label: 'Print Document…',
      run: () => {
        if (typeof window !== 'undefined' && typeof window.print === 'function') {
          window.print();
        }
      },
    },
    {
      id: 'file-close-tab',
      category: 'File',
      label: 'Close Active Tab',
      shortcut: 'Ctrl+W',
      run: async () => {
        if (activeTab) await closeTabWithSaveGuard(activeTab.path);
      },
    },
    {
      id: 'edit-undo',
      category: 'Edit',
      label: 'Undo',
      shortcut: 'Ctrl+Z',
      run: () => {
        runEditorUndo();
      },
    },
    {
      id: 'edit-redo',
      category: 'Edit',
      label: 'Redo',
      shortcut: 'Ctrl+Y',
      run: () => {
        runEditorRedo();
      },
    },
    {
      id: 'edit-cut',
      category: 'Edit',
      label: 'Cut Selection',
      shortcut: 'Ctrl+X',
      run: () => {
        void runEditorCopy(true);
      },
    },
    {
      id: 'edit-copy',
      category: 'Edit',
      label: 'Copy Selection',
      shortcut: 'Ctrl+C',
      run: () => {
        void runEditorCopy(false);
      },
    },
    {
      id: 'edit-paste',
      category: 'Edit',
      label: 'Paste',
      shortcut: 'Ctrl+V',
      run: () => {
        void runEditorPaste(false);
      },
    },
    {
      id: 'edit-select-all',
      category: 'Edit',
      label: 'Select All',
      shortcut: 'Ctrl+A',
      run: () => {
        runEditorSelectAll();
      },
    },
    {
      id: 'edit-find',
      category: 'Edit',
      label: 'Find in Document',
      shortcut: 'Ctrl+F',
      run: () => triggerFindDialog(false),
    },
    {
      id: 'edit-replace',
      category: 'Edit',
      label: 'Find & Replace in Document',
      shortcut: 'Ctrl+H',
      run: () => triggerFindDialog(true),
    },
    {
      id: 'edit-find-workspace',
      category: 'Edit',
      label: 'Find Across Workspace',
      shortcut: 'Ctrl+Shift+F',
      run: () => {
        ui.setLeftSidebarOpen(true);
        ui.setSidebarTab('search');
      },
    },
    {
      id: 'view-toggle-sidebar',
      category: 'View',
      label: 'Toggle File Explorer Sidebar',
      shortcut: 'Ctrl+B',
      run: () => ui.toggleLeftSidebar(),
    },
    {
      id: 'view-outline',
      category: 'View',
      label: 'Show Document Outline',
      run: () => {
        ui.setLeftSidebarOpen(true);
        ui.setSidebarTab('outline');
      },
    },
    {
      id: 'view-focus-mode',
      category: 'View',
      label: 'Toggle Focus Mode',
      shortcut: 'F11',
      run: () => ui.toggleFocusMode(),
    },
    {
      id: 'view-zoom-in',
      category: 'View',
      label: 'Zoom In (Document)',
      shortcut: 'Ctrl+=',
      run: () => {
        const cfg = useSettingsStore.getState().editor;
        ui.setZoomLevel(Math.min(cfg.maxZoom, ui.zoomLevel + cfg.zoomStep));
      },
    },
    {
      id: 'view-zoom-out',
      category: 'View',
      label: 'Zoom Out (Document)',
      shortcut: 'Ctrl+-',
      run: () => {
        const cfg = useSettingsStore.getState().editor;
        ui.setZoomLevel(Math.max(cfg.minZoom, ui.zoomLevel - cfg.zoomStep));
      },
    },
    {
      id: 'view-zoom-reset',
      category: 'View',
      label: 'Reset Document Zoom',
      shortcut: 'Ctrl+0',
      run: () => {
        const cfg = useSettingsStore.getState().editor;
        ui.setZoomLevel(cfg.defaultZoom);
      },
    },
    {
      id: 'view-ui-scale-in',
      category: 'View',
      label: 'Interface Scale: Zoom UI In (+10%)',
      run: () => useSettingsStore.getState().stepUiScale(10),
    },
    {
      id: 'view-ui-scale-out',
      category: 'View',
      label: 'Interface Scale: Zoom UI Out (-10%)',
      run: () => useSettingsStore.getState().stepUiScale(-10),
    },
    {
      id: 'view-ui-scale-reset',
      category: 'View',
      label: 'Interface Scale: Reset UI Scale (100%)',
      run: () => useSettingsStore.getState().resetUiScale(),
    },
    {
      id: 'insert-table',
      category: 'Insert',
      label: 'Insert Table (3×3)',
      run: () => {
        runEditorInsertTable(3, 3);
      },
    },
    {
      id: 'insert-callout',
      category: 'Insert',
      label: 'Insert Callout Note',
      run: () => {
        runEditorInsertCallout('note');
      },
    },
    {
      id: 'insert-bookmark',
      category: 'Insert',
      label: 'Insert Bookmark',
      run: () => {
        runEditorInsertBookmark();
      },
    },
    {
      id: 'insert-footnote',
      category: 'Insert',
      label: 'Insert Footnote',
      run: () => {
        runEditorInsertFootnote();
      },
    },
    {
      id: 'insert-hr',
      category: 'Insert',
      label: 'Insert Horizontal Divider',
      run: () => {
        runEditorInsertHorizontalRule();
      },
    },
    {
      id: 'insert-page-break',
      category: 'Insert',
      label: 'Insert Page Break',
      run: () => {
        runEditorInsertPageBreak();
      },
    },
    {
      id: 'insert-toc',
      category: 'Insert',
      label: 'Insert Table of Contents',
      run: () => {
        runEditorInsertToc();
      },
    },
    {
      id: 'format-bold',
      category: 'Format',
      label: 'Toggle Bold',
      shortcut: 'Ctrl+B',
      run: () => {
        runEditorInlineFormat('bold');
      },
    },
    {
      id: 'format-italic',
      category: 'Format',
      label: 'Toggle Italic',
      shortcut: 'Ctrl+I',
      run: () => {
        runEditorInlineFormat('italic');
      },
    },
    {
      id: 'format-underline',
      category: 'Format',
      label: 'Toggle Underline',
      shortcut: 'Ctrl+U',
      run: () => {
        runEditorInlineFormat('underline');
      },
    },
    {
      id: 'format-h1',
      category: 'Format',
      label: 'Heading 1',
      run: () => {
        runEditorBlockStyle('h1');
      },
    },
    {
      id: 'format-h2',
      category: 'Format',
      label: 'Heading 2',
      run: () => {
        runEditorBlockStyle('h2');
      },
    },
    {
      id: 'format-bullet-list',
      category: 'Format',
      label: 'Bulleted List',
      run: () => {
        runEditorList('bullet');
      },
    },
    {
      id: 'format-clear',
      category: 'Format',
      label: 'Clear Formatting',
      shortcut: 'Ctrl+\\',
      run: () => {
        runEditorClearFormatting();
      },
    },
    {
      id: 'tools-word-count',
      category: 'Tools',
      label: 'Word Count & Statistics',
      shortcut: 'Ctrl+Shift+C',
      run: () => ui.setStatsModalOpen(true),
    },
    {
      id: 'tools-refresh',
      category: 'Tools',
      label: 'Refresh & Re-index Workspace',
      run: () => ws.refreshWorkspace(),
    },
    {
      id: 'tools-ai-permissions',
      category: 'Tools',
      label: 'AI Permissions & Authority Settings',
      run: () => {
        ui.setSettingsTab('permissions');
        ui.setActiveDestination('settings');
      },
    },
    {
      id: 'window-chat',
      category: 'Window',
      label: 'Switch to AI Chat',
      run: () => ui.setActiveDestination('chat'),
    },
    {
      id: 'window-settings',
      category: 'Window',
      label: 'Open Settings',
      run: () => ui.setActiveDestination('settings'),
    },
    {
      id: 'window-close-all',
      category: 'Window',
      label: 'Close All Open Tabs',
      run: () => ws.closeAllTabs(),
    },
  ];

  (Object.keys(THEMES) as ThemeMode[]).forEach((mode) => {
    cmds.push({
      id: `view-theme-${mode}`,
      category: 'View',
      label: `Theme: ${THEMES[mode].name}`,
      run: () => useThemeStore.getState().setTheme(mode),
    });
  });

  if (isDesktopRuntime() && activeTab?.absolutePath) {
    cmds.push({
      id: 'file-reveal',
      category: 'File',
      label: 'Reveal Active File in Explorer',
      run: () => revealInOSExplorer(activeTab.absolutePath!),
    });
  }

  return cmds;
}

export {
  runEditorAlignment,
  runEditorBlockStyle,
  runEditorClearFormatting,
  runEditorCopy,
  runEditorIndent,
  runEditorInlineFormat,
  runEditorInsertBookmark,
  runEditorInsertCallout,
  runEditorInsertFootnote,
  runEditorInsertHorizontalRule,
  runEditorInsertPageBreak,
  runEditorInsertTable,
  runEditorInsertToc,
  runEditorLineSpacing,
  runEditorList,
  runEditorPaste,
  runEditorRedo,
  runEditorSelectAll,
  runEditorUndo,
  triggerFindDialog,
};
