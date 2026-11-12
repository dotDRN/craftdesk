import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Sparkles,
  Globe,
  Send,
  Square,
  FileText,
  Scissors,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Layers,
  Wand2,
  X,
} from 'lucide-react';
import {
  streamInteract,
  type InteractMode,
  type ContextManifestPayload,
  type WebSourceItem,
  type IntentEventPayload,
  type SavedMemoryPayload,
} from '../../api/aiClient';
import { useProposalStore } from '../../stores/useProposalStore';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { useContextStore } from '../../stores/useContextStore';
import { useChatStore } from '../../stores/useChatStore';
import { workspaceIndexSync } from '../../core/filesystem/WorkspaceIndexSync';
import { captureEditorSnapshot } from '../../types/selection';

const MODE_OPTIONS: Array<{ value: InteractMode; label: string; hint: string }> = [
  { value: 'auto', label: 'Auto', hint: 'Universal AI decides whether to edit, draft, research, or answer' },
  { value: 'edit', label: 'Edit', hint: 'Rewrite selected text and open Proposal Review' },
  { value: 'create', label: 'Insert', hint: 'Draft new prose and propose insertion at cursor' },
  { value: 'ask', label: 'Ask', hint: 'Ask about your manuscript, characters, or lore' },
  { value: 'remember', label: 'Remember', hint: 'Save a rule, character trait, or plot decision to Story Canon' },
];

