import React, { useEffect, useMemo, useState } from 'react';
import { Folder, FolderInput, X } from 'lucide-react';
import {
  useWorkspaceStore,
  type WorkspaceFile,
  type WorkspaceFolder,
} from '../../stores/useWorkspaceStore';
import { useToastStore } from '../../stores/useToastStore';
import { getParentPath } from '../../core/filesystem/IFileSystemAdapter';

export interface MoveToFolderModalProps {
  target: { kind: 'file' | 'folder'; path: string; name: string } | null;
  onClose: () => void;
}

export const MoveToFolderModal: React.FC<MoveToFolderModalProps> = ({ target, onClose }) => {
  const {
    rootFolder,
    getCompactWorkspaceTree,
    findNodeByRelativePath,
    moveFile,
    moveFolder,
  } = useWorkspaceStore();
  const addToast = useToastStore((s) => s.addToast);

  const [selectedFolder, setSelectedFolder] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (target) {
      setSelectedFolder(getParentPath(target.path));
      setError(null);
    }
  }, [target]);

  useEffect(() => {
    if (!target) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [target, submitting, onClose]);

  const folderOptions = useMemo(() => {
    if (!rootFolder || !target) return [];
    const tree = getCompactWorkspaceTree();
    const folders = tree
      .filter((item) => item.type === 'folder')
      .map((item) => item.path)
      .filter((folderPath) => {
        if (target.kind === 'folder') {
          if (folderPath === target.path) return false;
          if (folderPath.startsWith(target.path + '/')) return false;
        }
        return true;
      });
    return [''].concat(folders);
  }, [rootFolder, target, getCompactWorkspaceTree]);

  if (!target || !rootFolder) return null;

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const node = findNodeByRelativePath(target.path);
    if (!node) {
      setError('Target item no longer exists.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      if (target.kind === 'folder' && 'children' in node) {
        await moveFolder(node as WorkspaceFolder, selectedFolder);
      } else if (target.kind === 'file' && !('children' in node)) {
        await moveFile(node as WorkspaceFile, selectedFolder);
      }
      addToast(`Moved "${target.name}" to ${selectedFolder || 'workspace root'}`, {
        type: 'success',
      });
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to move item.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg-overlay)] backdrop-blur-xs p-4"
      onClick={() => !submitting && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        data-testid="move-to-folder-modal"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-xl bg-[var(--bg-surface)] text-[var(--text-primary)] p-5 shadow-2xl border border-[var(--border-subtle)]"
      >
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <FolderInput size={17} className="text-[var(--accent-primary)]" />
            <h3 className="text-sm font-semibold truncate">Move "{target.name}"</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            aria-label="Close"
          >
            <X size={15} />
          </button>
        </div>

        <form onSubmit={handleConfirm}>
          <div className="max-h-60 overflow-y-auto border border-[var(--border-subtle)] rounded-lg bg-[var(--bg-canvas)]/50 p-1.5 space-y-0.5 mb-3">
            {folderOptions.map((folderPath) => {
              const isSelected = selectedFolder === folderPath;
              return (
                <button
                  key={folderPath || '__root__'}
                  type="button"
                  onClick={() => setSelectedFolder(folderPath)}
                  className={`w-full text-left flex items-center gap-2 px-2.5 py-1.5 rounded text-xs cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)] font-semibold'
                      : 'text-[var(--text-primary)] hover:bg-[var(--accent-subtle)]/50'
                  }`}
                >
                  <Folder size={13} className="text-[var(--accent-primary)] shrink-0" />
                  <span className="truncate">
                    {folderPath ? folderPath : `${rootFolder.name} (Workspace Root)`}
                  </span>
                </button>
              );
            })}
          </div>

          {error && (
            <div className="mb-3 p-2 rounded bg-[var(--status-error-bg)] border border-[var(--status-error-border)] text-xs text-[var(--status-error)]">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-3.5 py-1.5 rounded-md text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--accent-subtle)] border border-[var(--border-subtle)] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-3.5 py-1.5 rounded-md text-xs font-semibold bg-[var(--accent-primary)] text-white hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Moving...' : 'Move Here'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
