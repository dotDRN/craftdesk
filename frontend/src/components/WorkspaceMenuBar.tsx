import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronRight, Trash2 } from 'lucide-react';
import { useWorkspaceStore } from '../stores/useWorkspaceStore';
import { useUIStore } from '../stores/useUIStore';
import { useThemeStore, THEMES, type ThemeMode } from '../stores/useThemeStore';
import { useContextStore } from '../stores/useContextStore';
import { useToastStore } from '../stores/useToastStore';
import { useSettingsStore } from '../stores/useSettingsStore';
import { FILE_TEMPLATES } from '../features/workspace/fileTemplates';
import { isDesktopRuntime, getParentPath } from '../core/filesystem/IFileSystemAdapter';
import { revealInOSExplorer } from '../core/filesystem/NativeFileSystemAdapter';
import {
  closeTabWithSaveGuard,
  exportWorkspaceFileAsFormat,
  resolveTargetFolderForMenu,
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
  toggleActiveFilePin,
  triggerFindDialog,
} from '../features/workspace/workspaceCommands';
import { insertPlainOrMarkdownIntoEditor } from '../core/editor/editorMenuActions';

type MenuId = 'file' | 'edit' | 'view' | 'insert' | 'format' | 'tools' | 'window';

const TOP_MENUS: Array<{ id: MenuId; label: string }> = [
  { id: 'file', label: 'File' },
  { id: 'edit', label: 'Edit' },
  { id: 'view', label: 'View' },
  { id: 'insert', label: 'Insert' },
  { id: 'format', label: 'Format' },
  { id: 'tools', label: 'Tools' },
  { id: 'window', label: 'Window' },
];

