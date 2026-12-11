import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import {
  AlertTriangle,
  Brain,
  CheckCircle2,
  Database,
  FileSearch,
  FolderOpen,
  HardDrive,
  MessageSquare,
  Pin,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { isDesktopRuntime } from '../../../core/filesystem/IFileSystemAdapter';
import {
  workspaceIndexSync,
  type ProjectStorageResponse,
  type StorageOverviewResponse,
} from '../../../core/filesystem/WorkspaceIndexSync';
import {
  clearProjectDrafts,
  clearProjectLocalCache,
  inspectProjectClientStorage,
  syncFrontendAfterProjectCleanup,
  type ClientProjectStorageSnapshot,
} from '../../../core/storage/clientStorageManager';
import { readIndexableFileText, useWorkspaceStore } from '../../../stores/useWorkspaceStore';
import { useToastStore } from '../../../stores/useToastStore';
import { useUIStore } from '../../../stores/useUIStore';
import { SettingsGroupCard, SettingsSectionHeader } from '../SettingsControls';

type InspectorTab = 'conversations' | 'memories' | 'pins' | 'index' | 'client';
type MemoryFilter = 'all' | 'active' | 'conflicts' | 'archived';

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val >= 10 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

function formatRelativeDate(ms: number): string {
  if (!ms) return 'Unknown';
  const diffDays = Math.floor((Date.now() - ms) / 86_400_000);
  if (diffDays <= 0) return 'Today';
  if (diffDays === 1) return '1d ago';
  if (diffDays < 30) return `${diffDays}d ago`;
  return new Date(ms).toLocaleDateString();
}

export const DataStorageSettingsSection: React.FC = () => {
  const addToast = useToastStore((s) => s.addToast);
  const setSettingsTab = useUIStore((s) => s.setSettingsTab);
  const rootFolder = useWorkspaceStore((s) => s.rootFolder);

  const [overview, setOverview] = useState<StorageOverviewResponse | null>(null);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(
    () => workspaceIndexSync.getCurrentProjectId(),
  );
  const [projectStorage, setProjectStorage] = useState<ProjectStorageResponse | null>(null);
  const [clientStorage, setClientStorage] = useState<ClientProjectStorageSnapshot | null>(null);
  const [appDataDir, setAppDataDir] = useState<string | null>(null);

  const [loadingOverview, setLoadingOverview] = useState(false);
  const [loadingProject, setLoadingProject] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('conversations');
  const [memoryFilter, setMemoryFilter] = useState<MemoryFilter>('all');
  const [confirmAction, setConfirmAction] = useState<string | null>(null);

  const desktopRuntime = isDesktopRuntime();

  const loadOverview = useCallback(async () => {
    setLoadingOverview(true);
    setErrorMsg(null);
    try {
      const ov = await workspaceIndexSync.getStorageOverview();
      setOverview(ov);
      setSelectedProjectId((prev) => {
        if (prev && ov.projects.some((p) => p.id === prev)) return prev;
        const activeId = workspaceIndexSync.getCurrentProjectId();
        if (activeId && ov.projects.some((p) => p.id === activeId)) return activeId;
        return ov.projects[0]?.id ?? null;
      });
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to reach backend storage service.');
    } finally {
      setLoadingOverview(false);
    }
  }, []);

  const loadSelectedProject = useCallback(async (projectId: string | null) => {
    if (!projectId) {
      setProjectStorage(null);
      setClientStorage(null);
      return;
    }
    setLoadingProject(true);
    try {
      const [projRes, clientRes] = await Promise.all([
        workspaceIndexSync.getProjectStorage(projectId),
        inspectProjectClientStorage(projectId),
      ]);
      setProjectStorage(projRes);
      setClientStorage(clientRes);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to inspect project storage.');
    } finally {
      setLoadingProject(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
    if (desktopRuntime) {
      invoke<string>('get_app_data_dir')
        .then((dir) => setAppDataDir(dir))
        .catch(() => {});
    }
  }, [desktopRuntime, loadOverview]);

  useEffect(() => {
    void loadSelectedProject(selectedProjectId);
  }, [selectedProjectId, loadSelectedProject]);

  const refreshAll = async () => {
    await loadOverview();
    if (selectedProjectId) {
      await loadSelectedProject(selectedProjectId);
    }
  };

  const handleOpenAppDataFolder = async () => {
    try {
      await invoke('open_app_data_dir');
    } catch (err: any) {
      addToast(err?.message || 'Could not open AppData folder.', { type: 'error' });
    }
  };

  const handleCompactDatabase = async () => {
    setBusyAction('compact');
    try {
      const res = await workspaceIndexSync.compactDatabase();
      if (res.skipped_in_memory) {
        addToast('Database FTS5 indexes optimized.', { type: 'info' });
      } else {
        addToast(
          `Database compacted (${formatBytes(res.reclaimed_bytes)} reclaimed; size now ${formatBytes(res.bytes_after)}).`,
          { type: 'success' },
        );
      }
      await refreshAll();
    } catch (err: any) {
      addToast(err?.message || 'Database compaction failed.', { type: 'error' });
    } finally {
      setBusyAction(null);
    }
  };

  const handlePruneUsageLogs = async () => {
    setBusyAction('usage-logs');
    setConfirmAction(null);
    try {
      const res = await workspaceIndexSync.pruneUsageLogs();
      addToast(`Cleared ${res.deleted_count} AI usage log entries.`, { type: 'info' });
      await loadOverview();
    } catch (err: any) {
      addToast(err?.message || 'Failed to prune usage logs.', { type: 'error' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleClearTargets = async (
    targets: string[],
    toastLabel: string,
    options?: { rebuildActiveIndex?: boolean },
  ) => {
    if (!selectedProjectId) return;
    setBusyAction(targets.join(','));
    setConfirmAction(null);
    try {
      await workspaceIndexSync.clearProjectStorage(selectedProjectId, targets);
      await syncFrontendAfterProjectCleanup(selectedProjectId, targets);

      if (
        options?.rebuildActiveIndex &&
        rootFolder &&
        workspaceIndexSync.getCurrentProjectId() === selectedProjectId
      ) {
        await workspaceIndexSync.syncWorkspaceTree(
          selectedProjectId,
          rootFolder,
          readIndexableFileText,
        );
      }

      addToast(toastLabel, { type: 'success' });
      await refreshAll();
    } catch (err: any) {
      addToast(err?.message || 'Cleanup action failed.', { type: 'error' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleWipeProject = async () => {
    if (!selectedProjectId) return;
    const targetId = selectedProjectId;
    setBusyAction('wipe-project');
    setConfirmAction(null);
    try {
      await workspaceIndexSync.deleteProject(targetId);
      await syncFrontendAfterProjectCleanup(targetId, ['project_wipe']);
      addToast(
        'Project app data wiped (manuscript files on disk were left untouched).',
        { type: 'info' },
      );
      setSelectedProjectId(null);
      await loadOverview();
    } catch (err: any) {
      addToast(err?.message || 'Failed to wipe project data.', { type: 'error' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteConversation = async (convId: string) => {
    if (!selectedProjectId) return;
    setBusyAction(`conv-${convId}`);
    try {
      await workspaceIndexSync.deleteConversation(convId, selectedProjectId);
      await syncFrontendAfterProjectCleanup(selectedProjectId, ['old_conversations']);
      addToast('Conversation deleted.', { type: 'info' });
      await refreshAll();
    } catch (err: any) {
      addToast(err?.message || 'Failed to delete conversation.', { type: 'error' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleResetSummary = async (convId: string) => {
    if (!selectedProjectId) return;
    setBusyAction(`summary-${convId}`);
    try {
      await workspaceIndexSync.resetConversationSummary(convId, selectedProjectId);
      addToast('Rolling summary cleared; recent messages remain intact.', { type: 'info' });
      await loadSelectedProject(selectedProjectId);
    } catch (err: any) {
      addToast(err?.message || 'Failed to reset rolling summary.', { type: 'error' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleMemoryPriority = async (
    memId: string,
    currentPriority: string,
  ) => {
    if (!selectedProjectId) return;
    const nextPriority = currentPriority === 'always_on' ? 'retrievable' : 'always_on';
    setBusyAction(`mem-prio-${memId}`);
    try {
      await workspaceIndexSync.updateMemory(selectedProjectId, memId, {
        priority: nextPriority,
      });
      await loadSelectedProject(selectedProjectId);
    } catch (err: any) {
      addToast(err?.message || 'Failed to update memory priority.', { type: 'error' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteMemory = async (memId: string) => {
    if (!selectedProjectId) return;
    setBusyAction(`mem-del-${memId}`);
    try {
      await workspaceIndexSync.deleteMemory(selectedProjectId, memId);
      addToast('Memory deleted.', { type: 'info' });
      await refreshAll();
    } catch (err: any) {
      addToast(err?.message || 'Failed to delete memory.', { type: 'error' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeletePin = async (relativePath: string) => {
    if (!selectedProjectId) return;
    setBusyAction(`pin-${relativePath}`);
    try {
      await workspaceIndexSync.deletePin(selectedProjectId, relativePath);
      await syncFrontendAfterProjectCleanup(selectedProjectId, ['pins_orphaned']);
      addToast(`Unpinned "${relativePath}".`, { type: 'info' });
      await refreshAll();
    } catch (err: any) {
      addToast(err?.message || 'Failed to unpin item.', { type: 'error' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteIndexedDoc = async (relativePath: string) => {
    if (!selectedProjectId) return;
    setBusyAction(`doc-${relativePath}`);
    try {
      await workspaceIndexSync.deleteDocument(selectedProjectId, relativePath);
      addToast(`Removed "${relativePath}" from search index.`, { type: 'info' });
      await refreshAll();
    } catch (err: any) {
      addToast(err?.message || 'Failed to remove indexed document.', { type: 'error' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleClearClientDrafts = async () => {
    if (!selectedProjectId) return;
    setBusyAction('client-drafts');
    try {
      const removed = await clearProjectDrafts(selectedProjectId);
      addToast(`Cleared ${removed} local recovery draft(s).`, { type: 'info' });
      await loadSelectedProject(selectedProjectId);
    } finally {
      setBusyAction(null);
    }
  };

  const handleClearClientCache = async () => {
    if (!selectedProjectId) return;
    setBusyAction('client-cache');
    try {
      clearProjectLocalCache(selectedProjectId);
      addToast('Cleared project local cache & AI permission overrides.', { type: 'info' });
      await loadSelectedProject(selectedProjectId);
    } finally {
      setBusyAction(null);
    }
  };

  const filteredMemories = useMemo(() => {
    const all = projectStorage?.memories || [];
    if (memoryFilter === 'active') return all.filter((m) => m.status === 'active');
    if (memoryFilter === 'conflicts')
      return all.filter((m) => m.status === 'active' && m.conflict_with_ids.length > 0);
    if (memoryFilter === 'archived') return all.filter((m) => m.status !== 'active');
    return all;
  }, [projectStorage?.memories, memoryFilter]);

  const activeProjectId = workspaceIndexSync.getCurrentProjectId();
  const isCurrentWorkspace = Boolean(
    selectedProjectId && activeProjectId && selectedProjectId === activeProjectId && rootFolder,
  );
  const health = projectStorage?.summary.context_health;

  return (
    <div data-testid="storage-settings-section" className="flex flex-col gap-5">
      <SettingsSectionHeader
        title="Data & Storage"
        description="Inspect and control all on-device app data, AI context, search indexes, and local caches."
      />

      {/* Safe Separation Reassurance Banner */}
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 text-xs text-[var(--text-secondary)]">
          <ShieldCheck size={16} className="text-[var(--accent-primary)] shrink-0 mt-0.5" />
          <span>
            All conversations, memories, embeddings, and caches stay locally on your device.
            Clearing app data here <strong className="text-[var(--text-primary)]">never deletes your manuscript files on disk</strong>.
          </span>
        </div>
        <button
          type="button"
          onClick={() => setSettingsTab('files')}
          className="text-xs font-medium text-[var(--accent-text)] hover:underline shrink-0 cursor-pointer text-left sm:text-right"
        >
          Manage File Trash →
        </button>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-lg border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-3 py-2 text-xs text-[var(--status-error)]"
        >
          {errorMsg}
        </div>
      )}

      {/* Device Database & AppData Overview */}
      <SettingsGroupCard
        title="On-Device Database & AppData"
        description="SQLite database stored inside your OS application data directory."
      >
        <div className="flex flex-col gap-3 py-1">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2">
              <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                Database Size
              </div>
              <div
                data-testid="storage-db-total-size"
                className="text-sm font-bold text-[var(--text-primary)] mt-0.5"
              >
                {overview ? formatBytes(overview.database.total_bytes) : loadingOverview ? '…' : '—'}
              </div>
            </div>
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2">
              <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                Projects
              </div>
              <div className="text-sm font-bold text-[var(--text-primary)] mt-0.5">
                {overview ? overview.global_counts.projects : '—'}
              </div>
            </div>
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2">
              <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                Chats / Memories
              </div>
              <div className="text-sm font-bold text-[var(--text-primary)] mt-0.5">
                {overview
                  ? `${overview.global_counts.conversations} / ${overview.global_counts.memories}`
                  : '—'}
              </div>
            </div>
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2">
              <div className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                AI Usage Logs
              </div>
              <div className="text-sm font-bold text-[var(--text-primary)] mt-0.5">
                {overview ? overview.global_counts.usage_logs : '—'}
              </div>
            </div>
          </div>

          {appDataDir && (
            <div className="text-[11px] text-[var(--text-muted)] flex items-center gap-1.5 break-all">
              <HardDrive size={12} className="shrink-0" />
              <span>AppData folder: {appDataDir}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            {desktopRuntime && (
              <button
                type="button"
                onClick={() => void handleOpenAppDataFolder()}
                data-testid="open-appdata-folder-btn"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] cursor-pointer"
              >
                <FolderOpen size={13} />
                <span>Open Data Folder</span>
              </button>
            )}

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleCompactDatabase()}
              data-testid="compact-database-btn"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] cursor-pointer disabled:opacity-50"
            >
              <RefreshCw size={13} className={busyAction === 'compact' ? 'animate-spin' : ''} />
              <span>Compact Database (VACUUM)</span>
            </button>

            {confirmAction === 'prune-logs' ? (
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handlePruneUsageLogs()}
                  data-testid="confirm-prune-usage-logs-btn"
                  className="px-2.5 py-1.5 rounded-lg bg-[var(--status-error)] text-white text-xs font-semibold cursor-pointer"
                >
                  Confirm Clear Usage Logs
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmAction(null)}
                  className="px-2 py-1.5 rounded-lg text-xs text-[var(--text-secondary)] cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={busyAction !== null || (overview?.global_counts.usage_logs ?? 0) === 0}
                onClick={() => setConfirmAction('prune-logs')}
                data-testid="prune-usage-logs-btn"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
              >
                <Trash2 size={13} />
                <span>Clear Usage Logs</span>
              </button>
            )}
          </div>
        </div>
      </SettingsGroupCard>

      {/* Project Selector & Context Health */}
      <SettingsGroupCard
        title="Project Data & Context Health"
        description="Select any stored project (including disconnected folders) to inspect context bloat or wipe stored AI state."
      >
        <div className="flex flex-col gap-3 py-1">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
            <label
              htmlFor="storage-project-select"
              className="text-xs font-semibold text-[var(--text-primary)] shrink-0"
            >
              Inspected Project:
            </label>
            <select
              id="storage-project-select"
              data-testid="storage-project-select"
              value={selectedProjectId ?? ''}
              onChange={(e) => setSelectedProjectId(e.target.value || null)}
              className="flex-1 h-8 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs text-[var(--text-primary)]"
            >
              {!overview || overview.projects.length === 0 ? (
                <option value="">No projects stored in database</option>
              ) : (
                overview.projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.id === activeProjectId ? ' (Active)' : ''} — {formatBytes(p.estimated_bytes)}
                  </option>
                ))
              )}
            </select>
          </div>

          {loadingProject && !projectStorage && (
            <div className="text-xs text-[var(--text-muted)] py-2">Loading project data…</div>
          )}

          {projectStorage && (
            <>
              <div className="text-[11px] text-[var(--text-muted)]">
                Workspace path:{' '}
                <span className="text-[var(--text-secondary)]">
                  {projectStorage.project.workspace_path || 'Local / Browser workspace'}
                </span>{' '}
                · Stored footprint:{' '}
                <strong className="text-[var(--text-primary)]">
                  {formatBytes(
                    projectStorage.summary.total_estimated_bytes +
                      (clientStorage?.draftsBytes ?? 0) +
                      (clientStorage?.totalLocalCacheBytes ?? 0),
                  )}
                </strong>
              </div>

              {/* Context Health Diagnostics */}
              {health && (
                <div
                  data-testid="context-health-banner"
                  className={`rounded-lg border px-3 py-2.5 flex flex-col gap-2 ${
                    health.status === 'healthy'
                      ? 'border-[var(--border-subtle)] bg-[var(--bg-canvas)]'
                      : 'border-amber-500/40 bg-amber-500/5'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold">
                      {health.status === 'healthy' ? (
                        <CheckCircle2 size={14} className="text-emerald-500" />
                      ) : (
                        <AlertTriangle size={14} className="text-amber-500" />
                      )}
                      <span>
                        Context Health:{' '}
                        {health.status === 'healthy'
                          ? 'Healthy'
                          : health.status === 'attention'
                            ? 'Attention Recommended'
                            : 'Bloated — Cleanup Recommended'}
                      </span>
                    </div>
                    <span className="text-[11px] text-[var(--text-muted)]">
                      Pins: {projectStorage.summary.pins_context_percent}% of{' '}
                      {projectStorage.summary.context_window.toLocaleString()} tok window
                    </span>
                  </div>

                  {health.warnings.length > 0 && (
                    <div className="flex flex-col gap-1.5">
                      {health.warnings.map((w) => (
                        <div
                          key={w.code}
                          className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[11px]"
                        >
                          <div>
                            <div className="font-semibold text-[var(--text-primary)]">
                              {w.title}
                            </div>
                            <div className="text-[var(--text-muted)]">{w.detail}</div>
                          </div>
                          {w.action === 'pins_orphaned' && (
                            <button
                              type="button"
                              onClick={() =>
                                void handleClearTargets(
                                  ['pins_orphaned'],
                                  'Orphaned pins removed.',
                                )
                              }
                              className="px-2 py-1 rounded bg-[var(--accent-subtle)] text-[var(--accent-text)] font-medium shrink-0 cursor-pointer"
                            >
                              Clean Orphans
                            </button>
                          )}
                          {w.action === 'old_conversations' && (
                            <button
                              type="button"
                              onClick={() =>
                                void handleClearTargets(
                                  ['old_conversations'],
                                  'Conversations older than 30 days cleared.',
                                )
                              }
                              className="px-2 py-1 rounded bg-[var(--accent-subtle)] text-[var(--accent-text)] font-medium shrink-0 cursor-pointer"
                            >
                              Purge &gt;30d
                            </button>
                          )}
                          {w.action === 'memories_superseded' && (
                            <button
                              type="button"
                              onClick={() =>
                                void handleClearTargets(
                                  ['memories_superseded'],
                                  'Archived memory history cleared.',
                                )
                              }
                              className="px-2 py-1 rounded bg-[var(--accent-subtle)] text-[var(--accent-text)] font-medium shrink-0 cursor-pointer"
                            >
                              Purge Archived
                            </button>
                          )}
                          {w.action === 'inspect_memories' && (
                            <button
                              type="button"
                              onClick={() => {
                                setInspectorTab('memories');
                                setMemoryFilter('conflicts');
                              }}
                              className="px-2 py-1 rounded bg-[var(--accent-subtle)] text-[var(--accent-text)] font-medium shrink-0 cursor-pointer"
                            >
                              Review Conflicts
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Quick Hygiene & Wipe Actions */}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {confirmAction === 'refresh-brain' ? (
                  <div className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1">
                    <span className="text-[11px] font-medium">
                      Clear all chats, memories &amp; pins (keep document index)?
                    </span>
                    <button
                      type="button"
                      data-testid="confirm-refresh-ai-brain-btn"
                      onClick={() =>
                        void handleClearTargets(
                          ['refresh_ai_brain'],
                          'AI Brain refreshed (chats, memories, and pins cleared).',
                        )
                      }
                      className="px-2 py-1 rounded bg-amber-600 text-white text-[11px] font-semibold cursor-pointer"
                    >
                      Confirm
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmAction(null)}
                      className="px-1.5 py-1 text-[11px] text-[var(--text-secondary)] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => setConfirmAction('refresh-brain')}
                    data-testid="refresh-ai-brain-btn"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] cursor-pointer disabled:opacity-50"
                  >
                    <Sparkles size={13} />
                    <span>Refresh AI Brain</span>
                  </button>
                )}

                {confirmAction === 'rebuild-index' ? (
                  <div className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1">
                    <span className="text-[11px] font-medium">
                      {isCurrentWorkspace
                        ? 'Clear index & re-index open workspace?'
                        : 'Clear stored search index for this project?'}
                    </span>
                    <button
                      type="button"
                      data-testid="confirm-rebuild-index-btn"
                      onClick={() =>
                        void handleClearTargets(
                          ['search_index'],
                          isCurrentWorkspace
                            ? 'Search index cleared and re-indexed from disk.'
                            : 'Search index cleared.',
                          { rebuildActiveIndex: isCurrentWorkspace },
                        )
                      }
                      className="px-2 py-1 rounded bg-[var(--accent-primary)] text-white text-[11px] font-semibold cursor-pointer"
                    >
                      Confirm
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmAction(null)}
                      className="px-1.5 py-1 text-[11px] text-[var(--text-secondary)] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => setConfirmAction('rebuild-index')}
                    data-testid="rebuild-search-index-btn"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] cursor-pointer disabled:opacity-50"
                  >
                    <RotateCcw size={13} />
                    <span>{isCurrentWorkspace ? 'Rebuild Search Index' : 'Clear Search Index'}</span>
                  </button>
                )}

                {confirmAction === 'wipe-project' ? (
                  <div className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-2.5 py-1">
                    <span className="text-[11px] font-medium text-[var(--status-error)]">
                      Wipe ALL app data for this project?
                    </span>
                    <button
                      type="button"
                      data-testid="confirm-wipe-project-btn"
                      onClick={() => void handleWipeProject()}
                      className="px-2 py-1 rounded bg-[var(--status-error)] text-white text-[11px] font-semibold cursor-pointer"
                    >
                      Yes, Wipe Project Data
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmAction(null)}
                      className="px-1.5 py-1 text-[11px] text-[var(--text-secondary)] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => setConfirmAction('wipe-project')}
                    data-testid="wipe-project-data-btn"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-[var(--status-error)] border border-[var(--status-error-border)]/60 hover:bg-[var(--status-error-bg)] cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 size={13} />
                    <span>Wipe Project App Data</span>
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </SettingsGroupCard>

      {/* Granular Project Inspector */}
      {projectStorage && (
        <SettingsGroupCard
          title="Granular Project Inspector"
          description="Keep what matters and remove individual threads, memories, pins, or cached files."
        >
          <div className="flex flex-col gap-3 py-1">
            {/* Inspector Category Tabs */}
            <div className="flex flex-wrap gap-1.5 border-b border-[var(--border-subtle)] pb-2.5">
              {(
                [
                  {
                    id: 'conversations',
                    label: `Chats (${projectStorage.conversations.length})`,
                    icon: <MessageSquare size={12} />,
                  },
                  {
                    id: 'memories',
                    label: `Memories (${projectStorage.memories.length})`,
                    icon: <Brain size={12} />,
                  },
                  {
                    id: 'pins',
                    label: `Pins (${projectStorage.pins.length})`,
                    icon: <Pin size={12} />,
                  },
                  {
                    id: 'index',
                    label: `Index (${projectStorage.documents.length})`,
                    icon: <FileSearch size={12} />,
                  },
                  {
                    id: 'client',
                    label: `Drafts & Cache (${clientStorage?.draftsCount ?? 0})`,
                    icon: <Database size={12} />,
                  },
                ] as Array<{ id: InspectorTab; label: string; icon: React.ReactNode }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  data-testid={`inspector-tab-${tab.id}`}
                  onClick={() => setInspectorTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                    inspectorTab === tab.id
                      ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)] font-semibold'
                      : 'bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                </button>
              ))}
            </div>

            {/* Conversations Tab */}
            {inspectorTab === 'conversations' && (
              <div data-testid="inspector-panel-conversations" className="flex flex-col gap-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-[var(--text-muted)]">
                    {projectStorage.summary.messages_count} messages across{' '}
                    {projectStorage.conversations.length} thread(s) ·{' '}
                    {projectStorage.summary.rolling_summaries_count} rolling summaries
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={projectStorage.summary.rolling_summaries_count === 0}
                      onClick={() =>
                        void handleClearTargets(
                          ['rolling_summaries'],
                          'All rolling summaries cleared.',
                        )
                      }
                      className="px-2.5 py-1 rounded text-[11px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer disabled:opacity-50"
                    >
                      Clear Rolling Summaries
                    </button>
                    <button
                      type="button"
                      disabled={projectStorage.conversations.length === 0}
                      data-testid="clear-all-conversations-btn"
                      onClick={() =>
                        void handleClearTargets(
                          ['conversations'],
                          'All project conversations cleared.',
                        )
                      }
                      className="px-2.5 py-1 rounded text-[11px] border border-[var(--status-error-border)]/60 text-[var(--status-error)] hover:bg-[var(--status-error-bg)] cursor-pointer disabled:opacity-50"
                    >
                      Clear All Chats
                    </button>
                  </div>
                </div>

                {projectStorage.conversations.length === 0 ? (
                  <div className="text-xs text-[var(--text-muted)] py-3 text-center">
                    No stored conversations in this project.
                  </div>
                ) : (
                  <div className="flex flex-col gap-1.5 max-h-72 overflow-y-auto">
                    {projectStorage.conversations.map((c) => (
                      <div
                        key={c.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="font-semibold text-[var(--text-primary)] truncate">
                            {c.title}
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)]">
                            {c.message_count} msgs · {formatBytes(c.estimated_bytes)} ·{' '}
                            {formatRelativeDate(c.updated_at)}
                            {c.has_rolling_summary && (
                              <span className="ml-1.5 px-1.5 py-0.5 rounded bg-[var(--accent-subtle)] text-[var(--accent-text)] text-[10px]">
                                Summary ({c.rolling_summary_chars} chars)
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {c.has_rolling_summary && (
                            <button
                              type="button"
                              onClick={() => void handleResetSummary(c.id)}
                              className="px-2 py-1 rounded text-[11px] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                            >
                              Reset Summary
                            </button>
                          )}
                          <button
                            type="button"
                            aria-label={`Delete conversation ${c.title}`}
                            data-testid={`delete-conv-${c.id}`}
                            onClick={() => void handleDeleteConversation(c.id)}
                            className="p-1.5 rounded text-[var(--status-error)] hover:bg-[var(--status-error-bg)] cursor-pointer"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Memories Tab */}
            {inspectorTab === 'memories' && (
              <div data-testid="inspector-panel-memories" className="flex flex-col gap-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    {(['all', 'active', 'conflicts', 'archived'] as MemoryFilter[]).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setMemoryFilter(f)}
                        className={`px-2 py-1 rounded text-[11px] capitalize cursor-pointer ${
                          memoryFilter === f
                            ? 'bg-[var(--accent-primary)] text-white font-semibold'
                            : 'bg-[var(--bg-canvas)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={projectStorage.summary.memories_archived_count === 0}
                      onClick={() =>
                        void handleClearTargets(
                          ['memories_superseded'],
                          'Superseded & rejected memories purged.',
                        )
                      }
                      className="px-2.5 py-1 rounded text-[11px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] cursor-pointer disabled:opacity-50"
                    >
                      Purge Archived ({projectStorage.summary.memories_archived_count})
                    </button>
                    <button
                      type="button"
                      disabled={projectStorage.memories.length === 0}
                      data-testid="clear-all-memories-btn"
                      onClick={() =>
                        void handleClearTargets(
                          ['memories_all'],
                          'All project memories cleared.',
                        )
                      }
                      className="px-2.5 py-1 rounded text-[11px] border border-[var(--status-error-border)]/60 text-[var(--status-error)] hover:bg-[var(--status-error-bg)] cursor-pointer disabled:opacity-50"
                    >
                      Clear All Memories
                    </button>
                  </div>
                </div>

                {filteredMemories.length === 0 ? (
                  <div className="text-xs text-[var(--text-muted)] py-3 text-center">
                    No memories match this filter.
                  </div>
                ) : (
                  <div className="flex flex-col gap-1.5 max-h-72 overflow-y-auto">
                    {filteredMemories.map((m) => (
                      <div
                        key={m.id}
                        className="flex items-start justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[10px] uppercase font-semibold">
                              {m.category}
                            </span>
                            <span className="font-semibold text-[var(--text-primary)]">
                              {m.subject}
                            </span>
                            {m.status !== 'active' && (
                              <span className="px-1.5 py-0.5 rounded bg-zinc-500/15 text-[10px] text-[var(--text-muted)]">
                                {m.status}
                              </span>
                            )}
                            {m.conflict_with_ids.length > 0 && m.status === 'active' && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 dark:text-amber-400 text-[10px] font-semibold">
                                Possible Conflict
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-[var(--text-secondary)] mt-1 break-words">
                            {m.content}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {m.status === 'active' && (
                            <button
                              type="button"
                              onClick={() => void handleToggleMemoryPriority(m.id, m.priority)}
                              className={`px-2 py-1 rounded text-[10px] font-medium border cursor-pointer ${
                                m.priority === 'always_on'
                                  ? 'border-[var(--accent-primary)] bg-[var(--accent-subtle)] text-[var(--accent-text)]'
                                  : 'border-[var(--border-subtle)] text-[var(--text-muted)]'
                              }`}
                            >
                              {m.priority === 'always_on' ? 'Always-On' : 'Retrievable'}
                            </button>
                          )}
                          <button
                            type="button"
                            aria-label={`Delete memory ${m.subject}`}
                            data-testid={`delete-memory-${m.id}`}
                            onClick={() => void handleDeleteMemory(m.id)}
                            className="p-1.5 rounded text-[var(--status-error)] hover:bg-[var(--status-error-bg)] cursor-pointer"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Pinned Context Tab */}
            {inspectorTab === 'pins' && (
              <div data-testid="inspector-panel-pins" className="flex flex-col gap-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-[var(--text-muted)]">
                    ~{projectStorage.summary.pins_estimated_tokens.toLocaleString()} tokens (
                    {projectStorage.summary.pins_context_percent}% of context window)
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {projectStorage.summary.pins_orphaned_count > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          void handleClearTargets(['pins_orphaned'], 'Orphaned pins cleared.')
                        }
                        className="px-2.5 py-1 rounded text-[11px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] cursor-pointer"
                      >
                        Clean Orphans ({projectStorage.summary.pins_orphaned_count})
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={projectStorage.pins.length === 0}
                      data-testid="clear-all-pins-btn"
                      onClick={() =>
                        void handleClearTargets(['pins_all'], 'All context pins removed.')
                      }
                      className="px-2.5 py-1 rounded text-[11px] border border-[var(--status-error-border)]/60 text-[var(--status-error)] hover:bg-[var(--status-error-bg)] cursor-pointer disabled:opacity-50"
                    >
                      Unpin All
                    </button>
                  </div>
                </div>

                {projectStorage.pins.length === 0 ? (
                  <div className="text-xs text-[var(--text-muted)] py-3 text-center">
                    No pinned context files for this project.
                  </div>
                ) : (
                  <div className="flex flex-col gap-1.5 max-h-72 overflow-y-auto">
                    {projectStorage.pins.map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="font-semibold text-[var(--text-primary)] truncate">
                            {p.relative_path}
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)] flex flex-wrap items-center gap-1.5">
                            <span>{p.is_external ? 'External Attachment' : 'Workspace File'}</span>
                            <span>· ~{p.estimated_tokens.toLocaleString()} tokens</span>
                            <span>· {formatBytes(p.estimated_bytes)}</span>
                            {p.is_orphaned && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-600 dark:text-amber-400 text-[10px] font-semibold">
                                Orphaned
                              </span>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          aria-label={`Unpin ${p.relative_path}`}
                          onClick={() => void handleDeletePin(p.relative_path)}
                          className="p-1.5 rounded text-[var(--status-error)] hover:bg-[var(--status-error-bg)] cursor-pointer shrink-0"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Search Index & Embeddings Tab */}
            {inspectorTab === 'index' && (
              <div data-testid="inspector-panel-index" className="flex flex-col gap-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-[var(--text-muted)]">
                    {projectStorage.summary.documents_count} docs ·{' '}
                    {projectStorage.summary.chunks_count} chunks ·{' '}
                    {projectStorage.summary.embedded_chunks_count} embedded (
                    {formatBytes(projectStorage.summary.embeddings_bytes)})
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={projectStorage.summary.embeddings_bytes === 0}
                      data-testid="clear-embeddings-only-btn"
                      onClick={() =>
                        void handleClearTargets(
                          ['embeddings_only'],
                          'Stored vector embeddings cleared.',
                        )
                      }
                      className="px-2.5 py-1 rounded text-[11px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] cursor-pointer disabled:opacity-50"
                    >
                      Clear Embeddings Only
                    </button>
                  </div>
                </div>

                {projectStorage.documents.length === 0 ? (
                  <div className="text-xs text-[var(--text-muted)] py-3 text-center">
                    No indexed documents for this project.
                  </div>
                ) : (
                  <div className="flex flex-col gap-1.5 max-h-72 overflow-y-auto">
                    {projectStorage.documents.map((d) => (
                      <div
                        key={d.id}
                        className="flex items-start justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="font-semibold text-[var(--text-primary)] truncate">
                            {d.relative_path}
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)]">
                            {d.word_count.toLocaleString()} words · {d.chunk_count} chunks (
                            {d.embedded_chunk_count} embedded) ·{' '}
                            {formatBytes(d.estimated_bytes + d.embeddings_bytes)}
                          </div>
                          {d.summary_text && (
                            <p className="text-[11px] text-[var(--text-secondary)] mt-0.5 line-clamp-2">
                              {d.summary_text}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          aria-label={`Remove ${d.relative_path} from index`}
                          onClick={() => void handleDeleteIndexedDoc(d.relative_path)}
                          className="p-1.5 rounded text-[var(--status-error)] hover:bg-[var(--status-error-bg)] cursor-pointer shrink-0"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Local Recovery Drafts & Cache Tab */}
            {inspectorTab === 'client' && (
              <div data-testid="inspector-panel-client" className="flex flex-col gap-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-[var(--text-muted)]">
                    IndexedDB drafts: {clientStorage?.draftsCount ?? 0} (
                    {formatBytes(clientStorage?.draftsBytes ?? 0)}) · WebView cache:{' '}
                    {formatBytes(clientStorage?.totalLocalCacheBytes ?? 0)}
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={(clientStorage?.draftsCount ?? 0) === 0}
                      data-testid="clear-project-drafts-btn"
                      onClick={() => void handleClearClientDrafts()}
                      className="px-2.5 py-1 rounded text-[11px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] cursor-pointer disabled:opacity-50"
                    >
                      Clear Recovery Drafts
                    </button>
                    <button
                      type="button"
                      disabled={(clientStorage?.totalLocalCacheBytes ?? 0) === 0}
                      data-testid="clear-project-local-cache-btn"
                      onClick={() => void handleClearClientCache()}
                      className="px-2.5 py-1 rounded text-[11px] border border-[var(--status-error-border)]/60 text-[var(--status-error)] hover:bg-[var(--status-error-bg)] cursor-pointer disabled:opacity-50"
                    >
                      Clear Local Cache
                    </button>
                  </div>
                </div>

                <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs flex flex-col gap-1.5">
                  <div className="flex justify-between">
                    <span className="text-[var(--text-secondary)]">Offline Chat Cache</span>
                    <span className="font-mono text-[11px]">
                      {formatBytes(clientStorage?.chatCacheBytes ?? 0)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-secondary)]">Project AI Permissions</span>
                    <span className="font-mono text-[11px]">
                      {formatBytes(clientStorage?.permissionsBytes ?? 0)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--text-secondary)]">Expanded Sidebar Folders</span>
                    <span className="font-mono text-[11px]">
                      {formatBytes(clientStorage?.expandedFoldersBytes ?? 0)}
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>
        </SettingsGroupCard>
      )}
    </div>
  );
};
