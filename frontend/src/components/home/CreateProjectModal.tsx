import React, { useState, useEffect } from 'react';
import { FolderPlus, FolderOpen, X, AlertCircle, Sparkles } from 'lucide-react';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { isDesktopRuntime } from '../../core/filesystem/IFileSystemAdapter';
import { nativeFileSystemAdapter } from '../../core/filesystem/NativeFileSystemAdapter';
import { getFileSystemCapabilities } from '../../features/workspace/FileSystemCapabilities';

interface CreateProjectModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const CreateProjectModal: React.FC<CreateProjectModalProps> = ({
  isOpen,
  onClose,
}) => {
  const createNewProject = useWorkspaceStore((s) => s.createNewProject);
  const createStarterDefault = useSettingsStore((s) => s.files.createStarterFileByDefault);
  const starterFileName = useSettingsStore((s) => s.files.starterFileName);

  const [projectName, setProjectName] = useState('');
  const [parentPath, setParentPath] = useState<string | null>(null);
  const [parentHandle, setParentHandle] = useState<any>(null);
  const [parentLabel, setParentLabel] = useState('');
  const [createStarterFile, setCreateStarterFile] = useState(createStarterDefault);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setCreateStarterFile(createStarterDefault);
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, submitting, onClose]);

  if (!isOpen) return null;

  const handleChooseLocation = async () => {
    setError(null);
    const caps = getFileSystemCapabilities();
    if (!caps.supported) {
      setError(caps.reason || 'File system access is not supported in this browser.');
      return;
    }

    try {
      if (isDesktopRuntime()) {
        const picked = await nativeFileSystemAdapter.pickDirectory(
          'Choose Location for New Project',
        );
        if (picked) {
          setParentPath(picked);
          setParentLabel(picked);
        }
        return;
      }

      // @ts-ignore
      const dirHandle = await window.showDirectoryPicker({ mode: 'readwrite' });
      if (dirHandle) {
        setParentHandle(dirHandle);
        setParentLabel(dirHandle.name || 'Selected Folder');
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        setError(err?.message || 'Failed to choose folder location.');
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    const trimmed = projectName.trim();
    if (!trimmed) {
      setError('Please enter a project name.');
      return;
    }
    if (isDesktopRuntime() && !parentPath) {
      setError('Please choose a folder location for this project.');
      return;
    }
    if (!isDesktopRuntime() && !parentHandle) {
      setError('Please choose a folder location for this project.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await createNewProject({
        name: trimmed,
        parentPath,
        parentHandle,
        createStarterFile,
      });
      setProjectName('');
      setParentPath(null);
      setParentHandle(null);
      setParentLabel('');
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Could not create project folder.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Create New Project"
      data-testid="create-project-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg-overlay)] p-4 backdrop-blur-xs"
      onClick={() => !submitting && onClose()}
    >
      <div
        className="w-full max-w-md rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 rounded-lg bg-[var(--accent-subtle)] text-[var(--accent-primary)]">
              <FolderPlus size={16} />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                Create New Project
              </h2>
              <p className="text-[11px] text-[var(--text-secondary)]">
                Isolated folder, AI memory, and workspace
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close modal"
            className="p-1 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] transition-colors cursor-pointer disabled:opacity-40"
          >
            <X size={16} />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="new-project-name"
              className="block text-xs font-medium text-[var(--text-secondary)]"
            >
              Project Name
            </label>
            <input
              id="new-project-name"
              data-testid="new-project-name-input"
              autoFocus
              type="text"
              value={projectName}
              onChange={(e) => setProjectName(e.target.value)}
              disabled={submitting}
              placeholder="e.g. The Glass Archive"
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--border-focus)] transition-colors"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Parent Folder
            </label>
            <div className="flex items-center gap-2">
              <div
                data-testid="new-project-location-display"
                className="flex-1 min-w-0 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-secondary)] truncate"
                title={parentLabel || 'No folder chosen'}
              >
                {parentLabel ? (
                  <span className="text-[var(--text-primary)] font-mono">{parentLabel}</span>
                ) : (
                  <span className="text-[var(--text-muted)]">Choose where to create folder...</span>
                )}
              </div>
              <button
                type="button"
                data-testid="choose-project-location-btn"
                onClick={handleChooseLocation}
                disabled={submitting}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--accent-subtle)] text-xs font-medium text-[var(--text-primary)] transition-colors cursor-pointer shrink-0"
              >
                <FolderOpen size={14} className="text-[var(--accent-primary)]" />
                <span>Browse</span>
              </button>
            </div>
            {parentLabel && projectName.trim() && (
              <p className="text-[11px] text-[var(--text-muted)] font-mono truncate">
                Will create: {parentLabel}/{projectName.trim()}
              </p>
            )}
          </div>

          <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer select-none pt-1">
            <input
              type="checkbox"
              checked={createStarterFile}
              onChange={(e) => setCreateStarterFile(e.target.checked)}
              disabled={submitting}
              className="rounded border-[var(--border-subtle)] accent-[var(--accent-primary)] cursor-pointer"
            />
            <span className="flex items-center gap-1.5">
              <Sparkles size={12} className="text-[var(--accent-primary)]" />
              Create starter <code className="font-mono text-[11px]">{starterFileName || 'Chapter 1.md'}</code>
            </span>
          </label>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-3 py-2 text-xs text-[var(--status-error)]"
            >
              <AlertCircle size={14} className="shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Footer */}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-3.5 py-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--accent-subtle)] text-xs font-medium text-[var(--text-primary)] transition-colors cursor-pointer disabled:opacity-40"
            >
              Cancel
            </button>
            <button
              type="submit"
              data-testid="create-project-submit-btn"
              disabled={submitting || !projectName.trim() || !parentLabel}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <FolderPlus size={14} />
              <span>{submitting ? 'Creating...' : 'Create Project'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
