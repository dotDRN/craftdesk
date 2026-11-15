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
  Maximize2,
  Minimize2,
  Minus,
  Copy,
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
import {
  extractCanonicalProseText,
  sanitizeSnapshotToPlainText,
} from '../../features/formats/CanonicalDocument';

const MODE_OPTIONS: Array<{ value: InteractMode; label: string; hint: string }> = [
  { value: 'auto', label: 'Auto', hint: 'Universal AI decides whether to edit, draft, research, or answer' },
  { value: 'edit', label: 'Edit', hint: 'Rewrite selected text and open Proposal Review' },
  { value: 'create', label: 'Insert', hint: 'Draft new prose and propose insertion at cursor' },
  { value: 'ask', label: 'Ask', hint: 'Ask about your manuscript, characters, or lore' },
  { value: 'remember', label: 'Remember', hint: 'Save a rule, character trait, or plot decision to Story Canon' },
];

type BarSizeMode = 'minimized' | 'default' | 'maximized';

const DEFAULT_DRAWER_HEIGHT = 260;
const MAXIMIZED_DRAWER_HEIGHT = 460;
const MIN_DRAWER_HEIGHT = 140;
const MAX_DRAWER_HEIGHT = 620;

export const BottomAIBar: React.FC = () => {
  const [prompt, setPrompt] = useState('');
  const [mode, setMode] = useState<InteractMode>('auto');
  const [allowWebSearch, setAllowWebSearch] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [responseText, setResponseText] = useState('');
  const [errorText, setErrorText] = useState<string | null>(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [barSize, setBarSize] = useState<BarSizeMode>('default');
  const [customDrawerHeight, setCustomDrawerHeight] = useState<number | null>(null);
  const [copiedAck, setCopiedAck] = useState(false);
  const [intentInfo, setIntentInfo] = useState<IntentEventPayload | null>(null);
  const [manifest, setManifest] = useState<ContextManifestPayload | null>(null);
  const [webSources, setWebSources] = useState<WebSourceItem[]>([]);
  const [savedMemory, setSavedMemory] = useState<SavedMemoryPayload | null>(null);
  const [canonSavedAck, setCanonSavedAck] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const previousExpandedSizeRef = useRef<'default' | 'maximized'>('default');
  const pendingFocusRef = useRef(false);

  const liveSelection = useProposalStore((state) => state.liveSelection);
  const activeEditor = useProposalStore((state) => state.activeEditor);
  const currentBufferVersion = useProposalStore((state) => state.currentBufferVersion);
  const mountProposal = useProposalStore((state) => state.mountProposal);

  const activeTabPath = useWorkspaceStore((state) => state.activeTabPath);
  const openTabs = useWorkspaceStore((state) => state.openTabs);
  const activeTab = openTabs.find((t) => t.path === activeTabPath);

  const activeConversationId = useChatStore((state) => state.activeConversationId);

  // Focus input once restored from minimized state
  useEffect(() => {
    if (barSize !== 'minimized' && pendingFocusRef.current) {
      pendingFocusRef.current = false;
      inputRef.current?.focus();
    }
  }, [barSize]);

  const handleStop = useCallback(() => {
    const ctrl = abortControllerRef.current;
    abortControllerRef.current = null;
    if (ctrl) {
      ctrl.abort();
    }
    setIsStreaming(false);
  }, []);

  // Global Ctrl+K / Cmd+K shortcut to restore & focus the Universal AI Bar
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (barSize === 'minimized') {
          pendingFocusRef.current = true;
          setBarSize(previousExpandedSizeRef.current);
        } else {
          inputRef.current?.focus();
        }
      } else if (e.key === 'Escape') {
        if (isStreaming) {
          e.preventDefault();
          handleStop();
        } else if (isDrawerOpen) {
          setIsDrawerOpen(false);
        } else if (barSize === 'maximized') {
          setBarSize('default');
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [barSize, isDrawerOpen, isStreaming, handleStop]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    };
  }, []);

  const handleMinimize = () => {
    if (barSize !== 'minimized') {
      previousExpandedSizeRef.current = barSize;
      setBarSize('minimized');
    }
  };

  const handleRestore = () => {
    pendingFocusRef.current = true;
    setBarSize(previousExpandedSizeRef.current);
  };

  const handleToggleMaximize = () => {
    setCustomDrawerHeight(null);
    setBarSize((prev) => (prev === 'maximized' ? 'default' : 'maximized'));
  };

  const handleResizeMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startY = e.clientY;
    const baseHeight =
      customDrawerHeight ??
      (barSize === 'maximized' ? MAXIMIZED_DRAWER_HEIGHT : DEFAULT_DRAWER_HEIGHT);

    const onMouseMove = (moveEvent: MouseEvent) => {
      const deltaY = startY - moveEvent.clientY;
      const nextHeight = Math.max(
        MIN_DRAWER_HEIGHT,
        Math.min(MAX_DRAWER_HEIGHT, baseHeight + deltaY),
      );
      setCustomDrawerHeight(nextHeight);
    };

    const onMouseUp = () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  const handleCopyResponse = async () => {
    if (!responseText.trim()) return;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(responseText);
        setCopiedAck(true);
        setTimeout(() => setCopiedAck(false), 2000);
      }
    } catch {
      // ignore clipboard failures
    }
  };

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
    if (activeTab?.canonicalContent) {
      const canonicalProse = extractCanonicalProseText(activeTab.canonicalContent);
      if (canonicalProse.trim()) return canonicalProse.slice(0, 6000);
    }
    if (activeTab?.cleanSnapshot) {
      return sanitizeSnapshotToPlainText(activeTab.cleanSnapshot).slice(0, 6000);
    }
    return '';
  }, [activeEditor, activeTab]);

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = prompt.trim();
    if (!trimmed || isStreaming) return;

    const validLiveSelection =
      liveSelection &&
      (!liveSelection.documentPath ||
        !activeTabPath ||
        liveSelection.documentPath === activeTabPath)
        ? liveSelection
        : null;

    const snapshot =
      validLiveSelection ||
      captureEditorSnapshot(activeEditor, currentBufferVersion, activeTabPath || undefined);

    const projectId = workspaceIndexSync.getCurrentProjectId() || undefined;
    const pinnedContext = useContextStore.getState().getCompiledContext();
    const docExcerpt = getActiveDocumentExcerpt();

    // Include excerpts of any other open tabs so unsaved/open documents are always visible
    const otherOpenTabBlocks: string[] = [];
    for (const tab of openTabs) {
      if (tab.path === activeTabPath) continue;
      let tabText = '';
      if (tab.canonicalContent) {
        tabText = extractCanonicalProseText(tab.canonicalContent);
      } else if (tab.cleanSnapshot) {
        tabText = sanitizeSnapshotToPlainText(tab.cleanSnapshot);
      }
      if (tabText.trim()) {
        otherOpenTabBlocks.push(
          `=== OPEN WORKSPACE TAB: ${tab.path} ===\n${tabText.trim().slice(0, 2500)}`,
        );
      }
    }
    const combinedExplicitContext = [pinnedContext, ...otherOpenTabBlocks]
      .filter((s) => s && s.trim().length > 0)
      .join('\n\n');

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

    const isStaleOrAborted = () =>
      controller.signal.aborted || abortControllerRef.current !== controller;

    await streamInteract(
      {
        prompt: trimmed,
        project_id: projectId,
        conversation_id: activeConversationId,
        mode,
        allow_web_search: allowWebSearch,
        explicit_context: combinedExplicitContext || undefined,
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
          if (isStaleOrAborted()) return;
          setIntentInfo(intent);
        },
        onContextManifest: (ctxManifest) => {
          if (isStaleOrAborted()) return;
          setManifest(ctxManifest);
        },
        onWebSources: (sources) => {
          if (isStaleOrAborted()) return;
          setWebSources(sources);
        },
        onMemorySaved: (mem) => {
          if (isStaleOrAborted()) return;
          setSavedMemory(mem);
          workspaceIndexSync.notifyChange();
        },
        onProposal: (prop) => {
          if (isStaleOrAborted()) return;
          const targetSnap = {
            ...snapshot,
            originalText: prop.original_text || snapshot.originalText,
            documentPath: prop.document_path || activeTabPath || undefined,
            bufferVersion: useProposalStore.getState().currentBufferVersion,
          };
          mountProposal(targetSnap, prop.proposed_text);
        },
        onToken: (token) => {
          if (isStaleOrAborted()) return;
          setResponseText((prev) => prev + token);
        },
        onDone: (fullText, meta) => {
          if (isStaleOrAborted()) return;
          abortControllerRef.current = null;
          setIsStreaming(false);
          setPrompt('');
          useChatStore
            .getState()
            .recordInteractionTurn(trimmed, fullText, meta?.conversation_id);
        },
        onError: (err) => {
          if (isStaleOrAborted()) return;
          abortControllerRef.current = null;
          setIsStreaming(false);
          setErrorText(err.message || 'Failed to complete AI interaction.');
        },
        onAbort: () => {
          if (abortControllerRef.current === controller) {
            abortControllerRef.current = null;
          }
          setIsStreaming(false);
        },
      },
      controller.signal,
    );
  };

  const handleMountAsProposal = () => {
    if (!responseText.trim()) return;
    const validLiveSelection =
      liveSelection &&
      (!liveSelection.documentPath ||
        !activeTabPath ||
        liveSelection.documentPath === activeTabPath)
        ? liveSelection
        : null;
    const snap =
      validLiveSelection ||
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

  const hasDrawerContent = Boolean(
    responseText || errorText || isStreaming || savedMemory || webSources.length > 0
  );
  const resolvedDrawerMaxHeight =
    customDrawerHeight ??
    (barSize === 'maximized' ? MAXIMIZED_DRAWER_HEIGHT : DEFAULT_DRAWER_HEIGHT);

  if (barSize === 'minimized') {
    return (
      <div
        data-testid="bottom-ai-bar"
        className="no-print pointer-events-none absolute bottom-4 right-5 z-30 flex justify-end"
      >
        <button
          type="button"
          data-testid="bottom-ai-minimized-pill"
          onClick={handleRestore}
          title="Restore AI Interaction Bar (Ctrl+K)"
          className="pointer-events-auto cursor-pointer inline-flex items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 px-4 py-2 text-xs font-medium text-[var(--text-primary)] shadow-lg backdrop-blur-md transition-all hover:border-[var(--accent-primary)]/50 hover:shadow-xl"
        >
          <Sparkles size={15} className="text-[var(--accent-primary)]" />
          <span>Ask AI</span>
          {isStreaming ? (
            <span
              className="h-2 w-2 rounded-full bg-[var(--accent-primary)] animate-pulse"
              title="Generating response..."
            />
          ) : hasDrawerContent ? (
            <span
              className="h-2 w-2 rounded-full bg-emerald-400"
              title="Response ready"
            />
          ) : null}
          <kbd className="ml-0.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-primary)]/60 px-1.5 py-0.5 text-[10px] font-mono text-[var(--text-muted)]">
            Ctrl+K
          </kbd>
        </button>
      </div>
    );
  }

  return (
    <div
      data-testid="bottom-ai-bar"
      className="no-print pointer-events-none absolute bottom-3 left-0 right-0 z-30 flex flex-col items-center px-4"
    >
      <div
        data-testid="bottom-ai-container"
        className={`pointer-events-auto w-full ${
          barSize === 'maximized' ? 'max-w-5xl' : 'max-w-3xl'
        } flex flex-col rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 shadow-xl backdrop-blur-md transition-[max-width] duration-200`}
      >
        {/* Expandable Response & Citation Drawer */}
        {isDrawerOpen && hasDrawerContent && (
          <>
            {/* Top Drag-Resize Handle */}
            <div
              data-testid="bottom-ai-resize-handle"
              onMouseDown={handleResizeMouseDown}
              title="Drag vertically to resize response drawer"
              className="group flex h-3 w-full cursor-ns-resize items-center justify-center rounded-t-2xl hover:bg-[var(--accent-subtle)]/50 transition-colors"
            >
              <span className="h-1 w-10 rounded-full bg-[var(--border-subtle)] group-hover:bg-[var(--accent-primary)]/70 transition-colors" />
            </div>

            <div
              data-testid="bottom-ai-drawer"
              style={{ maxHeight: `${resolvedDrawerMaxHeight}px` }}
              className="border-b border-[var(--border-subtle)] px-4 pb-3 pt-1 overflow-y-auto text-xs text-[var(--text-primary)] space-y-2.5"
            >
              {/* Header bar: Intent + Context Manifest badges + Maximize/Close */}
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
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={handleToggleMaximize}
                    className="cursor-pointer inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--accent-subtle)] hover:text-[var(--text-primary)] transition-colors"
                    title={barSize === 'maximized' ? 'Restore default size' : 'Maximize AI bar'}
                  >
                    {barSize === 'maximized' ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsDrawerOpen(false)}
                    className="cursor-pointer inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--accent-subtle)] hover:text-[var(--text-primary)] transition-colors"
                    title="Collapse response drawer"
                  >
                    <X size={14} />
                  </button>
                </div>
              </div>

              {/* Error display */}
              {errorText && (
                <div className="text-red-400 bg-red-500/10 border border-red-500/20 rounded-md px-3 py-2">
                  {errorText}
                </div>
              )}

              {/* Streaming or Completed Text */}
              {isStreaming && !responseText && !errorText && (
                <div
                  data-testid="bottom-ai-thinking"
                  className="flex items-center gap-2 py-1 text-xs text-[var(--text-secondary)]"
                >
                  <span className="h-2 w-2 rounded-full bg-[var(--accent-primary)] animate-pulse" />
                  <span>Analyzing workspace context and generating response...</span>
                </div>
              )}

              {responseText && (
                <div
                  data-testid="bottom-ai-response-text"
                  className="whitespace-pre-wrap text-[13px] leading-relaxed text-[var(--text-primary)] select-text"
                >
                  {responseText}
                </div>
              )}

              {/* Web Citations */}
              {webSources.length > 0 && (
                <div
                  data-testid="bottom-ai-web-sources"
                  className="pt-2 border-t border-[var(--border-subtle)] flex flex-wrap gap-1.5"
                >
                  {webSources.map((src, idx) => (
                    <a
                      key={`${src.url}-${idx}`}
                      href={src.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[var(--bg-surface)] hover:bg-[var(--accent-subtle)] text-[11px] text-[var(--accent-primary)] border border-[var(--border-subtle)] transition-colors"
                      title={src.snippet}
                    >
                      <Globe size={11} />
                      <span className="truncate max-w-[200px]">{src.title}</span>
                      <ExternalLink size={10} />
                    </a>
                  ))}
                </div>
              )}

              {/* Action Footer */}
              {!isStreaming && responseText && (
                <div className="flex items-center justify-end flex-wrap gap-2 pt-1.5">
                  <button
                    type="button"
                    data-testid="bottom-ai-copy-btn"
                    onClick={handleCopyResponse}
                    className="cursor-pointer inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md text-[11px] font-medium bg-[var(--bg-surface)] hover:bg-[var(--accent-subtle)] text-[var(--text-secondary)] border border-[var(--border-subtle)] transition-colors"
                  >
                    {copiedAck ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
                    {copiedAck ? 'Copied' : 'Copy'}
                  </button>
                  <button
                    type="button"
                    data-testid="bottom-ai-mount-proposal-btn"
                    onClick={handleMountAsProposal}
                    className="cursor-pointer inline-flex items-center gap-1.5 h-7 px-3 rounded-md text-[11px] font-medium bg-[var(--bg-surface)] hover:bg-[var(--accent-subtle)] text-[var(--text-primary)] border border-[var(--border-subtle)] transition-colors"
                  >
                    <Wand2 size={12} />
                    Open in Proposal Review
                  </button>
                  <button
                    type="button"
                    data-testid="bottom-ai-save-canon-btn"
                    onClick={handleSaveResponseToCanon}
                    disabled={canonSavedAck}
                    className="cursor-pointer inline-flex items-center gap-1.5 h-7 px-3 rounded-md text-[11px] font-medium bg-[var(--bg-surface)] hover:bg-[var(--accent-subtle)] text-[var(--text-secondary)] border border-[var(--border-subtle)] disabled:opacity-60 transition-colors"
                  >
                    {canonSavedAck ? <Check size={12} className="text-emerald-400" /> : <BookmarkPlus size={12} />}
                    {canonSavedAck ? 'Saved to Canon' : 'Save to Canon'}
                  </button>
                </div>
              )}
            </div>
          </>
        )}

        {/* Two-Row Gemini-Style Composer */}
        <form onSubmit={handleSubmit} className="flex flex-col gap-2 px-3.5 py-2.5">
          {/* Row 1: Sparkle + Spacious Prompt Input + Window Controls */}
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--accent-subtle)] text-[var(--accent-primary)]">
              <Sparkles size={14} />
            </div>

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
              className="flex-1 min-w-0 bg-transparent py-1 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            />

            {prompt && !isStreaming && (
              <button
                type="button"
                onClick={() => setPrompt('')}
                className="cursor-pointer inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--accent-subtle)] hover:text-[var(--text-primary)] transition-colors"
                title="Clear prompt"
              >
                <X size={13} />
              </button>
            )}

            <div className="flex items-center gap-1 shrink-0 border-l border-[var(--border-subtle)] pl-2">
              <button
                type="button"
                data-testid="bottom-ai-maximize-btn"
                onClick={handleToggleMaximize}
                aria-label={barSize === 'maximized' ? 'Restore AI bar size' : 'Maximize AI bar'}
                title={barSize === 'maximized' ? 'Restore default size' : 'Maximize AI bar'}
                className="cursor-pointer inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--accent-subtle)] hover:text-[var(--text-primary)] transition-colors"
              >
                {barSize === 'maximized' ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
              </button>
              <button
                type="button"
                data-testid="bottom-ai-minimize-btn"
                onClick={handleMinimize}
                aria-label="Minimize AI bar"
                title="Minimize AI bar"
                className="cursor-pointer inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--accent-subtle)] hover:text-[var(--text-primary)] transition-colors"
              >
                <Minus size={14} />
              </button>
            </div>
          </div>

          {/* Row 2: Scope, Mode, Web Toggle, Drawer Toggle, and Primary Action */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 flex-wrap">
              {/* Live Scope Pill */}
              <span
                data-testid="bottom-ai-scope-pill"
                title={
                  hasSelection
                    ? `Selected: "${liveSelection!.originalText.slice(0, 140)}"`
                    : activeTabPath || 'Workspace Scope'
                }
                className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full text-[11px] font-medium shrink-0 border ${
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
                    <span className="max-w-[140px] truncate">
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
                className="cursor-pointer h-7 bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)] rounded-full px-2.5 text-[11px] font-medium focus:outline-none focus:border-[var(--accent-primary)] shrink-0"
              >
                {MODE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>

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
                className={`cursor-pointer inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full text-[11px] font-medium border transition-colors shrink-0 ${
                  allowWebSearch
                    ? 'bg-sky-500/15 text-sky-400 border-sky-500/40'
                    : 'bg-[var(--bg-surface)] text-[var(--text-muted)] border-[var(--border-subtle)] hover:text-[var(--text-secondary)]'
                }`}
              >
                <Globe size={12} />
                <span>{allowWebSearch ? 'Web On' : 'Web'}</span>
              </button>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {/* Drawer Toggle if previous response exists */}
              {(responseText || errorText) && !isStreaming && (
                <button
                  type="button"
                  data-testid="bottom-ai-drawer-toggle"
                  onClick={() => setIsDrawerOpen((prev) => !prev)}
                  className="cursor-pointer inline-flex items-center gap-1 h-7 px-2.5 rounded-full text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--text-primary)] border border-[var(--border-subtle)] transition-colors"
                  title={isDrawerOpen ? 'Hide response' : 'Show response'}
                >
                  {isDrawerOpen ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
                  <span>{isDrawerOpen ? 'Hide' : 'Response'}</span>
                </button>
              )}

              {/* Submit / Stop Button */}
              {isStreaming ? (
                <button
                  type="button"
                  data-testid="bottom-ai-stop-btn"
                  onClick={handleStop}
                  className="cursor-pointer inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full text-xs font-medium bg-red-500/20 text-red-400 hover:bg-red-500/30 transition-colors shrink-0"
                >
                  <Square size={12} />
                  <span>Stop</span>
                </button>
              ) : (
                <button
                  type="submit"
                  data-testid="bottom-ai-submit-btn"
                  disabled={!prompt.trim()}
                  className="cursor-pointer inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full text-xs font-medium bg-[var(--accent-primary)] text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40 transition-opacity shrink-0"
                >
                  <Send size={12} />
                  <span>Run</span>
                </button>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
