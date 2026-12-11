import React, { useMemo, useState } from 'react';
import { AlertTriangle, Lock, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import {
  SYSTEM_IGNORED_FOLDERS,
  useSettingsStore,
  type ExportFileFormat,
  type NewFileExtension,
  type TreeSortMode,
} from '../../../stores/useSettingsStore';
import { useWorkspaceStore } from '../../../stores/useWorkspaceStore';
import { useUIStore } from '../../../stores/useUIStore';
import { useToastStore } from '../../../stores/useToastStore';
import { getExpiredTrashItems } from '../../../core/filesystem/TrashManager';
import {
  SettingNumberInput,
  SettingRow,
  SettingSelect,
  SettingToggle,
  SettingsGroupCard,
  SettingsSectionHeader,
} from '../SettingsControls';

const RETENTION_PRESETS = [
  { label: '7 days', value: 7 },
  { label: '14 days', value: 14 },
  { label: '30 days', value: 30 },
  { label: '90 days', value: 90 },
  { label: 'Never (0)', value: 0 },
];

export const FilesAndTrashSettingsSection: React.FC = () => {
  const files = useSettingsStore((s) => s.files);
  const updateSection = useSettingsStore((s) => s.updateSection);
  const resetSection = useSettingsStore((s) => s.resetSection);

  const rootFolder = useWorkspaceStore((s) => s.rootFolder);
  const trashItems = useWorkspaceStore((s) => s.trashItems);
  const purgeExpiredTrashNow = useWorkspaceStore((s) => s.purgeExpiredTrashNow);
  const restoreExpiredTrashItems = useWorkspaceStore((s) => s.restoreExpiredTrashItems);
  const refreshWorkspace = useWorkspaceStore((s) => s.refreshWorkspace);
  const setTrashModalOpen = useUIStore((s) => s.setTrashModalOpen);
  const addToast = useToastStore((s) => s.addToast);

  const [newIgnoreFolder, setNewIgnoreFolder] = useState('');
  const [confirmPurgeExpired, setConfirmPurgeExpired] = useState(false);
  const [trashActionBusy, setTrashActionBusy] = useState(false);

  const expiredItems = useMemo(
    () => getExpiredTrashItems(trashItems, files.trashRetentionDays),
    [trashItems, files.trashRetentionDays],
  );

  const handlePurgeExpired = async () => {
    setTrashActionBusy(true);
    try {
      const purgedCount = await purgeExpiredTrashNow();
      setConfirmPurgeExpired(false);
      addToast(
        purgedCount > 0
          ? `Permanently purged ${purgedCount} expired item(s) from Trash.`
          : 'No expired items needed purging.',
        { type: 'info' },
      );
    } catch (err: any) {
      addToast(err?.message || 'Failed to purge expired items.', { type: 'error' });
    } finally {
      setTrashActionBusy(false);
    }
  };

  const handleRestoreExpired = async () => {
    setTrashActionBusy(true);
    try {
      const res = await restoreExpiredTrashItems();
      setConfirmPurgeExpired(false);
      if (res.failed > 0) {
        addToast(`Restored ${res.restored} item(s); ${res.failed} could not be restored.`, {
          type: 'warning',
        });
      } else {
        addToast(`Restored ${res.restored} expired item(s) back to workspace.`, {
          type: 'success',
        });
      }
    } catch (err: any) {
      addToast(err?.message || 'Failed to restore expired items.', { type: 'error' });
    } finally {
      setTrashActionBusy(false);
    }
  };

  const handleAddIgnoredFolder = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newIgnoreFolder.trim();
    if (!trimmed) return;
    if ((SYSTEM_IGNORED_FOLDERS as readonly string[]).includes(trimmed)) {
      addToast(`"${trimmed}" is already ignored as a system folder.`, { type: 'info' });
      setNewIgnoreFolder('');
      return;
    }
    if (!files.ignoredFolders.includes(trimmed)) {
      updateSection('files', { ignoredFolders: [...files.ignoredFolders, trimmed] });
      if (rootFolder) {
        void refreshWorkspace();
      }
    }
    setNewIgnoreFolder('');
  };

  const handleRemoveIgnoredFolder = (name: string) => {
    updateSection('files', {
      ignoredFolders: files.ignoredFolders.filter((f) => f !== name),
    });
    if (rootFolder) {
      void refreshWorkspace();
    }
  };

  return (
    <div data-testid="files-settings-section" className="flex flex-col gap-5">
      <SettingsSectionHeader
        title="Files, Autosave & Trash"
        description="Configure .trash retention policy, autosave intervals, sidebar behavior, and excluded directories."
        onReset={() => {
          resetSection('files');
          addToast('File & Trash settings reset to defaults', { type: 'info' });
        }}
        resetTestId="reset-files-settings-btn"
      />

      {/* Trash Retention Card */}
      <SettingsGroupCard
        title="Workspace Trash (.trash) Retention"
        description="Control how long deleted files and folders remain recoverable inside .trash. Lowering this timer never deletes items automatically without your confirmation."
      >
        <div className="py-2 flex flex-col gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <label
                htmlFor="setting-trash-retention-days"
                className="text-xs font-semibold text-[var(--text-primary)] block"
              >
                Trash Retention Timer (Days)
              </label>
              <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                Days before trashed items expire (1–365 days, or 0 to never auto-expire).
              </p>
            </div>
            <SettingNumberInput
              id="setting-trash-retention-days"
              testId="input-trash-retention-days"
              ariaLabel="Trash Retention Timer Days"
              value={files.trashRetentionDays}
              min={0}
              max={365}
              step={1}
              unit={files.trashRetentionDays === 0 ? 'never' : 'days'}
              onChange={(val) => {
                setConfirmPurgeExpired(false);
                updateSection('files', { trashRetentionDays: val });
              }}
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {RETENTION_PRESETS.map((preset) => (
              <button
                key={preset.value}
                type="button"
                data-testid={`trash-retention-preset-${preset.value}`}
                onClick={() => {
                  setConfirmPurgeExpired(false);
                  updateSection('files', { trashRetentionDays: preset.value });
                }}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors cursor-pointer ${
                  files.trashRetentionDays === preset.value
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-subtle)] text-[var(--accent-text)] font-semibold'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          {expiredItems.length > 0 && (
            <div
              data-testid="settings-trash-expired-banner"
              className="mt-1 rounded-lg border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-3 flex flex-col gap-2 text-xs"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[var(--status-warning)] font-medium">
                  <AlertTriangle size={14} className="shrink-0" />
                  <span>
                    {expiredItems.length}{' '}
                    {expiredItems.length === 1 ? 'item in Trash exceeds' : 'items in Trash exceed'}{' '}
                    {files.trashRetentionDays}-day retention.
                  </span>
                </div>
                {!confirmPurgeExpired && (
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={trashActionBusy}
                      onClick={() => void handleRestoreExpired()}
                      data-testid="settings-restore-expired-btn"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-medium bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-subtle)] hover:bg-[var(--accent-subtle)] cursor-pointer"
                    >
                      <RotateCcw size={11} />
                      <span>Restore Expired</span>
                    </button>
                    <button
                      type="button"
                      disabled={trashActionBusy}
                      onClick={() => setConfirmPurgeExpired(true)}
                      data-testid="settings-purge-expired-btn"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold bg-[var(--status-error)] text-white hover:opacity-90 cursor-pointer"
                    >
                      <Trash2 size={11} />
                      <span>Purge Expired Now</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setTrashModalOpen(true)}
                      className="px-2 py-1 rounded text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline cursor-pointer"
                    >
                      Open Trash
                    </button>
                  </div>
                )}
              </div>

              {confirmPurgeExpired && (
                <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--status-warning-border)]/50">
                  <span className="text-[11px] text-[var(--status-error)] font-medium">
                    Confirm permanently deleting {expiredItems.length} expired item(s)?
                  </span>
                  <button
                    type="button"
                    disabled={trashActionBusy}
                    onClick={() => void handlePurgeExpired()}
                    data-testid="settings-confirm-purge-expired-btn"
                    className="px-2.5 py-1 rounded bg-[var(--status-error)] text-white text-[11px] font-semibold cursor-pointer"
                  >
                    Confirm Purge
                  </button>
                  <button
                    type="button"
                    disabled={trashActionBusy}
                    onClick={() => setConfirmPurgeExpired(false)}
                    className="px-2 py-1 rounded text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        <SettingRow
          label="Expiring-Soon Highlight Window"
          description="Show an amber warning badge when a trashed item is within this many days of expiration (1–14)."
          htmlFor="setting-trash-warning-days"
        >
          <SettingNumberInput
            id="setting-trash-warning-days"
            testId="input-trash-warning-days"
            ariaLabel="Expiring Soon Warning Days"
            value={files.trashWarningDays}
            min={1}
            max={14}
            step={1}
            unit="days"
            onChange={(val) => updateSection('files', { trashWarningDays: val })}
          />
        </SettingRow>
      </SettingsGroupCard>

      {/* Autosave & Drafts */}
      <SettingsGroupCard title="Autosave & Crash Recovery Drafts">
        <SettingRow
          label="Enable Disk Autosave"
          description="Automatically write dirty documents back to disk after pausing typing. Recovery drafts are always saved locally."
          htmlFor="setting-autosave-enabled"
        >
          <SettingToggle
            id="setting-autosave-enabled"
            testId="toggle-autosave-enabled"
            ariaLabel="Enable Disk Autosave"
            checked={files.autoSaveEnabled}
            onChange={(checked) => updateSection('files', { autoSaveEnabled: checked })}
          />
        </SettingRow>

        <SettingRow
          label="Autosave Delay"
          description="Idle delay after typing before saving to disk (300–10,000 ms)."
          htmlFor="setting-autosave-delay"
        >
          <SettingNumberInput
            id="setting-autosave-delay"
            testId="input-autosave-delay"
            ariaLabel="Autosave Delay"
            value={files.autoSaveDelayMs}
            min={300}
            max={10000}
            step={100}
            unit="ms"
            disabled={!files.autoSaveEnabled}
            onChange={(val) => updateSection('files', { autoSaveDelayMs: val })}
          />
        </SettingRow>

        <SettingRow
          label="Recovery Draft Interval"
          description="Delay before persisting an IndexedDB crash-recovery snapshot (200–5,000 ms)."
          htmlFor="setting-draft-delay"
        >
          <SettingNumberInput
            id="setting-draft-delay"
            testId="input-draft-delay"
            ariaLabel="Recovery Draft Interval"
            value={files.draftSaveDelayMs}
            min={200}
            max={5000}
            step={100}
            unit="ms"
            onChange={(val) => updateSection('files', { draftSaveDelayMs: val })}
          />
        </SettingRow>
      </SettingsGroupCard>

      {/* File Creation, Exports & Sidebar */}
      <SettingsGroupCard title="File Defaults & Sidebar Explorer">
        <SettingRow
          label="Default New File Extension"
          description="Automatically appended when creating a sidebar file without an extension."
          htmlFor="setting-default-new-ext"
        >
          <SettingSelect<NewFileExtension>
            id="setting-default-new-ext"
            testId="select-default-new-ext"
            ariaLabel="Default New File Extension"
            value={files.defaultNewFileExtension}
            options={[
              { value: '.md', label: 'Markdown (.md)' },
              { value: '.txt', label: 'Plain Text (.txt)' },
              { value: '.html', label: 'HTML (.html)' },
              { value: '.rtf', label: 'Rich Text (.rtf)' },
              { value: '.docx', label: 'Word Document (.docx)' },
            ]}
            onChange={(val) => updateSection('files', { defaultNewFileExtension: val })}
          />
        </SettingRow>

        <SettingRow
          label="Default Export Format"
          description="Pre-selected format when opening the Export modal."
          htmlFor="setting-default-export-fmt"
        >
          <SettingSelect<ExportFileFormat>
            id="setting-default-export-fmt"
            testId="select-default-export-fmt"
            ariaLabel="Default Export Format"
            value={files.defaultExportFormat}
            options={[
              { value: 'docx', label: 'Word (.docx)' },
              { value: 'md', label: 'Markdown (.md)' },
              { value: 'rtf', label: 'Rich Text (.rtf)' },
              { value: 'html', label: 'HTML (.html)' },
              { value: 'txt', label: 'Plain Text (.txt)' },
            ]}
            onChange={(val) => updateSection('files', { defaultExportFormat: val })}
          />
        </SettingRow>

        <SettingRow
          label="Create Starter File on New Project"
          description="Pre-check starter file creation when creating a new project folder."
          htmlFor="setting-create-starter"
        >
          <SettingToggle
            id="setting-create-starter"
            testId="toggle-create-starter"
            ariaLabel="Create Starter File on New Project"
            checked={files.createStarterFileByDefault}
            onChange={(checked) =>
              updateSection('files', { createStarterFileByDefault: checked })
            }
          />
        </SettingRow>

        <SettingRow
          label="Starter File Name"
          description="Filename created inside newly initialized projects."
          htmlFor="setting-starter-filename"
        >
          <input
            id="setting-starter-filename"
            data-testid="input-starter-filename"
            type="text"
            value={files.starterFileName}
            onChange={(e) => updateSection('files', { starterFileName: e.target.value })}
            className="w-44 h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 text-xs font-mono text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
          />
        </SettingRow>

        <SettingRow
          label="Confirm Before Moving File to Trash"
          description="Prompt for confirmation before moving clean files from Sidebar to .trash."
          htmlFor="setting-confirm-trash-file"
        >
          <SettingToggle
            id="setting-confirm-trash-file"
            testId="toggle-confirm-trash-file"
            ariaLabel="Confirm Before Moving File to Trash"
            checked={files.confirmBeforeTrashFile}
            onChange={(checked) => updateSection('files', { confirmBeforeTrashFile: checked })}
          />
        </SettingRow>

        <SettingRow
          label="Confirm Before Moving Folder to Trash"
          description="Prompt for confirmation before moving an entire folder to .trash."
          htmlFor="setting-confirm-trash-folder"
        >
          <SettingToggle
            id="setting-confirm-trash-folder"
            testId="toggle-confirm-trash-folder"
            ariaLabel="Confirm Before Moving Folder to Trash"
            checked={files.confirmBeforeTrashFolder}
            onChange={(checked) => updateSection('files', { confirmBeforeTrashFolder: checked })}
          />
        </SettingRow>

        <SettingRow
          label="Default Explorer Sort Order"
          description="Initial file tree sort order when opening the workspace sidebar."
          htmlFor="setting-default-sort"
        >
          <SettingSelect<TreeSortMode>
            id="setting-default-sort"
            testId="select-default-sort"
            ariaLabel="Default Explorer Sort Order"
            value={files.defaultSortMode}
            options={[
              { value: 'nameAsc', label: 'Name (A–Z)' },
              { value: 'nameDesc', label: 'Name (Z–A)' },
              { value: 'type', label: 'File Type' },
            ]}
            onChange={(val) => updateSection('files', { defaultSortMode: val })}
          />
        </SettingRow>

        <SettingRow
          label="Drag Folder Auto-Expand Delay"
          description="Hover duration while dragging over a collapsed folder before expanding it (200–1,500 ms)."
          htmlFor="setting-folder-expand-delay"
        >
          <SettingNumberInput
            id="setting-folder-expand-delay"
            testId="input-folder-expand-delay"
            ariaLabel="Drag Folder Auto-Expand Delay"
            value={files.folderAutoExpandDelayMs}
            min={200}
            max={1500}
            step={50}
            unit="ms"
            onChange={(val) => updateSection('files', { folderAutoExpandDelayMs: val })}
          />
        </SettingRow>

        <SettingRow
          label="Drag Activation Distance"
          description="Pointer travel threshold before a click becomes a drag operation (3–16 px)."
          htmlFor="setting-drag-threshold"
        >
          <SettingNumberInput
            id="setting-drag-threshold"
            testId="input-drag-threshold"
            ariaLabel="Drag Activation Distance"
            value={files.dragThresholdPx}
            min={3}
            max={16}
            step={1}
            unit="px"
            onChange={(val) => updateSection('files', { dragThresholdPx: val })}
          />
        </SettingRow>
      </SettingsGroupCard>

      {/* Ignored Folders */}
      <SettingsGroupCard
        title="Excluded Explorer Folders"
        description="System folders are always protected from explorer scanning. Add custom folder names below to hide them."
      >
        <div className="py-1 flex flex-wrap gap-1.5">
          {SYSTEM_IGNORED_FOLDERS.map((sysFolder) => (
            <span
              key={sysFolder}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-mono bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-muted)]"
              title="System-protected folder (cannot be unhidden)"
            >
              <Lock size={10} />
              {sysFolder}
            </span>
          ))}
          {files.ignoredFolders.map((folder) => (
            <span
              key={folder}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-mono bg-[var(--accent-subtle)] border border-[var(--accent-primary)]/30 text-[var(--accent-text)]"
            >
              {folder}
              <button
                type="button"
                aria-label={`Remove ignored folder ${folder}`}
                onClick={() => handleRemoveIgnoredFolder(folder)}
                className="hover:text-[var(--status-error)] cursor-pointer"
              >
                <X size={11} />
              </button>
            </span>
          ))}
        </div>

        <form onSubmit={handleAddIgnoredFolder} className="pt-2 flex items-center gap-2">
          <input
            type="text"
            value={newIgnoreFolder}
            onChange={(e) => setNewIgnoreFolder(e.target.value)}
            placeholder="e.g. build, dist, drafts-backup"
            data-testid="input-add-ignored-folder"
            className="flex-1 h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 text-xs font-mono text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
          />
          <button
            type="submit"
            disabled={!newIgnoreFolder.trim()}
            data-testid="add-ignored-folder-btn"
            className="inline-flex items-center gap-1 h-8 px-3 rounded-lg bg-[var(--accent-primary)] text-white text-xs font-medium disabled:opacity-40 cursor-pointer"
          >
            <Plus size={12} />
            <span>Add</span>
          </button>
        </form>
      </SettingsGroupCard>
    </div>
  );
};
