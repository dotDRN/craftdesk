import React, { useEffect, useState } from 'react';
import { Download, PanelLeft, Upload, X } from 'lucide-react';
import { useWorkspaceStore, type WorkspaceFile } from '../stores/useWorkspaceStore';
import { useUIStore } from '../stores/useUIStore';
import { useContextStore, isContextSupportedFile } from '../stores/useContextStore';
import { useToastStore } from '../stores/useToastStore';
import { extractTextFromWorkspaceFile } from '../features/formats/extractContextFileText';
import { isDesktopRuntime } from '../core/filesystem/IFileSystemAdapter';
import { revealInOSExplorer } from '../core/filesystem/NativeFileSystemAdapter';
import { closeTabWithSaveGuard, resolveTargetFolderForMenu } from '../features/workspace/workspaceCommands';
import { ExportModal } from './dialogs/ExportModal';

export const DocumentTabBar: React.FC = () => {
  const {
    rootFolder,
    openTabs,
    activeTabPath,
    setActiveTab,
    closeTab,
    closeOtherTabs,
    closeTabsToRight,
    closeSavedTabs,
    closeAllTabs,
    importFilesToFolder,
  } = useWorkspaceStore();
  const { isLeftSidebarOpen, toggleLeftSidebar } = useUIStore();
  const addToast = useToastStore((s) => s.addToast);

  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [tabContextMenu, setTabContextMenu] = useState<{
    tab: WorkspaceFile;
    x: number;
    y: number;
  } | null>(null);

  useEffect(() => {
    const closeMenu = () => setTabContextMenu(null);
    document.addEventListener('click', closeMenu);
    return () => document.removeEventListener('click', closeMenu);
  }, []);

  const activeTab = openTabs.find((t) => t.path === activeTabPath);

  const handleCloseTabClick = (tab: WorkspaceFile) => {
    if (!tab.isDirty) {
      closeTab(tab.path);
      return;
    }
    void closeTabWithSaveGuard(tab.path);
  };

  const handleExport = () => {
    if (!activeTab) return;
    setIsExportModalOpen(true);
  };

  const handleQuickImport = async () => {
    const dest = resolveTargetFolderForMenu() ?? rootFolder;
    if (!dest) return;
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
  };

  const handleTogglePinTab = async (tab: WorkspaceFile) => {
    if (!isContextSupportedFile(tab.name)) return;
    const ctx = useContextStore.getState();
    if (ctx.isAttached(tab.path)) {
      ctx.detachFile(tab.path);
      addToast(`Unpinned "${tab.name}" from AI context`, { type: 'info' });
    } else {
      try {
        const content = await extractTextFromWorkspaceFile(tab, openTabs);
        ctx.attachFile(tab.path, tab.name, content);
        addToast(`Pinned "${tab.name}" to AI context`, { type: 'success' });
      } catch (err: any) {
        addToast(err?.message || 'Failed to pin file.', { type: 'error' });
      }
    }
  };

  const isTabPinned = tabContextMenu
    ? useContextStore.getState().isAttached(tabContextMenu.tab.path)
    : false;

  return (
    <div
      data-testid="document-tab-bar"
      className="h-9 bg-[var(--bg-canvas)] border-b border-[var(--border-subtle)] flex items-center justify-between shrink-0 select-none transition-colors duration-150 relative"
    >
      {/* Left Anchor: File Explorer Toggle */}
      <div className="flex items-center h-full px-1.5 border-r border-[var(--border-subtle)] shrink-0 bg-[var(--bg-canvas)]">
        <button
          type="button"
          onClick={toggleLeftSidebar}
          data-testid="toggle-left-sidebar-btn"
          className={`p-1.5 rounded-md transition-colors cursor-pointer ${
            isLeftSidebarOpen
              ? 'text-[var(--accent-primary)] bg-[var(--accent-subtle)]'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--accent-subtle)]'
          }`}
          title={isLeftSidebarOpen ? 'Collapse file explorer' : 'Expand file explorer'}
          aria-label="Toggle File Explorer"
          aria-expanded={isLeftSidebarOpen}
        >
          <PanelLeft className="w-4 h-4" />
        </button>
      </div>

      {/* Center Region: Open Document Tabs */}
      <div
        role="tablist"
        aria-label="Open documents"
        className="flex-1 flex items-center h-full overflow-x-auto no-scrollbar min-w-0"
      >
        {openTabs.map((tab) => {
          const isActive = activeTabPath === tab.path;
          return (
            <div
              key={tab.path}
              role="tab"
              tabIndex={isActive ? 0 : -1}
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.path)}
              onAuxClick={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  handleCloseTabClick(tab);
                }
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setTabContextMenu({ tab, x: e.clientX, y: e.clientY });
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setActiveTab(tab.path);
                } else if (e.key === 'Delete') {
                  e.preventDefault();
                  handleCloseTabClick(tab);
                } else if (['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) {
                  e.preventDefault();
                  const idx = openTabs.findIndex((t) => t.path === tab.path);
                  const nextIdx =
                    e.key === 'Home'
                      ? 0
                      : e.key === 'End'
                        ? openTabs.length - 1
                        : (idx + (e.key === 'ArrowRight' ? 1 : -1) + openTabs.length) %
                          openTabs.length;
                  const target = openTabs[nextIdx];
                  setActiveTab(target.path);
                  const siblings = (e.currentTarget.parentElement?.children ?? []) as HTMLCollection;
                  (siblings[nextIdx] as HTMLElement | undefined)?.focus();
                }
              }}
              className={`group flex items-center gap-2 px-3 h-full border-r border-[var(--border-subtle)] cursor-pointer min-w-[120px] max-w-[220px] shrink-0 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--border-focus)] ${
                isActive
                  ? 'bg-[var(--bg-surface)] border-t-2 border-t-[var(--accent-primary)] text-[var(--text-primary)] font-medium'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface)]/60 border-t-2 border-t-transparent'
              }`}
            >
              <span className="text-xs truncate flex-1 select-none" title={tab.path}>
                {tab.name}
              </span>
              {tab.isDirty && (
                <div
                  data-testid="tab-dirty-indicator"
                  className="w-2 h-2 rounded-full bg-[var(--status-warning)] shrink-0"
                  title="Unsaved changes"
                />
              )}
              <button
                type="button"
                aria-label={`Close ${tab.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  handleCloseTabClick(tab);
                }}
                className={`p-0.5 rounded-sm hover:bg-[var(--accent-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-opacity ${
                  isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                }`}
              >
                <X size={13} />
              </button>
            </div>
          );
        })}
      </div>

      {/* Right Anchor: Quick Import & Export Document */}
      <div className="flex items-center gap-1 h-full px-1.5 border-l border-[var(--border-subtle)] shrink-0 bg-[var(--bg-canvas)]">
        {rootFolder && (
          <button
            type="button"
            onClick={() => void handleQuickImport()}
            data-testid="import-document-btn"
            className="flex items-center gap-1 px-2 py-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] rounded-md transition-colors cursor-pointer"
            title="Import Files into Workspace..."
            aria-label="Import Files"
          >
            <Upload className="w-3.5 h-3.5 text-[var(--text-muted)]" />
            <span className="hidden lg:inline">Import</span>
          </button>
        )}

        {activeTab && (
          <button
            type="button"
            onClick={handleExport}
            data-testid="export-document-btn"
            className="flex items-center gap-1 px-2 py-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] rounded-md transition-colors cursor-pointer"
            title="Export Document..."
            aria-label="Export Document"
          >
            <Download className="w-3.5 h-3.5 text-[var(--text-muted)]" />
            <span className="hidden md:inline">Export</span>
          </button>
        )}
      </div>

      {/* Tab Right-Click Context Menu */}
      {tabContextMenu && (
        <div
          role="menu"
          data-testid="tab-context-menu"
          style={{ top: tabContextMenu.y, left: tabContextMenu.x }}
          onClick={(e) => e.stopPropagation()}
          className="fixed bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-xl rounded-lg py-1 z-50 min-w-[190px] text-xs text-[var(--text-primary)]"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              handleCloseTabClick(tabContextMenu.tab);
              setTabContextMenu(null);
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-[var(--accent-subtle)] cursor-pointer"
          >
            Close
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              closeOtherTabs(tabContextMenu.tab.path);
              setTabContextMenu(null);
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-[var(--accent-subtle)] cursor-pointer"
          >
            Close Others
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              closeTabsToRight(tabContextMenu.tab.path);
              setTabContextMenu(null);
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-[var(--accent-subtle)] cursor-pointer"
          >
            Close to the Right
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              closeSavedTabs();
              setTabContextMenu(null);
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-[var(--accent-subtle)] cursor-pointer"
          >
            Close Saved
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              closeAllTabs();
              setTabContextMenu(null);
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-[var(--accent-subtle)] cursor-pointer"
          >
            Close All
          </button>

          <div className="h-px bg-[var(--border-subtle)] my-1" />

          {isContextSupportedFile(tabContextMenu.tab.name) && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                void handleTogglePinTab(tabContextMenu.tab);
                setTabContextMenu(null);
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-[var(--accent-subtle)] cursor-pointer"
            >
              {isTabPinned ? 'Unpin from AI Context' : 'Pin to AI Context'}
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              if (navigator?.clipboard?.writeText) {
                void navigator.clipboard.writeText(tabContextMenu.tab.path);
                addToast(`Copied path: ${tabContextMenu.tab.path}`, { type: 'info' });
              }
              setTabContextMenu(null);
            }}
            className="w-full text-left px-3 py-1.5 hover:bg-[var(--accent-subtle)] cursor-pointer"
          >
            Copy Relative Path
          </button>
          {isDesktopRuntime() && tabContextMenu.tab.absolutePath && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                if (tabContextMenu.tab.absolutePath) {
                  void revealInOSExplorer(tabContextMenu.tab.absolutePath);
                }
                setTabContextMenu(null);
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-[var(--accent-subtle)] cursor-pointer"
            >
              Reveal in File Explorer
            </button>
          )}
        </div>
      )}

      {activeTab && (
        <ExportModal
          isOpen={isExportModalOpen}
          fileName={activeTab.name}
          canonicalContent={activeTab.canonicalContent}
          onClose={() => setIsExportModalOpen(false)}
        />
      )}
    </div>
  );
};
