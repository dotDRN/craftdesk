import React, { useEffect, useMemo, useState } from 'react';
import { Trash2, RotateCcw, Folder, FileText, X, Clock, AlertTriangle } from 'lucide-react';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { useToastStore } from '../../stores/useToastStore';
import { useSettingsStore } from '../../stores/useSettingsStore';
import {
  DAY_MS,
  computeEffectiveExpiresAt,
  formatRemainingRetention,
  getExpiredTrashItems,
} from '../../core/filesystem/TrashManager';

export interface TrashModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const TrashModal: React.FC<TrashModalProps> = ({ isOpen, onClose }) => {
  const {
    rootPath,
    rootHandle,
    trashItems,
    refreshTrash,
    restoreFromTrash,
    permanentlyDeleteTrashItem,
    emptyTrash,
    purgeExpiredTrashNow,
    restoreExpiredTrashItems,
  } = useWorkspaceStore();
  const trashRetentionDays = useSettingsStore((s) => s.files.trashRetentionDays);
  const trashWarningDays = useSettingsStore((s) => s.files.trashWarningDays);
  const addToast = useToastStore((s) => s.addToast);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmEmpty, setConfirmEmpty] = useState(false);
  const [confirmPurgeExpired, setConfirmPurgeExpired] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setConfirmEmpty(false);
      setConfirmPurgeExpired(false);
      return;
    }
    void (async () => {
      if (rootPath || rootHandle) {
        await refreshTrash();
      }
    })();
  }, [isOpen, rootPath, rootHandle, refreshTrash]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busyId) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, busyId, onClose]);

  const now = Date.now();
  const expiredItems = useMemo(
    () => getExpiredTrashItems(trashItems, trashRetentionDays, now),
    [trashItems, trashRetentionDays, now],
  );

  if (!isOpen) return null;

  const handleRestore = async (id: string) => {
    setBusyId(id);
    try {
      const res = await restoreFromTrash(id);
      addToast(
        res.renamed
          ? `Restored as "${res.restoredPath}" (name conflict resolved)`
          : `Restored "${res.restoredPath}"`,
        { type: 'success' },
      );
    } catch (err: any) {
      addToast(err?.message || 'Failed to restore item.', { type: 'error' });
    } finally {
      setBusyId(null);
    }
  };

  const handlePermanentDelete = async (id: string, name: string) => {
    setBusyId(id);
    try {
      await permanentlyDeleteTrashItem(id);
      addToast(`Permanently deleted "${name}"`, { type: 'info' });
    } catch (err: any) {
      addToast(err?.message || 'Failed to delete item permanently.', { type: 'error' });
    } finally {
      setBusyId(null);
    }
  };

  const handleEmptyTrash = async () => {
    setBusyId('__empty__');
    try {
      await emptyTrash();
      setConfirmEmpty(false);
      addToast('Trash emptied', { type: 'info' });
    } catch (err: any) {
      addToast(err?.message || 'Failed to empty Trash.', { type: 'error' });
    } finally {
      setBusyId(null);
    }
  };

  const handlePurgeExpired = async () => {
    setBusyId('__purge_expired__');
    try {
      const count = await purgeExpiredTrashNow();
      setConfirmPurgeExpired(false);
      addToast(
        count > 0
          ? `Permanently purged ${count} expired item(s) from Trash.`
          : 'No expired items needed purging.',
        { type: 'info' },
      );
    } catch (err: any) {
      addToast(err?.message || 'Failed to purge expired Trash items.', { type: 'error' });
    } finally {
      setBusyId(null);
    }
  };

  const handleRestoreExpired = async () => {
    setBusyId('__restore_expired__');
    try {
      const res = await restoreExpiredTrashItems();
      setConfirmPurgeExpired(false);
      if (res.failed > 0) {
        addToast(`Restored ${res.restored} item(s); ${res.failed} could not be restored.`, {
          type: 'warning',
        });
      } else {
        addToast(`Restored ${res.restored} expired item(s) to workspace.`, { type: 'success' });
      }
    } catch (err: any) {
      addToast(err?.message || 'Failed to restore expired items.', { type: 'error' });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      data-testid="trash-modal-backdrop"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg-overlay)] backdrop-blur-xs p-4"
      onClick={() => !busyId && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="trash-modal-title"
        data-testid="trash-modal"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl rounded-xl bg-[var(--bg-surface)] text-[var(--text-primary)] p-5 shadow-2xl border border-[var(--border-subtle)] flex flex-col max-h-[82vh]"
      >
        {/* Header */}
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Trash2 size={18} className="text-[var(--accent-primary)]" />
            <h3 id="trash-modal-title" className="text-base font-semibold">
              Workspace Trash
            </h3>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
              {trashItems.length}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={Boolean(busyId)}
            aria-label="Close Trash modal"
            className="p-1 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        {/* Dynamic Retention Info Banner */}
        <div className="mb-3 flex items-center gap-2 px-3 py-2 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)]">
          <Clock size={14} className="text-[var(--accent-primary)] shrink-0" />
          {trashRetentionDays <= 0 ? (
            <span>
              Retention timer disabled: items in <code className="font-mono">.trash</code> are kept
              until manually deleted.
            </span>
          ) : (
            <span>
              Retention window:{' '}
              <strong className="text-[var(--text-primary)]">
                {trashRetentionDays} {trashRetentionDays === 1 ? 'day' : 'days'}
              </strong>{' '}
              in <code className="font-mono">.trash</code>. Expired items wait for your confirmation
              below.
            </span>
          )}
        </div>

        {/* Confirmation Banner for Expired Items (never silently auto-deleted) */}
        {expiredItems.length > 0 && (
          <div
            data-testid="trash-expired-banner"
            className="mb-3 flex flex-col gap-2 px-3 py-2.5 rounded-lg bg-[var(--status-warning-bg)] border border-[var(--status-warning-border)] text-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[var(--status-warning)] font-medium">
                <AlertTriangle size={14} className="shrink-0" />
                <span>
                  {expiredItems.length} {expiredItems.length === 1 ? 'item exceeds' : 'items exceed'}{' '}
                  your {trashRetentionDays}-day retention setting.
                </span>
              </div>
              {!confirmPurgeExpired && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={Boolean(busyId)}
                    onClick={() => void handleRestoreExpired()}
                    data-testid="trash-restore-expired-btn"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-subtle)] hover:bg-[var(--accent-subtle)] cursor-pointer"
                  >
                    <RotateCcw size={11} />
                    <span>Restore Expired</span>
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(busyId)}
                    onClick={() => setConfirmPurgeExpired(true)}
                    data-testid="trash-purge-expired-btn"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold bg-[var(--status-error)] text-white hover:opacity-90 cursor-pointer"
                  >
                    <Trash2 size={11} />
                    <span>Purge Expired Now</span>
                  </button>
                </div>
              )}
            </div>
            {confirmPurgeExpired && (
              <div className="flex items-center justify-end gap-2 pt-1 border-t border-[var(--status-warning-border)]/50">
                <span className="text-[11px] text-[var(--status-error)] font-medium">
                  Permanently delete {expiredItems.length} expired item(s)?
                </span>
                <button
                  type="button"
                  disabled={Boolean(busyId)}
                  onClick={() => void handlePurgeExpired()}
                  data-testid="trash-confirm-purge-expired-btn"
                  className="px-2.5 py-1 rounded bg-[var(--status-error)] text-white text-[11px] font-semibold cursor-pointer"
                >
                  Confirm Purge
                </button>
                <button
                  type="button"
                  disabled={Boolean(busyId)}
                  onClick={() => setConfirmPurgeExpired(false)}
                  className="px-2 py-1 rounded text-[11px] text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        )}

        {/* Items List */}
        <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-subtle)] border border-[var(--border-subtle)] rounded-lg bg-[var(--bg-canvas)]/40 min-h-[160px]">
          {trashItems.length === 0 ? (
            <div className="h-40 flex flex-col items-center justify-center text-center p-6 text-[var(--text-muted)]">
              <Trash2 size={28} className="mb-2 opacity-40" />
              <p className="text-sm font-medium text-[var(--text-secondary)]">Trash is empty</p>
              <p className="text-xs mt-1">
                {trashRetentionDays <= 0
                  ? 'Deleted files and folders stay here until removed manually.'
                  : `Deleted files and folders are retained for ${trashRetentionDays} ${
                      trashRetentionDays === 1 ? 'day' : 'days'
                    }.`}
              </p>
            </div>
          ) : (
            trashItems.map((item) => {
              const effectiveExpiresAt = computeEffectiveExpiresAt(
                item.deletedAt,
                trashRetentionDays,
              );
              const remainingLabel = formatRemainingRetention(effectiveExpiresAt, now);
              const isExpiringSoon =
                effectiveExpiresAt !== null &&
                effectiveExpiresAt - now <= trashWarningDays * DAY_MS;
              const isBusy = busyId === item.id;
              return (
                <div
                  key={item.id}
                  data-testid={`trash-item-${item.id}`}
                  className="flex items-center justify-between gap-3 px-3 py-2.5 hover:bg-[var(--accent-subtle)]/30"
                >
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    {item.kind === 'folder' ? (
                      <Folder size={15} className="text-[var(--accent-primary)] mt-0.5 shrink-0" />
                    ) : (
                      <FileText size={15} className="text-[var(--text-muted)] mt-0.5 shrink-0" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                        {item.name}
                      </div>
                      <div
                        className="text-[11px] text-[var(--text-muted)] truncate"
                        title={item.originalPath}
                      >
                        Original: {item.originalPath}
                      </div>
                      <div className="flex items-center gap-2 mt-1">
                        <span
                          data-testid={`trash-countdown-${item.id}`}
                          className={`inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded ${
                            isExpiringSoon
                              ? 'bg-[var(--status-warning-bg)] text-[var(--status-warning)] border border-[var(--status-warning-border)]'
                              : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)]'
                          }`}
                        >
                          <Clock size={10} />
                          {remainingLabel}
                        </span>
                        <span className="text-[10px] text-[var(--text-muted)]">
                          Deleted {new Date(item.deletedAt).toLocaleDateString()}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={Boolean(busyId)}
                      onClick={() => void handleRestore(item.id)}
                      data-testid={`trash-restore-${item.id}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-[var(--accent-subtle)] text-[var(--accent-text)] hover:opacity-90 disabled:opacity-50 cursor-pointer"
                      title="Restore to original location"
                    >
                      <RotateCcw size={12} />
                      <span>{isBusy ? '...' : 'Restore'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(busyId)}
                      onClick={() => void handlePermanentDelete(item.id, item.name)}
                      data-testid={`trash-delete-perm-${item.id}`}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium text-[var(--status-error)] hover:bg-[var(--status-error-bg)] border border-transparent hover:border-[var(--status-error-border)] disabled:opacity-50 cursor-pointer"
                      title="Delete permanently"
                    >
                      <Trash2 size={12} />
                      <span>Delete</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 pt-3 mt-3 border-t border-[var(--border-subtle)]">
          <div>
            {trashItems.length > 0 &&
              (confirmEmpty ? (
                <div className="flex items-center gap-2">
                  <span className="text-xs text-[var(--status-error)] flex items-center gap-1 font-medium">
                    <AlertTriangle size={13} /> Empty all {trashItems.length} items?
                  </span>
                  <button
                    type="button"
                    disabled={Boolean(busyId)}
                    onClick={() => void handleEmptyTrash()}
                    data-testid="trash-confirm-empty-btn"
                    className="px-2.5 py-1 rounded bg-[var(--status-error)] text-white text-xs font-semibold cursor-pointer"
                  >
                    Yes, Empty
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmEmpty(false)}
                    className="px-2 py-1 rounded text-xs text-[var(--text-secondary)] hover:bg-[var(--accent-subtle)] cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={Boolean(busyId)}
                  onClick={() => setConfirmEmpty(true)}
                  data-testid="trash-empty-btn"
                  className="px-3 py-1.5 rounded-md text-xs font-medium text-[var(--status-error)] hover:bg-[var(--status-error-bg)] border border-[var(--status-error-border)]/50 cursor-pointer"
                >
                  Empty Trash
                </button>
              ))}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={Boolean(busyId)}
            className="px-4 py-1.5 rounded-md text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--accent-subtle)] border border-[var(--border-subtle)] cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
