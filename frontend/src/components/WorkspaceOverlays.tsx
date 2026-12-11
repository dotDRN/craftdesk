import React, { useEffect, useMemo } from 'react';
import { useWorkspaceStore } from '../stores/useWorkspaceStore';
import { useUIStore } from '../stores/useUIStore';
import {
  buildWorkspacePaletteCommands,
  closeTabWithSaveGuard,
} from '../features/workspace/workspaceCommands';
import { TrashModal } from './dialogs/TrashModal';
import { MoveToFolderModal } from './dialogs/MoveToFolderModal';
import { CommandPaletteModal } from './dialogs/CommandPaletteModal';
import { ExportModal } from './dialogs/ExportModal';
import { DocumentStatsModal } from './dialogs/DocumentStatsModal';

export const WorkspaceOverlays: React.FC = () => {
  const {
    rootFolder,
    openTabs,
    activeTabPath,
    openWorkspace,
    setActiveTab,
    saveAllTabs,
  } = useWorkspaceStore();

  const {
    activeDestination,
    isCommandPaletteOpen,
    commandPaletteMode,
    openCommandPalette,
    closeCommandPalette,
    isTrashModalOpen,
    setTrashModalOpen,
    isStatsModalOpen,
    setStatsModalOpen,
    exportTargetFile,
    openExportModalForFile,
    moveTargetNode,
    setMoveTargetNode,
    toggleLeftSidebar,
    setLeftSidebarOpen,
    setSidebarTab,
    zoomLevel,
    setZoomLevel,
    triggerSidebarAction,
  } = useUIStore();

  const activeTab = openTabs.find((t) => t.path === activeTabPath) ?? null;

  // Global Workspace Keyboard Shortcuts
  useEffect(() => {
    if (!rootFolder) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const target = e.target as HTMLElement | null;
      const isInputFocused =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';

      // Command Palette: Ctrl+Shift+P
      if (mod && e.shiftKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        openCommandPalette('commands');
        return;
      }

      // Quick Open File: Ctrl+P
      if (mod && !e.shiftKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        openCommandPalette('files');
        return;
      }

      // Find in Workspace: Ctrl+Shift+F
      if (mod && e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setLeftSidebarOpen(true);
        setSidebarTab('search');
        return;
      }

      // Save All: Ctrl+Alt+S
      if (mod && e.altKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void saveAllTabs();
        return;
      }

      // Open Project: Ctrl+O
      if (mod && !e.shiftKey && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        void openWorkspace();
        return;
      }

      // New File: Ctrl+N
      if (mod && !e.shiftKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        if (activeDestination === 'workspace') {
          triggerSidebarAction('newFile');
        }
        return;
      }

      // Close Tab: Ctrl+W
      if (mod && !e.shiftKey && e.key.toLowerCase() === 'w') {
        if (activeTabPath && activeDestination === 'workspace') {
          e.preventDefault();
          void closeTabWithSaveGuard(activeTabPath);
        }
        return;
      }

      // Toggle File Explorer: Ctrl+B (only when NOT editing rich text in Lexical)
      if (mod && !e.shiftKey && e.key.toLowerCase() === 'b') {
        const insideLexical = Boolean(target?.closest('[data-testid="lexical-content-editable"]'));
        if (!insideLexical && !isInputFocused) {
          e.preventDefault();
          toggleLeftSidebar();
        }
        return;
      }

      // Zoom In / Out / Reset
      if (mod && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        setZoomLevel(Math.min(150, zoomLevel + 10));
        return;
      }
      if (mod && e.key === '-') {
        e.preventDefault();
        setZoomLevel(Math.max(70, zoomLevel - 10));
        return;
      }
      if (mod && e.key === '0') {
        e.preventDefault();
        setZoomLevel(100);
        return;
      }

      // Tab Cycling: Ctrl+Tab / Ctrl+Shift+Tab
      if (e.ctrlKey && e.key === 'Tab' && openTabs.length > 1) {
        e.preventDefault();
        const idx = openTabs.findIndex((t) => t.path === activeTabPath);
        const delta = e.shiftKey ? -1 : 1;
        const nextIdx = (idx + delta + openTabs.length) % openTabs.length;
        setActiveTab(openTabs[nextIdx].path);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    rootFolder,
    activeDestination,
    activeTabPath,
    openTabs,
    zoomLevel,
    openCommandPalette,
    setLeftSidebarOpen,
    setSidebarTab,
    saveAllTabs,
    openWorkspace,
    triggerSidebarAction,
    toggleLeftSidebar,
    setZoomLevel,
    setActiveTab,
  ]);

  const paletteCommands = useMemo(() => {
    if (!isCommandPaletteOpen) return [];
    return buildWorkspacePaletteCommands();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCommandPaletteOpen, activeTabPath, openTabs.length]);

  if (!rootFolder) return null;

  return (
    <>
      <TrashModal isOpen={isTrashModalOpen} onClose={() => setTrashModalOpen(false)} />

      <MoveToFolderModal
        target={moveTargetNode}
        onClose={() => setMoveTargetNode(null)}
      />

      <CommandPaletteModal
        isOpen={isCommandPaletteOpen}
        initialMode={commandPaletteMode}
        commands={paletteCommands}
        onClose={closeCommandPalette}
      />

      {exportTargetFile && (
        <ExportModal
          isOpen={true}
          fileName={exportTargetFile.name}
          canonicalContent={exportTargetFile.canonicalContent}
          targetFile={exportTargetFile}
          onClose={() => openExportModalForFile(null)}
        />
      )}

      {isStatsModalOpen && activeTab && (
        <DocumentStatsModal
          isOpen={true}
          fileName={activeTab.name}
          canonicalContent={activeTab.canonicalContent}
          onClose={() => setStatsModalOpen(false)}
        />
      )}
    </>
  );
};
