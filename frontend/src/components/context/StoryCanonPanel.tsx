import React, { useState, useEffect, useCallback } from 'react';
import { Bookmark, Plus, Trash2, RefreshCw } from 'lucide-react';
import {
  workspaceIndexSync,
  type RetrievedMemoryPayload,
} from '../../core/filesystem/WorkspaceIndexSync';

const CANON_CATEGORIES = [
  { value: 'character', label: 'Character' },
  { value: 'lore', label: 'Lore' },
  { value: 'worldbuilding', label: 'Worldbuilding' },
  { value: 'plot_decision', label: 'Plot Decision' },
  { value: 'style_preference', label: 'Style Rule' },
];

export const StoryCanonPanel: React.FC = () => {
  const [memories, setMemories] = useState<RetrievedMemoryPayload[]>([]);
  const [loading, setLoading] = useState(false);
  const [category, setCategory] = useState('character');
  const [priority, setPriority] = useState<'retrievable' | 'always_on'>('retrievable');
  const [subject, setSubject] = useState('');
  const [content, setContent] = useState('');
  const [saving, setSaving] = useState(false);

  const loadMemories = useCallback(async () => {
    const projectId = workspaceIndexSync.getCurrentProjectId();
    if (!projectId) {
      setMemories([]);
      return;
    }
    setMemories([]);
    setLoading(true);
    try {
      const res = await workspaceIndexSync.listMemories(projectId);
      if (workspaceIndexSync.getCurrentProjectId() === projectId) {
        setMemories(res.memories || []);
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMemories();
    return workspaceIndexSync.subscribe(() => {
      loadMemories();
    });
  }, [loadMemories]);

  const handleAddCanon = async (e: React.FormEvent) => {
    e.preventDefault();
    const projectId = workspaceIndexSync.getCurrentProjectId();
    if (!projectId || !subject.trim() || !content.trim() || saving) return;

    setSaving(true);
    try {
      await workspaceIndexSync.upsertMemory(
        projectId,
        category,
        subject.trim(),
        content.trim(),
        'user_confirmed',
        priority,
      );
      setSubject('');
      setContent('');
      await loadMemories();
    } catch {
      // ignore
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCanon = async (memoryId: string) => {
    const projectId = workspaceIndexSync.getCurrentProjectId();
    if (!projectId) return;
    const ok = await workspaceIndexSync.deleteMemory(projectId, memoryId);
    if (ok) {
      setMemories((prev) => prev.filter((m) => m.id !== memoryId));
    }
  };

  return (
    <div
      data-testid="story-canon-panel"
      className="h-full flex flex-col overflow-hidden text-xs text-[var(--text-primary)]"
    >
      {/* Add Canon Form */}
      <form
        onSubmit={handleAddCanon}
        className="p-3 border-b border-[var(--border-subtle)] space-y-2 bg-[var(--bg-canvas)]/40"
      >
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
            Add Story Canon Rule
          </span>
          <button
            type="button"
            onClick={loadMemories}
            className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded"
            title="Refresh canon"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        <div className="flex gap-1.5">
          <select
            data-testid="canon-category-select"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded px-2 py-1 text-[11px] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
          >
            {CANON_CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>

          <select
            data-testid="canon-priority-select"
            value={priority}
            onChange={(e) => setPriority(e.target.value as 'retrievable' | 'always_on')}
            className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded px-2 py-1 text-[11px] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
            title="Always On is injected on every turn; Retrievable is pulled via search"
          >
            <option value="retrievable">Retrievable</option>
            <option value="always_on">Always On</option>
          </select>
        </div>

        <input
          type="text"
          data-testid="canon-subject-input"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          placeholder="Subject (e.g. Captain Vance)"
          className="w-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded px-2 py-1 text-[11px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
        />

        <div className="flex gap-1.5">
          <input
            type="text"
            data-testid="canon-content-input"
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Fact or rule (e.g. Has a mechanical left hand)"
            className="flex-1 min-w-0 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded px-2 py-1 text-[11px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
          />
          <button
            type="submit"
            data-testid="canon-add-btn"
            disabled={!subject.trim() || !content.trim() || saving}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[var(--accent-primary)] text-white text-[11px] font-medium hover:opacity-90 disabled:opacity-40 cursor-pointer shrink-0"
          >
            <Plus className="w-3 h-3" />
            <span>Save</span>
          </button>
        </div>
      </form>

      {/* Canon Items List */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2">
        {memories.length === 0 ? (
          <div className="text-center py-8 text-[var(--text-muted)] space-y-1">
            <Bookmark className="w-5 h-5 mx-auto opacity-50" />
            <p className="font-medium text-[var(--text-secondary)]">No Story Canon rules yet</p>
            <p className="text-[11px]">
              Add character traits, world rules, or plot decisions so AI remembers them across all rewrites and chats.
            </p>
          </div>
        ) : (
          memories.map((mem) => (
            <div
              key={mem.id}
              data-testid={`canon-item-${mem.id}`}
              className="p-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] space-y-1 group"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase bg-[var(--accent-subtle)] text-[var(--accent-primary)] shrink-0">
                    {mem.category}
                  </span>
                  {mem.priority === 'always_on' && (
                    <span
                      data-testid={`canon-always-on-badge-${mem.id}`}
                      className="px-1.5 py-0.5 rounded text-[9px] font-semibold uppercase bg-amber-500/15 text-amber-500 border border-amber-500/30 shrink-0"
                    >
                      Always On
                    </span>
                  )}
                  <span className="font-semibold text-[var(--text-primary)] truncate">
                    {mem.subject}
                  </span>
                </div>
                <button
                  type="button"
                  data-testid={`delete-canon-${mem.id}`}
                  onClick={() => handleDeleteCanon(mem.id)}
                  className="opacity-0 group-hover:opacity-100 p-1 text-[var(--text-muted)] hover:text-red-400 rounded transition-opacity cursor-pointer"
                  title="Delete canon rule"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
              <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                {mem.content}
              </p>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