export const BottomAIBar: React.FC = () => {
  const [prompt, setPrompt] = useState('');
  const [mode, setMode] = useState<InteractMode>('auto');
  const [allowWebSearch, setAllowWebSearch] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [responseText, setResponseText] = useState('');
  const [errorText, setErrorText] = useState<string | null>(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [intentInfo, setIntentInfo] = useState<IntentEventPayload | null>(null);
  const [manifest, setManifest] = useState<ContextManifestPayload | null>(null);
  const [webSources, setWebSources] = useState<WebSourceItem[]>([]);
  const [savedMemory, setSavedMemory] = useState<SavedMemoryPayload | null>(null);
  const [canonSavedAck, setCanonSavedAck] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const liveSelection = useProposalStore((state) => state.liveSelection);
  const activeEditor = useProposalStore((state) => state.activeEditor);
  const currentBufferVersion = useProposalStore((state) => state.currentBufferVersion);
  const mountProposal = useProposalStore((state) => state.mountProposal);

  const activeTabPath = useWorkspaceStore((state) => state.activeTabPath);
  const openTabs = useWorkspaceStore((state) => state.openTabs);
  const activeTab = openTabs.find((t) => t.path === activeTabPath);

  const activeConversationId = useChatStore((state) => state.activeConversationId);

  // Global Ctrl+K / Cmd+K shortcut to focus the Universal AI Bar
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
      } else if (e.key === 'Escape' && isDrawerOpen && !isStreaming) {
        setIsDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isDrawerOpen, isStreaming]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const hasSelection = Boolean(
    liveSelection && liveSelection.originalText && liveSelection.originalText.trim().length > 0,
  );
  const selectionWordCount = hasSelection
    ? liveSelection!.originalText.trim().split(/\s+/).filter(Boolean).length
    : 0;

  const getActiveDocumentExcerpt = useCallback((): string => {
    if (activeEditor) {
      let text = '';
      try {
        activeEditor.getEditorState().read(() => {
          const rootEl = activeEditor.getRootElement();
          text = rootEl?.innerText || '';
        });
      } catch {
        // fallback below
      }
      if (text.trim()) return text.slice(0, 6000);
    }
    if (activeTab?.cleanSnapshot) {
      return activeTab.cleanSnapshot.slice(0, 6000);
    }
    return '';
  }, [activeEditor, activeTab]);

  const handleStop = () => {
    abortControllerRef.current?.abort();
    setIsStreaming(false);
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = prompt.trim();
    if (!trimmed || isStreaming) return;

    const snapshot =
      liveSelection ||
      captureEditorSnapshot(activeEditor, currentBufferVersion, activeTabPath || undefined);

    const projectId = workspaceIndexSync.getCurrentProjectId() || undefined;
    const pinnedContext = useContextStore.getState().getCompiledContext();
    const docExcerpt = getActiveDocumentExcerpt();

    setIsStreaming(true);
    setIsDrawerOpen(true);
    setResponseText('');
    setErrorText(null);
    setIntentInfo(null);
    setManifest(null);
    setWebSources([]);
    setSavedMemory(null);
    setCanonSavedAck(false);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    await streamInteract(
      {
        prompt: trimmed,
        project_id: projectId,
        conversation_id: activeConversationId,
        mode,
        allow_web_search: allowWebSearch,
        explicit_context: pinnedContext || undefined,
        editor_scope: {
          document_path: activeTabPath || undefined,
          scope_type: hasSelection ? 'selection' : 'full_document',
          selected_text: snapshot.originalText || undefined,
          surrounding_before: snapshot.contextBefore || undefined,
          surrounding_after: snapshot.contextAfter || undefined,
          selection_start: snapshot.startOffset,
          selection_end: snapshot.endOffset,
          active_document_excerpt: docExcerpt || undefined,
          buffer_version: currentBufferVersion,
        },
      },
      {
        onIntent: (intent) => {
          setIntentInfo(intent);
        },
        onContextManifest: (ctxManifest) => {
          setManifest(ctxManifest);
        },
        onWebSources: (sources) => {
          setWebSources(sources);
        },
        onMemorySaved: (mem) => {
          setSavedMemory(mem);
        },
        onProposal: (prop) => {
          const targetSnap = {
            ...snapshot,
            originalText: prop.original_text || snapshot.originalText,
            documentPath: prop.document_path || activeTabPath || undefined,
            bufferVersion: useProposalStore.getState().currentBufferVersion,
          };
          mountProposal(targetSnap, prop.proposed_text);
        },
        onToken: (token) => {
          setResponseText((prev) => prev + token);
        },
        onDone: () => {
          setIsStreaming(false);
          setPrompt('');
        },
        onError: (err) => {
          setIsStreaming(false);
          setErrorText(err.message || 'Failed to complete AI interaction.');
        },
        onAbort: () => {
          setIsStreaming(false);
        },
      },
      controller.signal,
    );
  };

  const handleMountAsProposal = () => {
    if (!responseText.trim()) return;
    const snap =
      liveSelection ||
      captureEditorSnapshot(activeEditor, currentBufferVersion, activeTabPath || undefined);
    mountProposal(
      {
        ...snap,
        documentPath: activeTabPath || undefined,
        bufferVersion: useProposalStore.getState().currentBufferVersion,
      },
      responseText.trim(),
    );
  };

  const handleSaveResponseToCanon = async () => {
    const projectId = workspaceIndexSync.getCurrentProjectId();
    if (!projectId || !responseText.trim()) return;
    try {
      const summaryLine = responseText.trim().split('\n')[0].slice(0, 50) || 'AI Insight';
      await workspaceIndexSync.upsertMemory(
        projectId,
        'plot_decision',
        summaryLine,
        responseText.trim().slice(0, 600),
        'user_confirmed',
      );
      setCanonSavedAck(true);
    } catch {
      // ignore
    }
  };

  return (
    <div
      data-testid="bottom-ai-bar"
      className="pointer-events-none absolute bottom-3 left-0 right-0 z-30 flex flex-col items-center px-4"
    >
      <div className="pointer-events-auto w-full max-w-3xl flex flex-col rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] shadow-lg backdrop-blur-md transition-all">
        {/* Expandable Response & Citation Drawer */}
        {isDrawerOpen && (responseText || errorText || isStreaming || savedMemory || webSources.length > 0) && (
          <div
            data-testid="bottom-ai-drawer"
            className="border-b border-[var(--border-subtle)] px-4 py-3 max-h-64 overflow-y-auto text-xs text-[var(--text-primary)] space-y-2.5"
          >
            {/* Header bar: Intent + Context Manifest badges + Close */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center flex-wrap gap-1.5">
                {intentInfo && (
                  <span
                    data-testid="bottom-ai-intent-badge"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider bg-[var(--accent-subtle)] text-[var(--accent-primary)]"
                  >
                    <Wand2 size={10} />
                    {intentInfo.capability}
                  </span>
                )}
                {manifest && manifest.sources.length > 0 && (
                  <span
                    data-testid="bottom-ai-manifest-badge"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)]"
                    title={manifest.sources.map((s) => `${s.source_type}: ${s.label}`).join('\n')}
                  >
                    <Layers size={10} />
                    {manifest.sources.length} memory sources ({manifest.total_tokens} tok)
                  </span>
                )}
                {savedMemory && (
                  <span
                    data-testid="bottom-ai-canon-saved-badge"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-emerald-500/15 text-emerald-400"
                  >
                    <Check size={10} />
                    Canon Updated: {savedMemory.subject}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setIsDrawerOpen(false)}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] p-0.5 rounded"
                title="Minimize drawer"
              >
                <X size={14} />
              </button>
            </div>

            {/* Error display */}
            {errorText && (
              <div className="text-red-400 bg-red-500/10 border border-red-500/20 rounded-md px-2.5 py-1.5">
                {errorText}
              </div>
            )}

            {/* Streaming or Completed Text */}
            {responseText && (
              <div
                data-testid="bottom-ai-response-text"
                className="whitespace-pre-wrap leading-relaxed text-[var(--text-primary)]"
              >
                {responseText}
              </div>
            )}

            {/* Web Citations */}
            {webSources.length > 0 && (
              <div
                data-testid="bottom-ai-web-sources"
                className="pt-1.5 border-t border-[var(--border-subtle)] flex flex-wrap gap-1.5"
              >
                {webSources.map((src, idx) => (
                  <a
                    key={`${src.url}-${idx}`}
                    href={src.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[10px] text-[var(--accent-primary)] border border-[var(--border-subtle)]"
                    title={src.snippet}
                  >
                    <Globe size={10} />
                    <span className="truncate max-w-[180px]">{src.title}</span>
                    <ExternalLink size={9} />
                  </a>
                ))}
              </div>
            )}

            {/* Action Footer */}
            {!isStreaming && responseText && (
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  data-testid="bottom-ai-mount-proposal-btn"
                  onClick={handleMountAsProposal}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-medium bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-subtle)] transition-colors"
                >
                  <Wand2 size={11} />
                  Open in Proposal Review
                </button>
                <button
                  type="button"
                  data-testid="bottom-ai-save-canon-btn"
                  onClick={handleSaveResponseToCanon}
                  disabled={canonSavedAck}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-medium bg-[var(--bg-surface)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] border border-[var(--border-subtle)] transition-colors"
                >
                  {canonSavedAck ? <Check size={11} className="text-emerald-400" /> : <BookmarkPlus size={11} />}
                  {canonSavedAck ? 'Saved to Canon' : 'Save to Canon'}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Main Input Bar */}
        <form onSubmit={handleSubmit} className="flex items-center gap-2 px-3 py-2">
          <Sparkles size={15} className="text-[var(--accent-primary)] shrink-0" />

          {/* Live Scope Pill */}
          <span
            data-testid="bottom-ai-scope-pill"
            title={
              hasSelection
                ? `Selected: "${liveSelection!.originalText.slice(0, 140)}"`
                : activeTabPath || 'Workspace Scope'
            }
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium shrink-0 border ${
              hasSelection
                ? 'bg-[var(--accent-subtle)] text-[var(--accent-primary)] border-[var(--accent-primary)]/30'
                : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
            }`}
          >
            {hasSelection ? (
              <>
                <Scissors size={11} />
                <span>Selection ({selectionWordCount}w)</span>
              </>
            ) : (
              <>
                <FileText size={11} />
                <span className="max-w-[110px] truncate">
                  {activeTab ? activeTab.name : 'Workspace'}
                </span>
              </>
            )}
          </span>

          {/* Mode Selector */}
          <select
            data-testid="bottom-ai-mode-select"
            aria-label="AI Interaction Mode"
            value={mode}
            onChange={(e) => setMode(e.target.value as InteractMode)}
            className="bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)] rounded-md px-2 py-1 text-[11px] font-medium focus:outline-none focus:border-[var(--accent-primary)] shrink-0"
          >
            {MODE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          {/* Prompt Input */}
          <input
            ref={inputRef}
            data-testid="bottom-ai-input"
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={
              mode === 'remember'
                ? 'Remember a character trait, lore rule, or plot decision... (Ctrl+K)'
                : hasSelection
                  ? 'Ask AI to rewrite selection, check consistency, or research... (Ctrl+K)'
                  : 'Ask anything about your story, draft a scene, or search online... (Ctrl+K)'
            }
            disabled={isStreaming}
            className="flex-1 min-w-0 bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />

          {/* Online Web Search Toggle */}
          <button
            type="button"
            data-testid="bottom-ai-web-toggle"
            onClick={() => setAllowWebSearch((prev) => !prev)}
            title={
              allowWebSearch
                ? 'Online Web Search Enabled (click to disable)'
                : 'Enable Online Web Search for factual research'
            }
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border transition-colors shrink-0 ${
              allowWebSearch
                ? 'bg-sky-500/15 text-sky-400 border-sky-500/40'
                : 'bg-[var(--bg-surface)] text-[var(--text-muted)] border-[var(--border-subtle)] hover:text-[var(--text-secondary)]'
            }`}
          >
            <Globe size={12} />
            <span className="hidden sm:inline">{allowWebSearch ? 'Web On' : 'Web'}</span>
          </button>

          {/* Drawer Toggle if previous response exists */}
          {(responseText || errorText) && !isStreaming && (
            <button
              type="button"
              onClick={() => setIsDrawerOpen((prev) => !prev)}
              className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] rounded"
              title={isDrawerOpen ? 'Hide response' : 'Show response'}
            >
              {isDrawerOpen ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
            </button>
          )}

          {/* Submit / Stop Button */}
          {isStreaming ? (
            <button
              type="button"
              data-testid="bottom-ai-stop-btn"
              onClick={handleStop}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-red-500/20 text-red-400 hover:bg-red-500/30 transition-colors shrink-0"
            >
              <Square size={11} />
              <span>Stop</span>
            </button>
          ) : (
            <button
              type="submit"
              data-testid="bottom-ai-submit-btn"
              disabled={!prompt.trim()}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-[var(--accent-primary)] text-white hover:opacity-90 disabled:opacity-40 transition-opacity shrink-0"
            >
              <Send size={11} />
              <span className="hidden sm:inline">Run</span>
            </button>
          )}
        </form>
      </div>
    </div>
  );
};
