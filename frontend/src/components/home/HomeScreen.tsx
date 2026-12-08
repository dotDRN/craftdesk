import React, { useEffect, useMemo, useState } from 'react';
import {
  FolderPlus,
  FolderOpen,
  Search,
  BookOpen,
  Clock,
  FileText,
  Brain,
  MessageSquare,
  Trash2,
  ArrowRight,
  AlertCircle,
  Loader2,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { useWorkspaceStore, type RecentProjectEntry } from '../../store/useWorkspaceStore';
import { useAppBootStore } from '../../stores/useAppBootStore';
import { CreateProjectModal } from './CreateProjectModal';

function formatRelativeTime(timestampMs: number): string {
  if (!timestampMs) return 'Recently';
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
  if (diffSec < 60) return 'Just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(timestampMs).toLocaleDateString();
}

export const HomeScreen: React.FC = () => {
  const {
    recentProjects,
    loading,
    error,
    initWorkspace,
    openWorkspace,
    openRecentProject,
    removeRecentProject,
  } = useWorkspaceStore();

  const backendStatus = useAppBootStore((s) => s.backendStatus);
  const retryConnection = useAppBootStore((s) => s.retryConnection);

  const [searchQuery, setSearchQuery] = useState('');
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);

  useEffect(() => {
    initWorkspace();
  }, [initWorkspace]);

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return recentProjects;
    return recentProjects.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.workspacePath && p.workspacePath.toLowerCase().includes(q)),
    );
  }, [recentProjects, searchQuery]);

  const handleOpenRecent = async (entry: RecentProjectEntry) => {
    if (openingId || loading) return;
    setOpeningId(entry.id);
    try {
      await openRecentProject(entry);
    } finally {
      setOpeningId(null);
    }
  };

  return (
    <div
      data-testid="home-screen"
      className="flex-1 overflow-y-auto bg-[var(--bg-app)] text-[var(--text-primary)] px-6 py-8 transition-colors duration-150"
    >
      <div className="max-w-5xl mx-auto space-y-8">
        {/* Hero Header */}
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-8 shadow-xs flex flex-col md:flex-row md:items-center md:justify-between gap-6">
          <div className="space-y-2 max-w-xl">
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-[var(--accent-subtle)] text-[var(--accent-text)] text-[11px] font-semibold">
              <ShieldCheck size={13} />
              <span>Isolated Project Workspaces</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
              Welcome to Writing Studio
            </h1>
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
              Choose an existing project folder or create a new one. Each project keeps its own manuscripts, AI conversations, Story Canon, and memory strictly separated.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row md:flex-col lg:flex-row items-stretch sm:items-center gap-3 shrink-0">
            <button
              type="button"
              data-testid="home-new-project-btn"
              onClick={() => setIsCreateModalOpen(true)}
              disabled={loading}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-white text-sm font-semibold shadow-xs transition-colors cursor-pointer disabled:opacity-50"
            >
              <FolderPlus size={16} />
              <span>New Project</span>
            </button>

            <button
              type="button"
              data-testid="home-open-folder-btn"
              onClick={() => openWorkspace()}
              disabled={loading}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:bg-[var(--accent-subtle)] hover:border-[var(--accent-primary)]/40 text-sm font-medium text-[var(--text-primary)] transition-colors cursor-pointer disabled:opacity-50"
            >
              <FolderOpen size={16} className="text-[var(--accent-primary)]" />
              <span>Open Folder</span>
            </button>
          </div>
        </section>

        {/* Status & Errors */}
        {backendStatus === 'starting' && (
          <div
            data-testid="home-engine-starting"
            className="flex items-center gap-2.5 px-4 py-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-secondary)]"
          >
            <Loader2 size={14} className="animate-spin text-[var(--accent-primary)] shrink-0" />
            <span>Starting local AI & memory engine in the background — you can browse or open your folders right away.</span>
          </div>
        )}

        {backendStatus === 'offline' && (
          <div
            data-testid="home-engine-offline"
            className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] text-xs text-[var(--text-primary)]"
          >
            <div className="flex items-center gap-2">
              <AlertCircle size={14} className="text-[var(--status-warning)] shrink-0" />
              <span>Local AI backend is not connected yet. You can still edit local files while it starts.</span>
            </div>
            <button
              type="button"
              onClick={() => retryConnection()}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--accent-subtle)] text-xs font-medium cursor-pointer shrink-0"
            >
              <RefreshCw size={12} />
              <span>Retry</span>
            </button>
          </div>
        )}

        {error && (
          <div
            role="alert"
            data-testid="home-error-banner"
            className="flex items-center gap-2.5 px-4 py-3 rounded-xl border border-[var(--status-error-border)] bg-[var(--status-error-bg)] text-xs text-[var(--status-error)]"
          >
            <AlertCircle size={15} className="shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Recent / Existing Projects */}
        <section className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                Your Projects
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                {recentProjects.length === 0
                  ? 'No projects opened yet. Create a project or open a local folder to start writing.'
                  : `${recentProjects.length} ${recentProjects.length === 1 ? 'project' : 'projects'} available`}
              </p>
            </div>

            {recentProjects.length > 0 && (
              <div className="relative w-full sm:w-64">
                <Search
                  size={14}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
                />
                <input
                  type="text"
                  data-testid="home-search-projects"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter projects..."
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] pl-8 pr-3 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--border-focus)]"
                />
              </div>
            )}
          </div>

          {filteredProjects.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)]/60 py-14 px-6 text-center space-y-3">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-[var(--accent-subtle)] text-[var(--accent-primary)] flex items-center justify-center">
                <BookOpen size={22} />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-semibold text-[var(--text-primary)]">
                  {searchQuery ? 'No matching projects found' : 'Start your first isolated writing project'}
                </p>
                <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
                  {searchQuery
                    ? 'Try a different project name or folder path.'
                    : 'Pick any folder on your computer or create a fresh project directory. AI memory stays strictly inside that project.'}
                </p>
              </div>
            </div>
          ) : (
            <div
              data-testid="home-projects-grid"
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
            >
              {filteredProjects.map((proj) => {
                const isOpening = openingId === proj.id;
                const isConfirmingRemove = confirmRemoveId === proj.id;

                return (
                  <div
                    key={proj.id}
                    data-testid={`project-card-${proj.id}`}
                    className="group relative flex flex-col justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-2xs hover:border-[var(--accent-primary)]/60 hover:shadow-md transition-all"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-9 h-9 rounded-lg bg-[var(--accent-subtle)] text-[var(--accent-primary)] flex items-center justify-center shrink-0">
                            <BookOpen size={17} />
                          </div>
                          <div className="min-w-0">
                            <h3
                              className="text-sm font-semibold text-[var(--text-primary)] truncate"
                              title={proj.name}
                            >
                              {proj.name}
                            </h3>
                            <div className="flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                              <Clock size={10} />
                              <span>{formatRelativeTime(proj.lastOpenedAt)}</span>
                            </div>
                          </div>
                        </div>

                        {!isConfirmingRemove ? (
                          <button
                            type="button"
                            data-testid={`remove-project-${proj.id}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setConfirmRemoveId(proj.id);
                            }}
                            title="Remove project from list"
                            aria-label={`Remove ${proj.name}`}
                            className="opacity-0 group-hover:opacity-100 p-1 rounded-md text-[var(--text-muted)] hover:text-[var(--status-error)] hover:bg-[var(--status-error-bg)] transition-opacity cursor-pointer"
                          >
                            <Trash2 size={13} />
                          </button>
                        ) : (
                          <div
                            className="flex items-center gap-1"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              data-testid={`confirm-remove-project-${proj.id}`}
                              onClick={() => {
                                removeRecentProject(proj.id, true);
                                setConfirmRemoveId(null);
                              }}
                              className="px-2 py-0.5 rounded bg-[var(--status-error)] text-white text-[10px] font-semibold cursor-pointer"
                            >
                              Remove
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmRemoveId(null)}
                              className="px-1.5 py-0.5 rounded border border-[var(--border-subtle)] text-[10px] text-[var(--text-secondary)] cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        )}
                      </div>

                      <p
                        className="text-[11px] font-mono text-[var(--text-muted)] truncate bg-[var(--bg-canvas)] px-2 py-1 rounded-md border border-[var(--border-subtle)]/60"
                        title={proj.workspacePath || proj.rootFolderName}
                      >
                        {proj.workspacePath || `Browser Folder: ${proj.rootFolderName}`}
                      </p>

                      {(typeof proj.documentCount === 'number' ||
                        typeof proj.memoryCount === 'number' ||
                        typeof proj.conversationCount === 'number') && (
                        <div className="flex items-center gap-3 text-[11px] text-[var(--text-secondary)] pt-0.5">
                          <span className="inline-flex items-center gap-1" title="Indexed documents">
                            <FileText size={11} className="text-[var(--text-muted)]" />
                            {proj.documentCount ?? 0}
                          </span>
                          <span className="inline-flex items-center gap-1" title="Story Canon memories">
                            <Brain size={11} className="text-[var(--text-muted)]" />
                            {proj.memoryCount ?? 0}
                          </span>
                          <span className="inline-flex items-center gap-1" title="Conversations">
                            <MessageSquare size={11} className="text-[var(--text-muted)]" />
                            {proj.conversationCount ?? 0}
                          </span>
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      data-testid={`open-project-btn-${proj.id}`}
                      onClick={() => handleOpenRecent(proj)}
                      disabled={isOpening || loading}
                      className="mt-4 w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:bg-[var(--accent-primary)] hover:text-white hover:border-[var(--accent-primary)] text-xs font-medium text-[var(--text-primary)] transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {isOpening ? (
                        <>
                          <Loader2 size={13} className="animate-spin" />
                          <span>Opening...</span>
                        </>
                      ) : (
                        <>
                          <span>Open Project</span>
                          <ArrowRight size={13} />
                        </>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      <CreateProjectModal
        isOpen={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
      />
    </div>
  );
};
