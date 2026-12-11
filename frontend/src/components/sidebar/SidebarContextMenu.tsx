import React, { useLayoutEffect, useRef, useState } from 'react';
import {
  FilePlus,
  FolderPlus,
  FolderOpen,
  Pin,
  Scissors,
  Copy,
  ClipboardPaste,
  CopyPlus,
  Pencil,
  FolderInput,
  RefreshCw,
  Download,
  FileOutput,
  Link2,
  Trash2,
  ChevronRight,
  FolderUp,
  ChevronsUp,
  FileType,
} from 'lucide-react';
import type { WorkspaceFile, WorkspaceFolder } from '../../stores/useWorkspaceStore';
import { isDesktopRuntime } from '../../core/filesystem/IFileSystemAdapter';
import { isContextSupportedFile } from '../../stores/useContextStore';

export type ContextTarget =
  | { type: 'file'; target: WorkspaceFile; x: number; y: number }
  | { type: 'folder'; target: WorkspaceFolder; x: number; y: number }
  | { type: 'workspace'; target: WorkspaceFolder; x: number; y: number };

export interface SidebarContextMenuProps {
  menu: ContextTarget;
  isPinned: boolean;
  hasClipboardItems: boolean;
  onClose: () => void;
  onOpenFile: (file: WorkspaceFile) => void;
  onTogglePin: (file: WorkspaceFile) => void;
  onNewFile: (folder: WorkspaceFolder) => void;
  onNewFolder: (folder: WorkspaceFolder) => void;
  onImportFiles: (folder: WorkspaceFolder) => void;
  onCut: (node: WorkspaceFile | WorkspaceFolder, kind: 'file' | 'folder') => void;
  onCopy: (node: WorkspaceFile | WorkspaceFolder, kind: 'file' | 'folder') => void;
  onPaste: (folder: WorkspaceFolder) => void;
  onDuplicate: (node: WorkspaceFile | WorkspaceFolder, kind: 'file' | 'folder') => void;
  onRename: (node: WorkspaceFile | WorkspaceFolder, kind: 'file' | 'folder') => void;
  onMoveTo: (node: WorkspaceFile | WorkspaceFolder, kind: 'file' | 'folder') => void;
  onConvertFormat: (file: WorkspaceFile, formatId: 'md' | 'docx' | 'rtf' | 'html' | 'txt') => void;
  onDownload: (file: WorkspaceFile) => void;
  onExportAs: (file: WorkspaceFile) => void;
  onCopyPath: (path: string) => void;
  onRevealInExplorer: (node: WorkspaceFile | WorkspaceFolder) => void;
  onCollapseChildren: (folder: WorkspaceFolder) => void;
  onCollapseAll: () => void;
  onRefresh: () => void;
  onDelete: (node: WorkspaceFile | WorkspaceFolder, kind: 'file' | 'folder') => void;
}

const CONVERT_TARGETS: Array<{ id: 'md' | 'docx' | 'rtf' | 'html' | 'txt'; label: string }> = [
  { id: 'md', label: 'Markdown (.md)' },
  { id: 'docx', label: 'Word Document (.docx)' },
  { id: 'rtf', label: 'Rich Text (.rtf)' },
  { id: 'html', label: 'HTML (.html)' },
  { id: 'txt', label: 'Plain Text (.txt)' },
];

