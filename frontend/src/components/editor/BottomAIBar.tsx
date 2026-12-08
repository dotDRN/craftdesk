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
  Paperclip,
  AlertCircle,
  Zap,
  Loader2,
  ShieldAlert,
} from 'lucide-react';
import {
  streamInteract,
  streamInteractContinue,
  type ContextManifestPayload,
  type WebSourceItem,
  type IntentEventPayload,
  type SavedMemoryPayload,
  type ToolCallEventPayload,
  type AwaitingToolResultsPayload,
} from '../../api/aiClient';
import { useProposalStore } from '../../stores/useProposalStore';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { useContextStore } from '../../stores/useContextStore';
import { useChatStore } from '../../stores/useChatStore';
import { useAIPermissionsStore } from '../../stores/useAIPermissionsStore';
import { useAIAgentStore } from '../../stores/useAIAgentStore';
import { useUIStore } from '../../stores/useUIStore';
import { workspaceIndexSync } from '../../core/filesystem/WorkspaceIndexSync';
import { buildWorkspaceContext } from '../../core/context/buildWorkspaceContext';
import { ContextPreviewDialog } from '../context/ContextPreviewDialog';
import { captureEditorSnapshot } from '../../types/selection';
import {
  captureDocumentBlocks,
  selectBlocksForPrompt,
} from '../../core/editor/DocumentBlockIndexer';
import { toolExecutorRegistry } from '../../core/agent/ToolExecutorRegistry';
import '../../core/agent/WorkspaceFileCommandExecutor';

type BarSizeMode = 'minimized' | 'default' | 'maximized';
type TransitionAnim = 'minimized-to-expanded' | 'expanded-to-minimized' | null;

const DEFAULT_DRAWER_HEIGHT = 260;
const MAXIMIZED_DRAWER_HEIGHT = 460;
const MIN_DRAWER_HEIGHT = 140;
const MAX_DRAWER_HEIGHT = 620;