export const WorkspaceMenuBar: React.FC = () => {
  const {
    rootFolder,
    openTabs,
    activeTabPath,
    recentProjects,
    trashItems,
    openWorkspace,
    openRecentProject,
    closeWorkspace,
    saveTabNow,
    saveAllTabs,
    saveTabAs,
    duplicateFile,
    deleteFile,
    closeAllTabs,
    setActiveTab,
    refreshWorkspace,
    createFileWithContent,
    importFilesToFolder,
  } = useWorkspaceStore();

  const {
    isLeftSidebarOpen,
    toggleLeftSidebar,
    setLeftSidebarOpen,
    sidebarTab,
    setSidebarTab,
    layoutMode,
    setLayoutMode,
    pageSize,
    setPageSize,
    zoomLevel,
    setZoomLevel,
    isFocusMode,
    toggleFocusMode,
    setActiveDestination,
    setSettingsTab,
    openCommandPalette,
    setTrashModalOpen,
    setStatsModalOpen,
    openExportModalForFile,
    setMoveTargetNode,
    triggerSidebarAction,
  } = useUIStore();

  const { theme, setTheme } = useThemeStore();
  const addToast = useToastStore((s) => s.addToast);
  const editorZoomCfg = useSettingsStore((s) => s.editor);
  const uiScale = useSettingsStore((s) => s.appearance.uiScale);
  const stepUiScale = useSettingsStore((s) => s.stepUiScale);
  const resetUiScale = useSettingsStore((s) => s.resetUiScale);

  const [openMenu, setOpenMenu] = useState<MenuId | null>(null);
  const [openSubmenu, setOpenSubmenu] = useState<string | null>(null);
  const [saveAsOpen, setSaveAsOpen] = useState(false);
  const [saveAsPath, setSaveAsPath] = useState('');
  const [saveAsError, setSaveAsError] = useState<string | null>(null);

  const barRef = useRef<HTMLDivElement>(null);
  const insertFileInputRef = useRef<HTMLInputElement>(null);

  const activeTab = openTabs.find((t) => t.path === activeTabPath) ?? null;
  const isPinned = activeTab ? useContextStore.getState().isAttached(activeTab.path) : false;
  const isDesktop = isDesktopRuntime();

  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
        setOpenSubmenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenu(null);
        setOpenSubmenu(null);
        setSaveAsOpen(false);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  if (!rootFolder) return null;

  const closeMenus = () => {
    setOpenMenu(null);
    setOpenSubmenu(null);
  };

  const handleOpenSaveAs = () => {
    if (!activeTab) return;
    const dotIdx = activeTab.name.lastIndexOf('.');
    const parent = getParentPath(activeTab.path);
    const copyName =
      dotIdx > 0
        ? `${activeTab.name.slice(0, dotIdx)} copy${activeTab.name.slice(dotIdx)}`
        : `${activeTab.name} copy`;
    setSaveAsPath(parent ? `${parent}/${copyName}` : copyName);
    setSaveAsError(null);
    setSaveAsOpen(true);
    closeMenus();
  };

  const handleSaveAsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTab) return;
    const trimmed = saveAsPath.trim();
    if (!trimmed) {
      setSaveAsError('File path cannot be empty.');
      return;
    }
    try {
      const createdPath = await saveTabAs(activeTab.path, trimmed);
      setSaveAsOpen(false);
      addToast(`Saved as "${createdPath}"`, { type: 'success' });
    } catch (err: any) {
      setSaveAsError(err?.message || 'Save As failed.');
    }
  };

  const handleCreateFromTemplate = async (templateId: string) => {
    const tpl = FILE_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) return;
    closeMenus();
    const targetFolder = resolveTargetFolderForMenu();
    const basePrefix = targetFolder?.path ? `${targetFolder.path}/` : '';
    const existingNames = new Set((targetFolder?.children ?? []).map((c) => c.name.toLowerCase()));
    let fileName = tpl.defaultFileName;
    if (existingNames.has(fileName.toLowerCase())) {
      const dot = fileName.lastIndexOf('.');
      const stem = dot > 0 ? fileName.slice(0, dot) : fileName;
      const ext = dot > 0 ? fileName.slice(dot) : '.md';
      let n = 2;
      while (existingNames.has(`${stem} ${n}${ext}`.toLowerCase())) n += 1;
      fileName = `${stem} ${n}${ext}`;
    }
    try {
      const created = await createFileWithContent(`${basePrefix}${fileName}`, tpl.content, {
        openTab: true,
        overwrite: false,
      });
      addToast(`Created "${created}" from ${tpl.label}`, { type: 'success' });
    } catch (err: any) {
      addToast(err?.message || 'Failed to create from template.', { type: 'error' });
    }
  };

  const handleInsertExternalFileText = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeTab) return;
    try {
      const text = await file.text();
      insertPlainOrMarkdownIntoEditor(text, file.name.toLowerCase().endsWith('.md'));
      addToast(`Inserted contents of "${file.name}"`, { type: 'success' });
    } catch (err: any) {
      addToast(err?.message || 'Failed to insert file contents.', { type: 'error' });
    }
  };

  const itemCls =
    'w-full text-left px-3 py-1.5 text-xs flex items-center justify-between gap-4 hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] text-[var(--text-primary)] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer';

  const submenuWrapCls =
    'relative';
  const submenuPanelCls =
    'absolute left-full top-0 ml-0.5 w-52 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg shadow-xl py-1 z-50';

  const MenuItem = ({
    label,
    shortcut,
    disabled,
    checked,
    danger,
    badge,
    onClick,
  }: {
    label: string;
    shortcut?: string;
    disabled?: boolean;
    checked?: boolean;
    danger?: boolean;
    badge?: number;
    onClick: () => void;
  }) => (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        if (disabled) return;
        onClick();
        closeMenus();
      }}
      className={`${itemCls} ${danger ? 'text-[var(--status-error)] hover:bg-[var(--status-error-bg)]' : ''}`}
    >
      <span className="flex items-center gap-2 truncate">
        {checked !== undefined && (
          <span className="w-3 inline-flex items-center justify-center shrink-0">
            {checked && <Check size={12} className="text-[var(--accent-primary)]" />}
          </span>
        )}
        <span className="truncate">{label}</span>
        {badge !== undefined && badge > 0 && (
          <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
            {badge}
          </span>
        )}
      </span>
      {shortcut && <span className="text-[10px] font-mono text-[var(--text-muted)] shrink-0">{shortcut}</span>}
    </button>
  );

  const Submenu = ({
    id,
    label,
    disabled,
    children,
  }: {
    id: string;
    label: string;
    disabled?: boolean;
    children: React.ReactNode;
  }) => (
    <div
      className={submenuWrapCls}
      onMouseEnter={() => !disabled && setOpenSubmenu(id)}
      onMouseLeave={() => setOpenSubmenu((prev) => (prev === id ? null : prev))}
    >
      <button
        type="button"
        role="menuitem"
        disabled={disabled}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => !disabled && setOpenSubmenu((prev) => (prev === id ? null : id))}
        className={itemCls}
      >
        <span className="truncate">{label}</span>
        <ChevronRight size={12} className="text-[var(--text-muted)] shrink-0" />
      </button>
      {!disabled && openSubmenu === id && (
        <div role="menu" className={submenuPanelCls}>
          {children}
        </div>
      )}
    </div>
  );

  const Divider = () => <div className="h-px bg-[var(--border-subtle)] my-1" />;

  return (
    <>
      <nav
        ref={barRef}
        aria-label="Workspace Menu Bar"
        data-testid="workspace-menu-bar"
        className="h-7 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] px-3 flex items-center gap-0.5 text-xs select-none shrink-0 z-35 relative"
      >
        {TOP_MENUS.map((m) => {
          const isOpen = openMenu === m.id;
          return (
            <div
              key={m.id}
              className="relative"
              onMouseEnter={() => {
                if (openMenu !== null) {
                  setOpenMenu(m.id);
                  setOpenSubmenu(null);
                }
              }}
            >
              <button
                type="button"
                data-testid={`menu-trigger-${m.id}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setOpenMenu((prev) => (prev === m.id ? null : m.id));
                  setOpenSubmenu(null);
                }}
                aria-expanded={isOpen}
                className={`px-2 py-0.5 rounded text-xs transition-colors cursor-pointer ${
                  isOpen
                    ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)] font-medium'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--accent-subtle)]/60'
                }`}
              >
                {m.label}
              </button>

              {isOpen && (
                <div
                  role="menu"
                  data-testid={`menu-dropdown-${m.id}`}
                  className="absolute left-0 top-full mt-0.5 min-w-[230px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg shadow-2xl py-1 z-50"
                >
                  {m.id === 'file' && (
                    <>
                      <MenuItem
                        label="New File"
                        shortcut="Ctrl+N"
                        onClick={() => triggerSidebarAction('newFile')}
                      />
                      <MenuItem
                        label="New Folder"
                        onClick={() => triggerSidebarAction('newFolder')}
                      />
                      <Submenu id="templates" label="New from Template">
                        {FILE_TEMPLATES.map((tpl) => (
                          <MenuItem
                            key={tpl.id}
                            label={tpl.label}
                            onClick={() => void handleCreateFromTemplate(tpl.id)}
                          />
                        ))}
                      </Submenu>
                      <Divider />
                      <MenuItem
                        label="Import Files into Workspace…"
                        onClick={() => {
                          const folder = resolveTargetFolderForMenu();
                          if (folder) {
                            void importFilesToFolder(folder).then((imported) => {
                              if (imported.length > 0) {
                                addToast(
                                  `Imported ${imported.length} file${imported.length === 1 ? '' : 's'}`,
                                  { type: 'success' },
                                );
                              }
                            });
                          }
                        }}
                      />
                      <MenuItem
                        label="Insert File into Document…"
                        disabled={!activeTab}
                        onClick={() => insertFileInputRef.current?.click()}
                      />
                      <Divider />
                      <MenuItem
                        label="Open Project…"
                        shortcut="Ctrl+O"
                        onClick={() => void openWorkspace()}
                      />
                      <Submenu
                        id="recent"
                        label="Open Recent"
                        disabled={recentProjects.length === 0}
                      >
                        {recentProjects.slice(0, 8).map((proj) => (
                          <MenuItem
                            key={proj.id}
                            label={proj.name}
                            onClick={() => void openRecentProject(proj)}
                          />
                        ))}
                      </Submenu>
                      <MenuItem
                        label="Close Project"
                        onClick={() => closeWorkspace()}
                      />
                      <Divider />
                      <MenuItem
                        label="Save"
                        shortcut="Ctrl+S"
                        disabled={!activeTab}
                        onClick={() => {
                          if (!activeTab) return;
                          void saveTabNow(activeTab.path).then((ok) =>
                            addToast(ok ? `Saved "${activeTab.name}"` : 'Save failed', {
                              type: ok ? 'success' : 'error',
                            }),
                          );
                        }}
                      />
                      <MenuItem
                        label="Save As…"
                        shortcut="Ctrl+Shift+S"
                        disabled={!activeTab}
                        onClick={handleOpenSaveAs}
                      />
                      <MenuItem
                        label="Save All"
                        shortcut="Ctrl+Alt+S"
                        disabled={openTabs.length === 0}
                        onClick={() => {
                          void saveAllTabs().then((count) =>
                            addToast(
                              count > 0 ? `Saved ${count} file(s)` : 'All files are up to date',
                              { type: 'success' },
                            ),
                          );
                        }}
                      />
                      <Divider />
                      <MenuItem
                        label="Make a Copy"
                        disabled={!activeTab}
                        onClick={() => {
                          if (!activeTab) return;
                          void duplicateFile(activeTab).then((p) =>
                            addToast(`Copied to "${p}"`, { type: 'success' }),
                          );
                        }}
                      />
                      <MenuItem
                        label="Rename"
                        shortcut="F2"
                        disabled={!activeTab}
                        onClick={() => {
                          if (activeTab) triggerSidebarAction('rename', activeTab.path);
                        }}
                      />
                      <MenuItem
                        label="Move to Folder…"
                        disabled={!activeTab}
                        onClick={() => {
                          if (activeTab) {
                            setMoveTargetNode({
                              kind: 'file',
                              path: activeTab.path,
                              name: activeTab.name,
                            });
                          }
                        }}
                      />
                      <Divider />
                      <Submenu id="download" label="Download / Export" disabled={!activeTab}>
                        <MenuItem
                          label="Microsoft Word (.docx)"
                          onClick={() => activeTab && void exportWorkspaceFileAsFormat(activeTab, 'docx')}
                        />
                        <MenuItem
                          label="Markdown (.md)"
                          onClick={() => activeTab && void exportWorkspaceFileAsFormat(activeTab, 'md')}
                        />
                        <MenuItem
                          label="Rich Text Format (.rtf)"
                          onClick={() => activeTab && void exportWorkspaceFileAsFormat(activeTab, 'rtf')}
                        />
                        <MenuItem
                          label="HTML Document (.html)"
                          onClick={() => activeTab && void exportWorkspaceFileAsFormat(activeTab, 'html')}
                        />
                        <MenuItem
                          label="Plain Text (.txt)"
                          onClick={() => activeTab && void exportWorkspaceFileAsFormat(activeTab, 'txt')}
                        />
                        <Divider />
                        <MenuItem
                          label="All Export Options…"
                          onClick={() => activeTab && openExportModalForFile(activeTab)}
                        />
                      </Submenu>
                      <MenuItem
                        label="Print"
                        disabled={!activeTab}
                        onClick={() => {
                          if (typeof window !== 'undefined' && typeof window.print === 'function') {
                            window.print();
                          }
                        }}
                      />
                      <Divider />
                      <MenuItem
                        label={isPinned ? 'Unpin from AI Context' : 'Pin to AI Context'}
                        disabled={!activeTab}
                        onClick={() => void toggleActiveFilePin()}
                      />
                      {isDesktop && (
                        <MenuItem
                          label="Reveal in File Explorer"
                          disabled={!activeTab?.absolutePath}
                          onClick={() => {
                            if (activeTab?.absolutePath) {
                              void revealInOSExplorer(activeTab.absolutePath);
                            }
                          }}
                        />
                      )}
                      <MenuItem
                        label="Move File to Trash"
                        disabled={!activeTab}
                        danger
                        onClick={() => {
                          if (activeTab) {
                            void deleteFile(activeTab).then(() =>
                              addToast(`Moved "${activeTab.name}" to Trash`, { type: 'info' }),
                            );
                          }
                        }}
                      />
                      <MenuItem
                        label="Trash (Deleted Items)…"
                        badge={trashItems.length}
                        onClick={() => setTrashModalOpen(true)}
                      />
                      <Divider />
                      <MenuItem
                        label="Preferences / Settings…"
                        shortcut="Ctrl+,"
                        onClick={() => setActiveDestination('settings')}
                      />
                      <Divider />
                      <MenuItem
                        label="Close Tab"
                        shortcut="Ctrl+W"
                        disabled={!activeTab}
                        onClick={() => activeTab && void closeTabWithSaveGuard(activeTab.path)}
                      />
                      <MenuItem
                        label="Close All Tabs"
                        disabled={openTabs.length === 0}
                        onClick={() => closeAllTabs()}
                      />
                    </>
                  )}

                  {m.id === 'edit' && (
                    <>
                      <MenuItem
                        label="Undo"
                        shortcut="Ctrl+Z"
                        disabled={!activeTab}
                        onClick={() => runEditorUndo()}
                      />
                      <MenuItem
                        label="Redo"
                        shortcut="Ctrl+Y"
                        disabled={!activeTab}
                        onClick={() => runEditorRedo()}
                      />
                      <Divider />
                      <MenuItem
                        label="Cut"
                        shortcut="Ctrl+X"
                        disabled={!activeTab}
                        onClick={() => void runEditorCopy(true)}
                      />
                      <MenuItem
                        label="Copy"
                        shortcut="Ctrl+C"
                        disabled={!activeTab}
                        onClick={() => void runEditorCopy(false)}
                      />
                      <MenuItem
                        label="Paste"
                        shortcut="Ctrl+V"
                        disabled={!activeTab}
                        onClick={() => void runEditorPaste(false)}
                      />
                      <MenuItem
                        label="Paste Without Formatting"
                        shortcut="Ctrl+Shift+V"
                        disabled={!activeTab}
                        onClick={() => void runEditorPaste(true)}
                      />
                      <Divider />
                      <MenuItem
                        label="Select All"
                        shortcut="Ctrl+A"
                        disabled={!activeTab}
                        onClick={() => runEditorSelectAll()}
                      />
                      <Divider />
                      <MenuItem
                        label="Find"
                        shortcut="Ctrl+F"
                        disabled={!activeTab}
                        onClick={() => triggerFindDialog(false)}
                      />
                      <MenuItem
                        label="Find & Replace"
                        shortcut="Ctrl+H"
                        disabled={!activeTab}
                        onClick={() => triggerFindDialog(true)}
                      />
                      <MenuItem
                        label="Find in Workspace"
                        shortcut="Ctrl+Shift+F"
                        onClick={() => {
                          setLeftSidebarOpen(true);
                          setSidebarTab('search');
                        }}
                      />
                    </>
                  )}

                  {m.id === 'view' && (
                    <>
                      <MenuItem
                        label="File Explorer Sidebar"
                        shortcut="Ctrl+B"
                        checked={isLeftSidebarOpen}
                        onClick={() => toggleLeftSidebar()}
                      />
                      <MenuItem
                        label="Document Outline"
                        checked={isLeftSidebarOpen && sidebarTab === 'outline'}
                        onClick={() => {
                          setLeftSidebarOpen(true);
                          setSidebarTab('outline');
                        }}
                      />
                      <Divider />
                      <Submenu id="layoutMode" label="Page Layout">
                        <MenuItem
                          label="Paginated Pages"
                          checked={layoutMode === 'paginated'}
                          onClick={() => setLayoutMode('paginated')}
                        />
                        <MenuItem
                          label="Continuous Scroll"
                          checked={layoutMode === 'continuous'}
                          onClick={() => setLayoutMode('continuous')}
                        />
                      </Submenu>
                      <Submenu id="pageSize" label="Page Size">
                        <MenuItem
                          label="A4"
                          checked={pageSize === 'A4'}
                          onClick={() => setPageSize('A4')}
                        />
                        <MenuItem
                          label="US Letter"
                          checked={pageSize === 'Letter'}
                          onClick={() => setPageSize('Letter')}
                        />
                      </Submenu>
                      <Divider />
                      <MenuItem
                        label="Zoom In (Document)"
                        shortcut="Ctrl+="
                        onClick={() =>
                          setZoomLevel(Math.min(editorZoomCfg.maxZoom, zoomLevel + editorZoomCfg.zoomStep))
                        }
                      />
                      <MenuItem
                        label="Zoom Out (Document)"
                        shortcut="Ctrl+-"
                        onClick={() =>
                          setZoomLevel(Math.max(editorZoomCfg.minZoom, zoomLevel - editorZoomCfg.zoomStep))
                        }
                      />
                      <MenuItem
                        label={`Reset Document Zoom (${editorZoomCfg.defaultZoom}%)`}
                        shortcut="Ctrl+0"
                        onClick={() => setZoomLevel(editorZoomCfg.defaultZoom)}
                      />
                      <Submenu id="uiZoom" label={`Interface Scale (${uiScale}%)`}>
                        <MenuItem
                          label="Increase UI Scale (+10%)"
                          onClick={() => stepUiScale(10)}
                        />
                        <MenuItem
                          label="Decrease UI Scale (-10%)"
                          onClick={() => stepUiScale(-10)}
                        />
                        <MenuItem
                          label="Reset UI Scale (100%)"
                          onClick={() => resetUiScale()}
                        />
                      </Submenu>
                      <Divider />
                      <MenuItem
                        label="Distraction-Free Focus Mode"
                        shortcut="F11"
                        checked={isFocusMode}
                        onClick={() => toggleFocusMode()}
                      />
                      <Submenu id="theme" label="Color Theme">
                        {(Object.keys(THEMES) as ThemeMode[]).map((mode) => (
                          <MenuItem
                            key={mode}
                            label={THEMES[mode].name}
                            checked={theme === mode}
                            onClick={() => setTheme(mode)}
                          />
                        ))}
                      </Submenu>
                    </>
                  )}

                  {m.id === 'insert' && (
                    <>
                      <MenuItem
                        label="Table (3×3)"
                        disabled={!activeTab}
                        onClick={() => runEditorInsertTable(3, 3)}
                      />
                      <Submenu id="callout" label="Callout Block" disabled={!activeTab}>
                        <MenuItem label="Note" onClick={() => runEditorInsertCallout('note')} />
                        <MenuItem label="Tip" onClick={() => runEditorInsertCallout('tip')} />
                        <MenuItem label="Important" onClick={() => runEditorInsertCallout('important')} />
                        <MenuItem label="Warning" onClick={() => runEditorInsertCallout('warning')} />
                        <MenuItem label="Caution" onClick={() => runEditorInsertCallout('caution')} />
                      </Submenu>
                      <Divider />
                      <MenuItem
                        label="Bookmark"
                        disabled={!activeTab}
                        onClick={() => runEditorInsertBookmark()}
                      />
                      <MenuItem
                        label="Footnote"
                        disabled={!activeTab}
                        onClick={() => runEditorInsertFootnote()}
                      />
                      <Divider />
                      <MenuItem
                        label="Horizontal Divider"
                        disabled={!activeTab}
                        onClick={() => runEditorInsertHorizontalRule()}
                      />
                      <MenuItem
                        label="Page Break"
                        disabled={!activeTab}
                        onClick={() => runEditorInsertPageBreak()}
                      />
                      <MenuItem
                        label="Table of Contents"
                        disabled={!activeTab}
                        onClick={() => runEditorInsertToc()}
                      />
                    </>
                  )}

                  {m.id === 'format' && (
                    <>
                      <Submenu id="textFmt" label="Text" disabled={!activeTab}>
                        <MenuItem label="Bold" shortcut="Ctrl+B" onClick={() => runEditorInlineFormat('bold')} />
                        <MenuItem label="Italic" shortcut="Ctrl+I" onClick={() => runEditorInlineFormat('italic')} />
                        <MenuItem label="Underline" shortcut="Ctrl+U" onClick={() => runEditorInlineFormat('underline')} />
                        <MenuItem label="Strikethrough" onClick={() => runEditorInlineFormat('strikethrough')} />
                        <MenuItem label="Inline Code" onClick={() => runEditorInlineFormat('code')} />
                        <MenuItem label="Superscript" onClick={() => runEditorInlineFormat('superscript')} />
                        <MenuItem label="Subscript" onClick={() => runEditorInlineFormat('subscript')} />
                        <MenuItem label="Highlight" onClick={() => runEditorInlineFormat('highlight')} />
                      </Submenu>
                      <Submenu id="paraStyle" label="Paragraph Styles" disabled={!activeTab}>
                        <MenuItem label="Normal Text" onClick={() => runEditorBlockStyle('paragraph')} />
                        <MenuItem label="Heading 1" onClick={() => runEditorBlockStyle('h1')} />
                        <MenuItem label="Heading 2" onClick={() => runEditorBlockStyle('h2')} />
                        <MenuItem label="Heading 3" onClick={() => runEditorBlockStyle('h3')} />
                        <MenuItem label="Heading 4" onClick={() => runEditorBlockStyle('h4')} />
                        <MenuItem label="Quote" onClick={() => runEditorBlockStyle('quote')} />
                        <MenuItem label="Code Block" onClick={() => runEditorBlockStyle('code')} />
                      </Submenu>
                      <Submenu id="align" label="Align & Indent" disabled={!activeTab}>
                        <MenuItem label="Align Left" onClick={() => runEditorAlignment('left')} />
                        <MenuItem label="Align Center" onClick={() => runEditorAlignment('center')} />
                        <MenuItem label="Align Right" onClick={() => runEditorAlignment('right')} />
                        <MenuItem label="Justify" onClick={() => runEditorAlignment('justify')} />
                        <Divider />
                        <MenuItem label="Increase Indent" onClick={() => runEditorIndent('indent')} />
                        <MenuItem label="Decrease Indent" onClick={() => runEditorIndent('outdent')} />
                      </Submenu>
                      <Submenu id="spacing" label="Line Spacing" disabled={!activeTab}>
                        <MenuItem label="Single (1.0)" onClick={() => runEditorLineSpacing(1.0)} />
                        <MenuItem label="1.15" onClick={() => runEditorLineSpacing(1.15)} />
                        <MenuItem label="1.5" onClick={() => runEditorLineSpacing(1.5)} />
                        <MenuItem label="Double (2.0)" onClick={() => runEditorLineSpacing(2.0)} />
                      </Submenu>
                      <Submenu id="lists" label="Lists" disabled={!activeTab}>
                        <MenuItem label="Bulleted List" onClick={() => runEditorList('bullet')} />
                        <MenuItem label="Numbered List" onClick={() => runEditorList('number')} />
                        <MenuItem label="Checklist" onClick={() => runEditorList('check')} />
                      </Submenu>
                      <Divider />
                      <MenuItem
                        label="Clear Formatting"
                        shortcut="Ctrl+\\"
                        disabled={!activeTab}
                        onClick={() => runEditorClearFormatting()}
                      />
                    </>
                  )}

                  {m.id === 'tools' && (
                    <>
                      <MenuItem
                        label="Word Count & Statistics"
                        shortcut="Ctrl+Shift+C"
                        disabled={!activeTab}
                        onClick={() => setStatsModalOpen(true)}
                      />
                      <MenuItem
                        label="Command Palette"
                        shortcut="Ctrl+Shift+P"
                        onClick={() => openCommandPalette('commands')}
                      />
                      <MenuItem
                        label="Quick Open File"
                        shortcut="Ctrl+P"
                        onClick={() => openCommandPalette('files')}
                      />
                      <Divider />
                      <MenuItem
                        label="Refresh & Re-index Workspace"
                        onClick={() => {
                          void refreshWorkspace();
                          addToast('Workspace refreshed', { type: 'info' });
                        }}
                      />
                      <MenuItem
                        label="AI Permissions & Authority…"
                        onClick={() => {
                          setSettingsTab('permissions');
                          setActiveDestination('settings');
                        }}
                      />
                    </>
                  )}

                  {m.id === 'window' && (
                    <>
                      <MenuItem
                        label="Workspace Editor"
                        checked={true}
                        onClick={() => setActiveDestination('workspace')}
                      />
                      <MenuItem
                        label="AI Chat"
                        onClick={() => setActiveDestination('chat')}
                      />
                      <MenuItem
                        label="Settings"
                        onClick={() => setActiveDestination('settings')}
                      />
                      <MenuItem
                        label="Projects Home"
                        onClick={() => closeWorkspace()}
                      />
                      <Divider />
                      <MenuItem
                        label="Next Tab"
                        shortcut="Ctrl+Tab"
                        disabled={openTabs.length < 2}
                        onClick={() => {
                          if (openTabs.length < 2) return;
                          const idx = openTabs.findIndex((t) => t.path === activeTabPath);
                          const next = openTabs[(idx + 1) % openTabs.length];
                          setActiveTab(next.path);
                        }}
                      />
                      <MenuItem
                        label="Previous Tab"
                        shortcut="Ctrl+Shift+Tab"
                        disabled={openTabs.length < 2}
                        onClick={() => {
                          if (openTabs.length < 2) return;
                          const idx = openTabs.findIndex((t) => t.path === activeTabPath);
                          const prev = openTabs[(idx - 1 + openTabs.length) % openTabs.length];
                          setActiveTab(prev.path);
                        }}
                      />
                      <MenuItem
                        label="Close All Tabs"
                        disabled={openTabs.length === 0}
                        onClick={() => closeAllTabs()}
                      />
                      {isDesktop && (
                        <>
                          <Divider />
                          <MenuItem
                            label="Minimize Window"
                            onClick={async () => {
                              try {
                                const { getCurrentWindow } = await import('@tauri-apps/api/window');
                                await getCurrentWindow().minimize();
                              } catch {
                                // Ignore outside Tauri
                              }
                            }}
                          />
                          <MenuItem
                            label="Maximize / Restore Window"
                            onClick={async () => {
                              try {
                                const { getCurrentWindow } = await import('@tauri-apps/api/window');
                                await getCurrentWindow().toggleMaximize();
                              } catch {
                                // Ignore outside Tauri
                              }
                            }}
                          />
                          <MenuItem
                            label="Toggle Fullscreen"
                            shortcut="F11"
                            onClick={async () => {
                              try {
                                const { getCurrentWindow } = await import('@tauri-apps/api/window');
                                const win = getCurrentWindow();
                                const cur = await win.isFullscreen();
                                await win.setFullscreen(!cur);
                              } catch {
                                toggleFocusMode();
                              }
                            }}
                          />
                        </>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })}

        {/* Subtle right-side Trash shortcut pill only when Trash has items */}
        {trashItems.length > 0 && (
          <button
            type="button"
            data-testid="menubar-trash-indicator"
            onClick={() => setTrashModalOpen(true)}
            className="ml-auto flex items-center gap-1 px-2 py-0.5 rounded text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--accent-subtle)]/60 cursor-pointer"
            title="Open Workspace Trash (30-day retention)"
          >
            <Trash2 size={11} />
            <span>Trash ({trashItems.length})</span>
          </button>
        )}

        <input
          ref={insertFileInputRef}
          type="file"
          accept=".md,.markdown,.txt,.fountain,.html,.htm"
          className="hidden"
          onChange={handleInsertExternalFileText}
        />
      </nav>

      {/* Save As Modal */}
      {saveAsOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg-overlay)] backdrop-blur-xs p-4"
          onClick={() => setSaveAsOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-xl bg-[var(--bg-surface)] text-[var(--text-primary)] p-5 shadow-2xl border border-[var(--border-subtle)]"
          >
            <h3 className="text-sm font-semibold mb-3">Save Copy As…</h3>
            <form onSubmit={handleSaveAsSubmit}>
              <input
                type="text"
                autoFocus
                value={saveAsPath}
                onChange={(e) => setSaveAsPath(e.target.value)}
                placeholder="Relative workspace path (e.g. Chapters/Draft 2.md)"
                className="w-full bg-[var(--bg-canvas)] text-[var(--text-primary)] border border-[var(--border-subtle)] rounded-lg px-3 py-2 text-xs mb-3 focus:outline-none focus:border-[var(--border-focus)]"
              />
              {saveAsError && (
                <p className="text-xs text-[var(--status-error)] mb-3">{saveAsError}</p>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setSaveAsOpen(false)}
                  className="px-3.5 py-1.5 rounded-md text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--accent-subtle)] border border-[var(--border-subtle)] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-3.5 py-1.5 rounded-md text-xs font-semibold bg-[var(--accent-primary)] text-white hover:opacity-90 cursor-pointer"
                >
                  Save
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
};