export const SidebarContextMenu: React.FC<SidebarContextMenuProps> = ({
  menu,
  isPinned,
  hasClipboardItems,
  onClose,
  onOpenFile,
  onTogglePin,
  onNewFile,
  onNewFolder,
  onImportFiles,
  onCut,
  onCopy,
  onPaste,
  onDuplicate,
  onRename,
  onMoveTo,
  onConvertFormat,
  onDownload,
  onExportAs,
  onCopyPath,
  onRevealInExplorer,
  onCollapseChildren,
  onCollapseAll,
  onRefresh,
  onDelete,
}) => {
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: menu.x, top: menu.y });
  const [showConvertSub, setShowConvertSub] = useState(false);

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    const pad = 8;
    const maxLeft = Math.max(pad, window.innerWidth - rect.width - pad);
    const maxTop = Math.max(pad, window.innerHeight - rect.height - pad);
    setPos({
      left: Math.min(menu.x, maxLeft),
      top: Math.min(menu.y, maxTop),
    });
  }, [menu.x, menu.y]);

  const isDesktop = isDesktopRuntime();

  const itemCls =
    'w-full text-left px-3 py-1.5 hover:bg-[var(--accent-subtle)] hover:text-[var(--accent-text)] flex items-center justify-between gap-3 cursor-pointer text-xs text-[var(--text-primary)] disabled:opacity-40 disabled:cursor-not-allowed';

  return (
    <div
      ref={menuRef}
      role="menu"
      data-testid="sidebar-context-menu"
      style={{ top: pos.top, left: pos.left }}
      onClick={(e) => e.stopPropagation()}
      className="fixed bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-2xl rounded-lg py-1 z-50 min-w-[215px] text-[var(--text-primary)]"
    >
      {menu.type === 'file' && (
        <>
          <button
            type="button"
            role="menuitem"
            className={itemCls}
            onClick={() => {
              onOpenFile(menu.target);
              onClose();
            }}
          >
            <span className="flex items-center gap-2">
              <FolderOpen size={13} /> Open
            </span>
          </button>

          {isContextSupportedFile(menu.target.name) && (
            <button
              type="button"
              role="menuitem"
              className={itemCls}
              onClick={() => {
                onTogglePin(menu.target);
                onClose();
              }}
            >
              <span className="flex items-center gap-2">
                <Pin
                  size={13}
                  className={isPinned ? 'fill-[var(--accent-primary)] text-[var(--accent-primary)]' : ''}
                />
                {isPinned ? 'Unpin from AI Context' : 'Pin to AI Context'}
              </span>
            </button>
          )}

          <div className="h-px bg-[var(--border-subtle)] my-1" />

          <button
            type="button"
            role="menuitem"
            className={itemCls}
            onClick={() => {
              onCut(menu.target, 'file');
              onClose();
            }}
          >
            <span className="flex items-center gap-2">
              <Scissors size={13} /> Cut
            </span>
            <span className="text-[10px] text-[var(--text-muted)]">Ctrl+X</span>
          </button>

          <button
            type="button"
            role="menuitem"
            className={itemCls}
            onClick={() => {
              onCopy(menu.target, 'file');
              onClose();
            }}
          >
            <span className="flex items-center gap-2">
              <Copy size={13} /> Copy
            </span>
            <span className="text-[10px] text-[var(--text-muted)]">Ctrl+C</span>
          </button>

          <button
            type="button"
            role="menuitem"
            className={itemCls}
            onClick={() => {
              onDuplicate(menu.target, 'file');
              onClose();
            }}
          >
            <span className="flex items-center gap-2">
              <CopyPlus size={13} /> Duplicate
            </span>
          </button>

          <div className="h-px bg-[var(--border-subtle)] my-1" />

          <button
            type="button"
            role="menuitem"
            className={itemCls}
            onClick={() => {
              onRename(menu.target, 'file');
              onClose();
            }}
          >
            <span className="flex items-center gap-2">
              <Pencil size={13} /> Rename
            </span>
            <span className="text-[10px] text-[var(--text-muted)]">F2</span>
          </button>

          <button
            type="button"
            role="menuitem"
            className={itemCls}
            onClick={() => {
              onMoveTo(menu.target, 'file');
              onClose();
            }}
          >
            <span className="flex items-center gap-2">
              <FolderInput size={13} /> Move to Folder…
            </span>
          </button>

          {/* Convert Format Submenu */}
          <div
            className="relative"
            onMouseEnter={() => setShowConvertSub(true)}
            onMouseLeave={() => setShowConvertSub(false)}
          >
            <button
              type="button"
              role="menuitem"
              className={itemCls}
              onClick={() => setShowConvertSub((prev) => !prev)}
            >
              <span className="flex items-center gap-2">
                <FileType size={13} /> Convert Format
              </span>
              <ChevronRight size={12} className="text-[var(--text-muted)]" />
            </button>
            {showConvertSub && (
              <div
                role="menu"
                className="absolute left-full top-0 ml-0.5 w-48 bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-xl rounded-lg py-1 z-50"
              >
                {CONVERT_TARGETS.map((fmt) => (
                  <button
                    key={fmt.id}
                    type="button"
                    role="menuitem"
                    className={itemCls}
                    onClick={() => {
                      onConvertFormat(menu.target, fmt.id);
                      onClose();
                    }}
                  >
                    <span>{fmt.label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="h-px bg-[var(--border-subtle)] my-1" />

          <button
            type="button"
            role="menuitem"
            className={itemCls}
            onClick={() => {
              onDownload(menu.target);
              onClose();
            }}
          >
            <span className="flex items-center gap-2">
              <Download size={13} /> Download
            </span>
          </button>

          <button
            type="button"
            role="menuitem"
            className={itemCls}
            onClick={() => {
              onExportAs(menu.target);
              onClose();
            }}
          >
            <span className="flex items-center gap-2">
              <FileOutput size={13} /> Export As…
            </span>
          </button>

          <div className="h-px bg-[var(--border-subtle)] my-1" />

          <button
            type="button"
            role="menuitem"
            className={itemCls}
            onClick={() => {
              onCopyPath(menu.target.path);
              onClose();
            }}
          >
            <span className="flex items-center gap-2">
              <Link2 size={13} /> Copy Relative Path
            </span>
          </button>

          {isDesktop && (
            <button
              type="button"
              role="menuitem"
              className={itemCls}
              onClick={() => {
                onRevealInExplorer(menu.target);
                onClose();
              }}
            >
              <span className="flex items-center gap-2">
                <FolderUp size={13} /> Reveal in File Explorer
              </span>
            </button>
          )}

          <div className="h-px bg-[var(--border-subtle)] my-1" />

          <button
            type="button"
            role="menuitem"
            className="w-full text-left px-3 py-1.5 text-[var(--status-error)] hover:bg-[var(--status-error-bg)] flex items-center justify-between gap-3 cursor-pointer text-xs"
            onClick={() => {
              onDelete(menu.target, 'file');
              onClose();
            }}
          >
            <span className="flex items-center gap-2">
              <Trash2 size={13} /> Move to Trash
            </span>
            <span className="text-[10px] opacity-70">Del</span>
          </button>
        </>
      )}

      {(menu.type === 'folder' || menu.type === 'workspace') && (
        <>
          <button
            type="button"
            role="menuitem"
            className={itemCls}
            onClick={() => {
              onNewFile(menu.target);
              onClose();
            }}
          >
            <span className="flex items-center gap-2">
              <FilePlus size={13} /> New File
            </span>
          </button>

          <button
            type="button"
            role="menuitem"
            className={itemCls}
            onClick={() => {
              onNewFolder(menu.target);
              onClose();
            }}
          >
            <span className="flex items-center gap-2">
              <FolderPlus size={13} /> New Folder
            </span>
          </button>

          <button
            type="button"
            role="menuitem"
            className={itemCls}
            onClick={() => {
              onImportFiles(menu.target);
              onClose();
            }}
          >
            <span className="flex items-center gap-2">
              <FolderUp size={13} /> Import Files Here…
            </span>
          </button>

          <div className="h-px bg-[var(--border-subtle)] my-1" />

          {menu.type === 'folder' && (
            <>
              <button
                type="button"
                role="menuitem"
                className={itemCls}
                onClick={() => {
                  onCut(menu.target, 'folder');
                  onClose();
                }}
              >
                <span className="flex items-center gap-2">
                  <Scissors size={13} /> Cut
                </span>
                <span className="text-[10px] text-[var(--text-muted)]">Ctrl+X</span>
              </button>

              <button
                type="button"
                role="menuitem"
                className={itemCls}
                onClick={() => {
                  onCopy(menu.target, 'folder');
                  onClose();
                }}
              >
                <span className="flex items-center gap-2">
                  <Copy size={13} /> Copy
                </span>
                <span className="text-[10px] text-[var(--text-muted)]">Ctrl+C</span>
              </button>
            </>
          )}

          <button
            type="button"
            role="menuitem"
            disabled={!hasClipboardItems}
            className={itemCls}
            onClick={() => {
              if (!hasClipboardItems) return;
              onPaste(menu.target);
              onClose();
            }}
          >
            <span className="flex items-center gap-2">
              <ClipboardPaste size={13} /> Paste
            </span>
            <span className="text-[10px] text-[var(--text-muted)]">Ctrl+V</span>
          </button>

          {menu.type === 'folder' && (
            <>
              <button
                type="button"
                role="menuitem"
                className={itemCls}
                onClick={() => {
                  onDuplicate(menu.target, 'folder');
                  onClose();
                }}
              >
                <span className="flex items-center gap-2">
                  <CopyPlus size={13} /> Duplicate Folder
                </span>
              </button>

              <div className="h-px bg-[var(--border-subtle)] my-1" />

              <button
                type="button"
                role="menuitem"
                className={itemCls}
                onClick={() => {
                  onRename(menu.target, 'folder');
                  onClose();
                }}
              >
                <span className="flex items-center gap-2">
                  <Pencil size={13} /> Rename
                </span>
                <span className="text-[10px] text-[var(--text-muted)]">F2</span>
              </button>

              <button
                type="button"
                role="menuitem"
                className={itemCls}
                onClick={() => {
                  onMoveTo(menu.target, 'folder');
                  onClose();
                }}
              >
                <span className="flex items-center gap-2">
                  <FolderInput size={13} /> Move to Folder…
                </span>
              </button>

              <button
                type="button"
                role="menuitem"
                className={itemCls}
                onClick={() => {
                  onCollapseChildren(menu.target);
                  onClose();
                }}
              >
                <span className="flex items-center gap-2">
                  <ChevronsUp size={13} /> Collapse Subfolders
                </span>
              </button>

              <div className="h-px bg-[var(--border-subtle)] my-1" />

              <button
                type="button"
                role="menuitem"
                className={itemCls}
                onClick={() => {
                  onCopyPath(menu.target.path);
                  onClose();
                }}
              >
                <span className="flex items-center gap-2">
                  <Link2 size={13} /> Copy Relative Path
                </span>
              </button>

              {isDesktop && (
                <button
                  type="button"
                  role="menuitem"
                  className={itemCls}
                  onClick={() => {
                    onRevealInExplorer(menu.target);
                    onClose();
                  }}
                >
                  <span className="flex items-center gap-2">
                    <FolderUp size={13} /> Reveal in File Explorer
                  </span>
                </button>
              )}

              <div className="h-px bg-[var(--border-subtle)] my-1" />

              <button
                type="button"
                role="menuitem"
                className="w-full text-left px-3 py-1.5 text-[var(--status-error)] hover:bg-[var(--status-error-bg)] flex items-center justify-between gap-3 cursor-pointer text-xs"
                onClick={() => {
                  onDelete(menu.target, 'folder');
                  onClose();
                }}
              >
                <span className="flex items-center gap-2">
                  <Trash2 size={13} /> Move to Trash
                </span>
                <span className="text-[10px] opacity-70">Del</span>
              </button>
            </>
          )}

          {menu.type === 'workspace' && (
            <>
              <div className="h-px bg-[var(--border-subtle)] my-1" />
              <button
                type="button"
                role="menuitem"
                className={itemCls}
                onClick={() => {
                  onCollapseAll();
                  onClose();
                }}
              >
                <span className="flex items-center gap-2">
                  <ChevronsUp size={13} /> Collapse All Folders
                </span>
              </button>
              <button
                type="button"
                role="menuitem"
                className={itemCls}
                onClick={() => {
                  onRefresh();
                  onClose();
                }}
              >
                <span className="flex items-center gap-2">
                  <RefreshCw size={13} /> Refresh Explorer
                </span>
              </button>
            </>
          )}
        </>
      )}
    </div>
  );
};