export const BottomAIBar: React.FC = () => {
  const [prompt, setPrompt] = useState('');
  const [allowWebSearch, setAllowWebSearch] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [responseText, setResponseText] = useState('');
  const [errorText, setErrorText] = useState<string | null>(null);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [barSize, setBarSize] = useState<BarSizeMode>('default');
  const [transitionAnim, setTransitionAnim] = useState<TransitionAnim>(null);
  const [collapseSnapshot, setCollapseSnapshot] = useState<{
    width?: number;
    height?: number;
    wasMaximized: boolean;
  } | null>(null);
  const [customDrawerHeight, setCustomDrawerHeight] = useState<number | null>(null);
  const [isResizing, setIsResizing] = useState(false);
  const [copiedAck, setCopiedAck] = useState(false);
  const [intentInfo, setIntentInfo] = useState<IntentEventPayload | null>(null);
  const [manifest, setManifest] = useState<ContextManifestPayload | null>(null);
  const [webSources, setWebSources] = useState<WebSourceItem[]>([]);
  const [savedMemory, setSavedMemory] = useState<SavedMemoryPayload | null>(null);
  const [canonSavedAck, setCanonSavedAck] = useState(false);
  const [isContextPreviewOpen, setIsContextPreviewOpen] = useState(false);

  const attachedFiles = useContextStore((state) => state.attachedFiles);
  const contextError = useContextStore((state) => state.error);
  const clearContextError = useContextStore((state) => state.clearError);
  const importExternalFiles = useContextStore((state) => state.importExternalFiles);

  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const previousExpandedSizeRef = useRef<'default' | 'maximized'>('default');
  const pendingFocusRef = useRef(false);
  const barHistoryRef = useRef<Array<{ role: 'user' | 'assistant'; content: string }>>([]);

  const liveSelection = useProposalStore((state) => state.liveSelection);
  const activeEditor = useProposalStore((state) => state.activeEditor);
  const currentBufferVersion = useProposalStore((state) => state.currentBufferVersion);
  const mountProposal = useProposalStore((state) => state.mountProposal);

  const activeTabPath = useWorkspaceStore((state) => state.activeTabPath);
  const openTabs = useWorkspaceStore((state) => state.openTabs);
  const activeTab = openTabs.find((t) => t.path === activeTabPath);

  const turboMode = useAIPermissionsStore((state) => state.turboMode);
  const agentSteps = useAIAgentStore((state) => state.steps);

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
    useAIAgentStore.getState().cancelAllConfirmations();
    setIsStreaming(false);
  }, []);

  const restoreFromMinimized = useCallback(() => {
    if (barSize !== 'minimized') return;
    pendingFocusRef.current = true;
    setCollapseSnapshot(null);
    setTransitionAnim('minimized-to-expanded');
    setBarSize(previousExpandedSizeRef.current);
  }, [barSize]);

  // Global Ctrl+K / Cmd+K shortcut to restore & focus the Universal AI Bar
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (barSize === 'minimized') {
          restoreFromMinimized();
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
  }, [barSize, isDrawerOpen, isStreaming, handleStop, restoreFromMinimized]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    };
  }, []);

  const handleMinimize = () => {
    if (barSize !== 'minimized') {
      const rect = containerRef.current?.getBoundingClientRect();
      setCollapseSnapshot({
        width: rect && rect.width > 0 ? rect.width : undefined,
        height: rect && rect.height > 0 ? rect.height : undefined,
        wasMaximized: barSize === 'maximized',
      });
      previousExpandedSizeRef.current = barSize;
      setTransitionAnim('expanded-to-minimized');
      setBarSize('minimized');
    }
  };

  const handleToggleMaximize = () => {
    setCustomDrawerHeight(null);
    setTransitionAnim(null);
    setBarSize((prev) => (prev === 'maximized' ? 'default' : 'maximized'));
  };

  const handleResizeMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsResizing(true);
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
      setIsResizing(false);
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
    const wsCtx = buildWorkspaceContext({ activeEditor, proseMode: 'prose' });
    // Read-only snapshot of AI Chat for background context; Interaction Bar maintains its own separate history
    const chatRefMessages = useChatStore
      .getState()
      .messages.slice(-10)
      .map((m) => ({ role: m.role, content: m.content }));
    const localBarHistory = barHistoryRef.current.slice(-6);

    const blockSnapshot = captureDocumentBlocks(activeEditor, currentBufferVersion);
    const hasBlockSnapshot = blockSnapshot.blocks.length > 0;
    const selectedPromptBlocks = hasBlockSnapshot
      ? selectBlocksForPrompt(blockSnapshot, 4000)
      : null;
    const workspaceTree = useWorkspaceStore.getState().getCompactWorkspaceTree?.() || [];
    const permSnapshot = useAIPermissionsStore.getState().getConfigSnapshot();

    setIsStreaming(true);
    setIsDrawerOpen(true);
    setResponseText('');
    setErrorText(null);
    setIntentInfo(null);
    setManifest(null);
    setWebSources([]);
    setSavedMemory(null);
    setCanonSavedAck(false);
    useAIAgentStore.getState().startRun();

    const controller = new AbortController();
    abortControllerRef.current = controller;

    const isStaleOrAborted = () =>
      controller.signal.aborted || abortControllerRef.current !== controller;

    let turnToolCalls: ToolCallEventPayload[] = [];
    let awaitingContinuation: AwaitingToolResultsPayload | null = null;
    let finalFullText = '';
    let turnHadError = false;

    const buildCallbacks = () => ({
      onIntent: (intent: IntentEventPayload) => {
        if (isStaleOrAborted()) return;
        setIntentInfo(intent);
      },
      onContextManifest: (ctxManifest: ContextManifestPayload) => {
        if (isStaleOrAborted()) return;
        setManifest(ctxManifest);
      },
      onWebSources: (sources: WebSourceItem[]) => {
        if (isStaleOrAborted()) return;
        setWebSources(sources);
      },
      onMemorySaved: (mem: SavedMemoryPayload) => {
        if (isStaleOrAborted()) return;
        setSavedMemory(mem);
        workspaceIndexSync.notifyChange();
      },
      onProposal: (prop: any) => {
        if (isStaleOrAborted()) return;
        const targetSnap = {
          ...snapshot,
          originalText: prop.original_text || snapshot.originalText,
          documentPath: prop.document_path || activeTabPath || undefined,
          bufferVersion: useProposalStore.getState().currentBufferVersion,
        };
        mountProposal(targetSnap, prop.proposed_text);
      },
      onToolCall: (tc: ToolCallEventPayload) => {
        if (isStaleOrAborted()) return;
        turnToolCalls.push(tc);
      },
      onAwaitingToolResults: (payload: AwaitingToolResultsPayload) => {
        if (isStaleOrAborted()) return;
        awaitingContinuation = payload;
        useAIAgentStore.getState().setRunId(payload.run_id);
      },
      onAgentStep: (stepEvt: any) => {
        if (isStaleOrAborted()) return;
        if (stepEvt?.status === 'error' && stepEvt?.message) {
          useAIAgentStore.getState().addStep({
            id: `err-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            toolName: stepEvt.tool_name || 'agent',
            label: stepEvt.message,
            status: 'error',
            timestamp: Date.now(),
          });
        }
      },
      onToken: (token: string) => {
        if (isStaleOrAborted()) return;
        setResponseText((prev) => prev + token);
      },
      onDone: (
        fullText: string,
      ) => {
        if (isStaleOrAborted()) return;
        finalFullText = fullText;
      },
      onError: (err: Error) => {
        if (isStaleOrAborted()) return;
        turnHadError = true;
        setErrorText(err.message || 'Failed to complete AI interaction.');
      },
      onAbort: () => {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
        setIsStreaming(false);
      },
    });

    await streamInteract(
      {
        prompt: trimmed,
        project_id: projectId,
        mode: 'agent',
        persist_to_chat: false,
        allow_web_search: allowWebSearch,
        explicit_context: wsCtx.combinedExplicitContext || undefined,
        messages: localBarHistory.length > 0 ? localBarHistory : undefined,
        chat_reference_messages: chatRefMessages.length > 0 ? chatRefMessages : undefined,
        execution_mode: permSnapshot.inFileEdits === 'review_first' ? 'review' : 'autonomous',
        permissions: permSnapshot as unknown as Record<string, unknown>,
        ...(workspaceTree.length > 0 ? { workspace_tree: workspaceTree } : {}),
        editor_scope: {
          document_path: activeTabPath || undefined,
          scope_type: hasSelection ? 'selection' : 'full_document',
          selected_text: snapshot.originalText || undefined,
          surrounding_before: snapshot.contextBefore || undefined,
          surrounding_after: snapshot.contextAfter || undefined,
          selection_start: snapshot.startOffset,
          selection_end: snapshot.endOffset,
          active_document_excerpt: wsCtx.activeDocumentExcerpt || undefined,
          buffer_version: currentBufferVersion,
          ...(selectedPromptBlocks
            ? {
                document_blocks: selectedPromptBlocks.blocksPayload,
                document_outline: selectedPromptBlocks.outlinePayload,
                total_blocks: blockSnapshot.blocks.length,
              }
            : {}),
          ...(blockSnapshot.cursorBlockId
            ? { cursor_block_id: blockSnapshot.cursorBlockId }
            : {}),
          ...(blockSnapshot.selectedBlockIds.length > 0
            ? { selected_block_ids: blockSnapshot.selectedBlockIds }
            : {}),
          is_empty_document: blockSnapshot.isEmptyDocument,
          document_style: blockSnapshot.documentStyle,
        },
      },
      buildCallbacks(),
      controller.signal,
    );

    // Execute any emitted tool calls & continue multi-step agent loop if awaiting results
    let currentStepSnapshot = blockSnapshot;
    while (!isStaleOrAborted() && !turnHadError) {
      const callsThisTurn = turnToolCalls;
      const pendingCont = awaitingContinuation as AwaitingToolResultsPayload | null;
      turnToolCalls = [];
      awaitingContinuation = null;

      let executedResults: Array<{
        call_id: string;
        tool_name: string;
        ok: boolean;
        result?: unknown;
        error?: string;
      }> = [];

      if (callsThisTurn.length > 0) {
        const propState = useProposalStore.getState();
        const wsState = useWorkspaceStore.getState();
        executedResults = await toolExecutorRegistry.executeBatch(
          callsThisTurn,
          {
            activeEditor: propState.activeEditor,
            activeTabPath: wsState.activeTabPath,
            bufferVersion: propState.currentBufferVersion,
            blockSnapshot: currentStepSnapshot.blocks,
          },
          controller.signal,
        );
        // Refresh block snapshot after edits for subsequent continuation turns
        currentStepSnapshot = captureDocumentBlocks(
          useProposalStore.getState().activeEditor,
          useProposalStore.getState().currentBufferVersion,
        );
      }

      if (!pendingCont || isStaleOrAborted()) {
        break;
      }

      await streamInteractContinue(
        {
          run_id: pendingCont.run_id,
          tool_results: executedResults,
        },
        buildCallbacks(),
        controller.signal,
      );
    }

    if (!isStaleOrAborted()) {
      const allSteps = useAIAgentStore.getState().steps;
      const completedLabels = allSteps
        .filter((s) => s.status === 'done')
        .map((s) => s.label)
        .filter(Boolean);
      const failedSteps = allSteps.filter((s) => s.status === 'error');
      const skippedSteps = allSteps.filter((s) => s.status === 'skipped');
      const isGenericAck =
        !finalFullText.trim() ||
        finalFullText.trim() === 'Applied edits directly to the document.' ||
        finalFullText.trim().startsWith('Executed ') ||
        finalFullText.trim().startsWith('Completed ');

      if (failedSteps.length > 0 && completedLabels.length === 0) {
        const errDetail = failedSteps.map((s) => s.detail || s.label).join(' • ');
        setErrorText(errDetail);
        if (isGenericAck) {
          setResponseText('');
          finalFullText = '';
        }
      } else if (skippedSteps.length > 0 && completedLabels.length === 0 && isGenericAck) {
        const skipSummary = skippedSteps
          .map((s) => `${s.label} (${s.detail || 'cancelled'})`)
          .join(' • ');
        setResponseText(skipSummary);
        finalFullText = skipSummary;
      } else if (!turnHadError && completedLabels.length > 0 && isGenericAck) {
        const receipt = completedLabels.join(' • ');
        setResponseText(receipt);
        finalFullText = receipt;
      }

      abortControllerRef.current = null;
      setIsStreaming(false);
      useAIAgentStore.getState().finishRun(turnHadError ? 'error' : 'completed');
      if (!turnHadError) {
        setPrompt('');
        barHistoryRef.current = [
          ...barHistoryRef.current.slice(-10),
          { role: 'user', content: trimmed },
          ...(finalFullText ? [{ role: 'assistant' as const, content: finalFullText }] : []),
        ];
      }
    }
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
    responseText ||
      errorText ||
      isStreaming ||
      savedMemory ||
      webSources.length > 0 ||
      agentSteps.length > 0,
  );
  const resolvedDrawerMaxHeight =
    customDrawerHeight ??
    (barSize === 'maximized' ? MAXIMIZED_DRAWER_HEIGHT : DEFAULT_DRAWER_HEIGHT);

  if (barSize === 'minimized') {
    const collapseSizeStyle =
      collapseSnapshot?.width && collapseSnapshot?.height
        ? {
            width: `${collapseSnapshot.width}px`,
            height: `${collapseSnapshot.height}px`,
          }
        : undefined;

    return (
      <div
        data-testid="bottom-ai-bar"
        className="no-print pointer-events-none absolute bottom-3 left-0 right-0 z-30 flex flex-col items-center px-4"
      >
        {transitionAnim === 'expanded-to-minimized' && (
          <div
            aria-hidden="true"
            data-testid="bottom-ai-collapse-ghost"
            style={collapseSizeStyle}
            onAnimationEnd={() => {
              setCollapseSnapshot(null);
              setTransitionAnim((prev) => (prev === 'expanded-to-minimized' ? null : prev));
            }}
            className={`pointer-events-none absolute bottom-0 ${
              collapseSizeStyle
                ? ''
                : `w-full ${collapseSnapshot?.wasMaximized ? 'max-w-5xl' : 'max-w-3xl'} h-24`
            } rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 shadow-xl backdrop-blur-md animate-gemini-bar-collapse`}
          />
        )}
        <button
          type="button"
          data-testid="bottom-ai-minimized-pill"
          onClick={restoreFromMinimized}
          aria-label="Restore AI Interaction Bar (Ctrl+K)"
          title="Restore AI Interaction Bar (Ctrl+K)"
          className={`pointer-events-auto cursor-pointer relative inline-flex items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] shadow-lg backdrop-blur-md transition-[border-color,box-shadow,transform] duration-200 hover:border-[var(--accent-primary)]/50 hover:shadow-xl hover:scale-[1.03] active:scale-[0.97] ${
            transitionAnim === 'expanded-to-minimized' ? 'animate-gemini-pill-enter' : ''
          }`}
        >
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--accent-subtle)] text-[var(--accent-primary)]">
            <Sparkles size={14} aria-hidden="true" />
          </span>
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
          <kbd className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/80 px-1.5 py-0.5 text-[10px] font-mono text-[var(--text-muted)]">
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
        ref={containerRef}
        data-testid="bottom-ai-container"
        onAnimationEnd={() =>
          setTransitionAnim((prev) => (prev === 'minimized-to-expanded' ? null : prev))
        }
        className={`pointer-events-auto w-full ${
          barSize === 'maximized' ? 'max-w-5xl' : 'max-w-3xl'
        } flex flex-col rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 shadow-xl backdrop-blur-md transition-[max-width,box-shadow] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          transitionAnim === 'minimized-to-expanded' ? 'animate-gemini-bar-expand' : ''
        }`}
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
              className={`border-b border-[var(--border-subtle)] px-4 pb-3 pt-1 overflow-y-auto text-xs text-[var(--text-primary)] space-y-2.5 ${
                isResizing ? '' : 'transition-[max-height] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]'
              }`}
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

              {/* Agent Action Steps Feed */}
              {agentSteps.length > 0 && (
                <div
                  data-testid="bottom-ai-agent-steps"
                  className="flex flex-wrap gap-1.5 pt-1"
                >
                  {agentSteps.map((step) => (
                    <span
                      key={step.id}
                      data-testid={`agent-step-pill-${step.status}`}
                      title={step.detail || step.label}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                        step.status === 'done'
                          ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/30'
                          : step.status === 'error'
                            ? 'bg-red-500/10 text-red-400 border-red-500/30'
                            : step.status === 'awaiting_confirmation'
                              ? 'bg-amber-500/10 text-amber-500 border-amber-500/30'
                              : step.status === 'skipped'
                                ? 'bg-[var(--bg-canvas)] text-[var(--text-muted)] border-[var(--border-subtle)]'
                                : 'bg-[var(--accent-subtle)] text-[var(--accent-primary)] border-[var(--accent-primary)]/30'
                      }`}
                    >
                      {step.status === 'done' && <Check size={10} />}
                      {step.status === 'running' && <Loader2 size={10} className="animate-spin" />}
                      {step.status === 'awaiting_confirmation' && <ShieldAlert size={10} />}
                      {step.status === 'error' && <AlertCircle size={10} />}
                      <span className="max-w-[220px] truncate">{step.label}</span>
                    </span>
                  ))}
                </div>
              )}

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
                  {agentSteps.length === 0 && (
                    <button
                      type="button"
                      data-testid="bottom-ai-mount-proposal-btn"
                      onClick={handleMountAsProposal}
                      className="cursor-pointer inline-flex items-center gap-1.5 h-7 px-3 rounded-md text-[11px] font-medium bg-[var(--bg-surface)] hover:bg-[var(--accent-subtle)] text-[var(--text-primary)] border border-[var(--border-subtle)] transition-colors"
                    >
                      <Wand2 size={12} />
                      Open in Proposal Review
                    </button>
                  )}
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
          {contextError && (
            <div
              role="alert"
              data-testid="bottom-ai-context-error"
              className="flex items-center justify-between gap-2 px-2.5 py-1 rounded-md bg-red-500/10 border border-red-500/20 text-red-400 text-[11px]"
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <AlertCircle size={12} className="shrink-0" />
                <span className="truncate">{contextError}</span>
              </div>
              <button
                type="button"
                onClick={clearContextError}
                aria-label="Dismiss context error"
                className="p-0.5 hover:opacity-80 cursor-pointer shrink-0"
              >
                <X size={11} />
              </button>
            </div>
          )}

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
                hasSelection
                  ? 'Tell AI how to edit this selection, or manage files... (Ctrl+K)'
                  : 'Tell AI to write, edit, format this file, or manage workspace files... (Ctrl+K)'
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

              {/* Attach File to Universal Context */}
              <button
                type="button"
                data-testid="bottom-ai-attach-btn"
                onClick={() => importExternalFiles()}
                title="Attach file (.docx, .md, .txt, .rtf, .html) to AI context"
                className="cursor-pointer inline-flex items-center gap-1 h-7 px-2.5 rounded-full text-[11px] font-medium border bg-[var(--bg-surface)] text-[var(--text-muted)] border-[var(--border-subtle)] hover:text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] transition-colors shrink-0"
              >
                <Paperclip size={12} />
                <span>Attach</span>
              </button>

              {/* Attached Context Files Indicator */}
              {attachedFiles.length > 0 && (
                <button
                  type="button"
                  data-testid="bottom-ai-context-pill"
                  onClick={() => setIsContextPreviewOpen(true)}
                  title="Inspect attached & pinned context files"
                  className="cursor-pointer inline-flex items-center gap-1 h-7 px-2.5 rounded-full text-[11px] font-medium border bg-[var(--accent-subtle)] text-[var(--accent-primary)] border-[var(--accent-primary)]/30 hover:opacity-90 transition-opacity shrink-0"
                >
                  <FileText size={11} />
                  <span>
                    {attachedFiles.length} {attachedFiles.length === 1 ? 'file' : 'files'}
                  </span>
                </button>
              )}

              {/* Turbo Full-Authority Indicator */}
              {turboMode && (
                <button
                  type="button"
                  data-testid="bottom-ai-turbo-badge"
                  onClick={() => useUIStore.getState().setActiveDestination('settings')}
                  title="Turbo Mode active: AI executes all file actions without confirmation. Click to manage in Settings."
                  className="cursor-pointer inline-flex items-center gap-1 h-7 px-2.5 rounded-full text-[11px] font-semibold border bg-amber-500/15 text-amber-500 border-amber-500/40 hover:bg-amber-500/20 transition-colors shrink-0"
                >
                  <Zap size={11} />
                  <span>Turbo</span>
                </button>
              )}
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

      <ContextPreviewDialog
        isOpen={isContextPreviewOpen}
        onClose={() => setIsContextPreviewOpen(false)}
      />
    </div>
  );
};
