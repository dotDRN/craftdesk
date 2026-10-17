import React from 'react';
import { Download, PanelLeft, PanelRight, Paperclip, X } from 'lucide-react';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import { useUIStore } from '../stores/useUIStore';
import { useContextStore } from '../stores/useContextStore';
import { formatRegistry } from '../features/formats/FormatRegistry';
import { getFileSystemCapabilities } from '../features/workspace/FileSystemCapabilities';

export const DocumentTabBar: React.FC = () => {
  const { openTabs, activeTabPath, setActiveTab, closeTab } = useWorkspaceStore();
  const { isLeftSidebarOpen, isRightPanelOpen, toggleLeftSidebar, toggleRightPanel } =
    useUIStore();
  const attachedFiles = useContextStore((s) => s.attachedFiles);

  const activeTab = openTabs.find((t) => t.path === activeTabPath);

  const handleExport = async () => {
    if (!activeTab?.canonicalContent) return;
    const caps = getFileSystemCapabilities();
    if (!caps.supported) {
      alert(caps.reason);
      return;
    }
    try {
      // @ts-expect-error File System Access API
      const handle = await window.showSaveFilePicker({
        suggestedName: activeTab.name.split('.')[0],
        types: formatRegistry.getAllAdapters().map((a) => ({
          description: a.name,
          accept: { [a.mimeType || 'text/plain']: a.extensions },
        })),
      });
      const targetAdapter = formatRegistry.getAdapterForExtension(handle.name);
      if (!targetAdapter) {
        alert('Unsupported format selected.');
        return;
      }
      const exportedString = await targetAdapter.export(activeTab.canonicalContent);
      const writable = await handle.createWritable();
      await writable.write(exportedString);
      await writable.close();
      alert('Export successful!');
    } catch (e: any) {
      if (e.name === 'SecurityError' || e.name === 'NotAllowedError') {
        alert('Local file access permission was denied. Allow filesystem access and try again.');
      } else if (e.name !== 'AbortError') {
        alert('Export failed: ' + e.message);
      }
    }
  };

  return (
    <div
      data-testid="document-tab-bar"
      className="h-9 bg-[var(--bg-canvas)] border-b border-[var(--border-subtle)] flex items-center justify-between shrink-0 select-none transition-colors duration-150"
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
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setActiveTab(tab.path);
                } else if (e.key === 'Delete') {
                  e.preventDefault();
                  closeTab(tab.path);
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
                  closeTab(tab.path);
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

      {/* Right Anchor: Export Document, Context Badge & Right Panel Toggle */}
      <div className="flex items-center gap-1 h-full px-1.5 border-l border-[var(--border-subtle)] shrink-0 bg-[var(--bg-canvas)]">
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

        <button
          type="button"
          onClick={toggleRightPanel}
          data-testid="toggle-ai-context-btn"
          className={`flex items-center gap-1 px-2 py-1 text-xs rounded-md font-medium transition-colors cursor-pointer ${
            isRightPanelOpen
              ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)] border border-[var(--accent-primary)]/30'
              : 'text-[var(--text-secondary)] hover:bg-[var(--accent-subtle)] border border-transparent'
          }`}
          title="Toggle Context Panel"
          aria-label="Toggle Context Manifest"
        >
          <Paperclip className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Context</span>
          {attachedFiles.length > 0 && (
            <span className="ml-0.5 px-1.5 py-0.2 rounded-full text-[10px] font-mono bg-[var(--accent-primary)] text-white">
              {attachedFiles.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={toggleRightPanel}
          data-testid="toggle-right-panel-btn"
          className={`p-1.5 rounded-md transition-colors cursor-pointer ${
            isRightPanelOpen
              ? 'text-[var(--accent-primary)] bg-[var(--accent-subtle)]'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--accent-subtle)]'
          }`}
          title={isRightPanelOpen ? 'Collapse context panel' : 'Expand context panel'}
          aria-label="Toggle Right Panel"
          aria-expanded={isRightPanelOpen}
        >
          <PanelRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
