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
  MessageSquare,
  Pin,
  RotateCcw,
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
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { useContextStore } from '../../stores/useContextStore';
import { useChatStore } from '../../stores/useChatStore';
import { useAIPermissionsStore } from '../../stores/useAIPermissionsStore';
import { useAIAgentStore } from '../../stores/useAIAgentStore';
import { useInteractionBarStore } from '../../stores/useInteractionBarStore';
import { useUIStore } from '../../stores/useUIStore';
import { formatResetCountdown, useProviderStore } from '../../stores/useProviderStore';
import { ModelPickerPopover } from '../ai/ModelPickerPopover';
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

export interface BottomAIBarProps {
  docked?: boolean;
}

export const BottomAIBar: React.FC<BottomAIBarProps> = ({ docked = false }) => {
  const [prompt, setPrompt] = useState('');
  const [activePromptText, setActivePromptText] = useState('');
  const [allowWebSearch, setAllowWebSearch] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [responseText, setResponseText] = useState('');
  const [errorText, setErrorText] = useState<string | null>(null);
  const [showResultInline, setShowResultInline] = useState(false);
  const [barSize, setBarSize] = useState<BarSizeMode>('default');
  const [transitionAnim, setTransitionAnim] = useState<TransitionAnim>(null);
  const [collapseSnapshot, setCollapseSnapshot] = useState<{
    width?: number;
    height?: number;
    wasMaximized: boolean;
  } | null>(null);
  const [copiedAck, setCopiedAck] = useState(false);
  const [intentInfo, setIntentInfo] = useState<IntentEventPayload | null>(null);
  const [manifest, setManifest] = useState<ContextManifestPayload | null>(null);
  const [webSources, setWebSources] = useState<WebSourceItem[]>([]);
  const [savedMemory, setSavedMemory] = useState<SavedMemoryPayload | null>(null);
  const [canonSavedAck, setCanonSavedAck] = useState(false);
  const [isContextPreviewOpen, setIsContextPreviewOpen] = useState(false);
  const [liveStatusText, setLiveStatusText] = useState<string | null>(null);
  const [switchedNotice, setSwitchedNotice] = useState<string | null>(null);

  const providers = useProviderStore((s) => s.providers);
  const hasAnyAvailableModel = useProviderStore((s) => s.hasAnyAvailableModel);
  const earliestResetAt = useProviderStore((s) => s.earliestResetAt);
  const earliestResetModel = useProviderStore((s) => s.earliestResetModel);

  const attachedFiles = useContextStore((state) => state.attachedFiles);
  const contextError = useContextStore((state) => state.error);
  const clearContextError = useContextStore((state) => state.clearError);
  const importExternalFiles = useContextStore((state) => state.importExternalFiles);

  const barTurns = useInteractionBarStore((s) => s.turns);
  const tempAttachments = useInteractionBarStore((s) => s.tempAttachments);
  const includeChatContext = useInteractionBarStore((s) => s.includeChatContext);
  const attachTempFile = useInteractionBarStore((s) => s.attachTempFile);
  const removeTempFile = useInteractionBarStore((s) => s.removeTempFile);
  const promoteTempFileToPin = useInteractionBarStore((s) => s.promoteTempFileToPin);
  const setIncludeChatContext = useInteractionBarStore((s) => s.setIncludeChatContext);

  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const previousExpandedSizeRef = useRef<'default' | 'maximized'>('default');
  const pendingFocusRef = useRef(false);
  const prevTabPathRef = useRef<string | null | undefined>(undefined);
  const prevProjectKeyRef = useRef<string | undefined>(undefined);

  const liveSelection = useProposalStore((state) => state.liveSelection);
  const activeEditor = useProposalStore((state) => state.activeEditor);
  const currentBufferVersion = useProposalStore((state) => state.currentBufferVersion);
  const mountProposal = useProposalStore((state) => state.mountProposal);

  const activeTabPath = useWorkspaceStore((state) => state.activeTabPath);
  const openTabs = useWorkspaceStore((state) => state.openTabs);
  const activeProjectId = useWorkspaceStore((state) => state.activeProjectId);
  const rootPath = useWorkspaceStore((state) => state.rootPath);
  const activeTab = openTabs.find((t) => t.path === activeTabPath);

  const turboMode = useAIPermissionsStore((state) => state.turboMode);
  const agentSteps = useAIAgentStore((state) => state.steps);
  const agentStatus = useAIAgentStore((state) => state.status);

  const isRunning =
    isStreaming || agentStatus === 'running' || agentStatus === 'awaiting_confirmation';
  const isRememberCommand = /^(?:remember|save\s+(?:to\s+)?canon|canon|rule)\b/i.test(
    prompt.trim(),
  );
  const allModelsExhausted = providers.length > 0 && !hasAnyAvailableModel;
  const isAiLocked = allModelsExhausted && !isRememberCommand;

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
    const agentState = useAIAgentStore.getState();
    if (agentState.status === 'running' || agentState.status === 'awaiting_confirmation') {
      agentState.finishRun('completed');
    }
    setIsStreaming(false);
    setShowResultInline(true);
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
        } else if (!isRunning) {
          inputRef.current?.focus();
        }
      } else if (e.key === 'Escape') {
        if (isRunning) {
          e.preventDefault();
          handleStop();
        } else if (showResultInline) {
          setShowResultInline(false);
        } else if (barSize === 'maximized') {
          setBarSize('default');
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [barSize, showResultInline, isRunning, handleStop, restoreFromMinimized]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    };
  }, []);

  // Isolate Interaction Bar session when switching/closing projects
  useEffect(() => {
    const projectKey = `${activeProjectId || ''}::${rootPath || ''}`;
    if (prevProjectKeyRef.current === undefined) {
      prevProjectKeyRef.current = projectKey;
      return;
    }
    if (prevProjectKeyRef.current === projectKey) return;
    prevProjectKeyRef.current = projectKey;

    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    useInteractionBarStore.getState().resetSession(activeTabPath);
    setPrompt('');
    setActivePromptText('');
    setResponseText('');
    setErrorText(null);
    setLiveStatusText(null);
    setSwitchedNotice(null);
    setIntentInfo(null);
    setManifest(null);
    setWebSources([]);
    setSavedMemory(null);
    setCanonSavedAck(false);
    setIsStreaming(false);
    setShowResultInline(false);
  }, [activeProjectId, rootPath, activeTabPath]);

  // Reset Interaction Bar temporary session when switching active document/tab
  useEffect(() => {
    if (prevTabPathRef.current === undefined) {
      prevTabPathRef.current = activeTabPath;
      return;
    }
    if (prevTabPathRef.current === activeTabPath) return;
    prevTabPathRef.current = activeTabPath;

    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    useInteractionBarStore.getState().resetSession(activeTabPath);
    setActivePromptText('');
    setResponseText('');
    setErrorText(null);
    setLiveStatusText(null);
    setSwitchedNotice(null);
    setIntentInfo(null);
    setManifest(null);
    setWebSources([]);
    setSavedMemory(null);
    setCanonSavedAck(false);
    setIsStreaming(false);
    setShowResultInline(false);
  }, [activeTabPath]);

  const handleClearBarSession = () => {
    useInteractionBarStore.getState().resetSession(activeTabPath);
    setResponseText('');
    setErrorText(null);
    setLiveStatusText(null);
    setSwitchedNotice(null);
    setIntentInfo(null);
    setManifest(null);
    setWebSources([]);
    setSavedMemory(null);
    setCanonSavedAck(false);
    setShowResultInline(false);
  };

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
    setTransitionAnim(null);
    setBarSize((prev) => (prev === 'maximized' ? 'default' : 'maximized'));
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
    if (!trimmed || isRunning || isAiLocked) return;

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
    const barStoreState = useInteractionBarStore.getState();
    const wantsChatRef = barStoreState.includeChatContext || /@chat\b/i.test(trimmed);
    const chatRefMessages = wantsChatRef
      ? useChatStore
          .getState()
          .messages.slice(-8)
          .map((m) => ({ role: m.role, content: m.content }))
      : [];
    const localBarHistory = barStoreState.getHistoryMessages();
    const barTempContext = [
      wsCtx.temporaryContext,
      barStoreState.getCompiledTempContext(),
    ]
      .filter((s) => s && s.trim().length > 0)
      .join('\n\n');

    const blockSnapshot = captureDocumentBlocks(activeEditor, currentBufferVersion);
    const hasBlockSnapshot = blockSnapshot.blocks.length > 0;
    const selectedPromptBlocks = hasBlockSnapshot
      ? selectBlocksForPrompt(blockSnapshot, 4000)
      : null;
    const workspaceTree = useWorkspaceStore.getState().getCompactWorkspaceTree?.() || [];
    const permSnapshot = useAIPermissionsStore.getState().getConfigSnapshot();

    setActivePromptText(trimmed);
    setIsStreaming(true);
    setShowResultInline(false);
    setResponseText('');
    setErrorText(null);
    setLiveStatusText(null);
    setSwitchedNotice(null);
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
      onStatus: (statusEvt: { phase: string; message: string }) => {
        if (isStaleOrAborted()) return;
        setLiveStatusText(statusEvt.message || null);
      },
      onModelSwitched: (sw: { to_model: string; reason: string }) => {
        if (isStaleOrAborted()) return;
        setSwitchedNotice(`Switched to ${sw.to_model} (${sw.reason})`);
      },
      onQuotaUpdate: (q: any) => {
        useProviderStore.getState().applyQuotaUpdate(q);
      },
      onIntent: (intent: IntentEventPayload) => {
        if (isStaleOrAborted()) return;
        setIntentInfo(intent);
      },
      onContextManifest: (ctxManifest: ContextManifestPayload) => {
        if (isStaleOrAborted()) return;
        setManifest(ctxManifest);
        useInteractionBarStore.getState().setLastContextManifest(ctxManifest);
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
      onDone: (fullText: string) => {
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

    const barModelOpt = useProviderStore.getState().resolveSurfaceModel('interaction_bar');

    await streamInteract(
      {
        prompt: trimmed,
        project_id: projectId,
        mode: 'agent',
        persist_to_chat: false,
        include_recent_chat: wantsChatRef,
        allow_web_search: allowWebSearch,
        ...(barModelOpt
          ? { provider_id: barModelOpt.provider.id, model: barModelOpt.model }
          : {}),
        explicit_context: wsCtx.combinedExplicitContext || undefined,
        temporary_context: barTempContext || undefined,
        messages: localBarHistory.length > 0 ? localBarHistory : undefined,
        chat_reference_messages: chatRefMessages.length > 0 ? chatRefMessages : undefined,
        execution_mode: permSnapshot.inFileEdits === 'review_first' ? 'review' : 'autonomous',
        permissions: permSnapshot as unknown as Record<string, unknown>,
        ...(workspaceTree.length > 0 ? { workspace_tree: workspaceTree } : {}),
        editor_scope: {
          document_path: activeTabPath || undefined,
          scope_type: hasSelection ? 'selection' : 'full_document',
          selected_text: snapshot.originalText || undefined,
          // Skip redundant active-doc excerpts/surrounding text when structured document_blocks are present
          surrounding_before: hasBlockSnapshot ? undefined : snapshot.contextBefore || undefined,
          surrounding_after: hasBlockSnapshot ? undefined : snapshot.contextAfter || undefined,
          selection_start: snapshot.startOffset,
          selection_end: snapshot.endOffset,
          active_document_excerpt: hasBlockSnapshot ? undefined : wsCtx.activeDocumentExcerpt || undefined,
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
          project_id: projectId,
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
      setLiveStatusText(null);
      useAIAgentStore.getState().finishRun(turnHadError ? 'error' : 'completed');

      const hasEditSession = Boolean(useAIAgentStore.getState().activeEditSession);
      if (turnHadError || !hasEditSession || finalFullText.trim()) {
        setShowResultInline(true);
      } else {
        setShowResultInline(false);
      }

      if (!turnHadError) {
        setPrompt('');
        useInteractionBarStore.getState().recordTurn({
          prompt: trimmed,
          receipt: finalFullText || (completedLabels.length > 0 ? completedLabels.join(' • ') : 'Completed.'),
          editStatus: hasEditSession ? 'applied' : 'answered',
        });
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

  const hasResultContent = Boolean(
    responseText || errorText || savedMemory || webSources.length > 0,
  );

  const outerWrapperClass = docked
    ? 'no-print pointer-events-none w-full flex flex-col items-center'
    : 'no-print pointer-events-none absolute bottom-3 left-0 right-0 z-30 flex flex-col items-center px-4';

  if (barSize === 'minimized') {
    const collapseSizeStyle =
      collapseSnapshot?.width && collapseSnapshot?.height
        ? {
            width: `${collapseSnapshot.width}px`,
            height: `${collapseSnapshot.height}px`,
          }
        : undefined;

    return (
      <div data-testid="bottom-ai-bar" className={outerWrapperClass}>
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
          {isRunning ? (
            <span
              className="h-2 w-2 rounded-full bg-[var(--accent-primary)] animate-pulse"
              title="Running AI tasks..."
            />
          ) : hasResultContent ? (
            <span
              className="h-2 w-2 rounded-full bg-[var(--status-success)]"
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
    <div data-testid="bottom-ai-bar" className={outerWrapperClass}>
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
        {/* INLINE RUNNING STATE (replaces composer while active; no pop-up drawer, input strictly locked) */}
        {isRunning ? (
          <div
            data-testid="bottom-ai-running-state"
            className="px-4 py-3 space-y-2.5 text-xs text-[var(--text-primary)]"
          >
            {/* Active Task Header + Stop */}
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--accent-subtle)] text-[var(--accent-primary)]">
                  <Loader2 size={14} className="animate-spin" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-[var(--text-primary)] truncate">
                      {activePromptText || 'Running AI task...'}
                    </span>
                    {intentInfo && (
                      <span
                        data-testid="bottom-ai-intent-badge"
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider bg-[var(--accent-subtle)] text-[var(--accent-text)] shrink-0"
                      >
                        <Wand2 size={10} />
                        {intentInfo.capability}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)] truncate">
                    {agentStatus === 'awaiting_confirmation'
                      ? 'Waiting for your confirmation...'
                      : liveStatusText ||
                        agentSteps.find((s) => s.status === 'running')?.label ||
                        'Analyzing workspace context and executing tasks...'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                data-testid="bottom-ai-stop-btn"
                onClick={handleStop}
                className="cursor-pointer inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full text-xs font-semibold bg-[var(--status-error-bg)] text-[var(--status-error)] border border-[var(--status-error-border)] hover:opacity-90 transition-opacity shrink-0"
              >
                <Square size={11} className="fill-current" />
                <span>Stop</span>
              </button>
            </div>

            {/* Inline Agent Task Steps */}
            {agentSteps.length > 0 && (
              <div
                data-testid="bottom-ai-agent-steps"
                className="flex flex-wrap gap-1.5 pl-9"
              >
                {agentSteps.map((step) => (
                  <span
                    key={step.id}
                    data-testid={`agent-step-pill-${step.status}`}
                    title={step.detail || step.label}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                      step.status === 'done'
                        ? 'bg-[var(--status-success-bg)] text-[var(--status-success)] border-[var(--status-success-border)]'
                        : step.status === 'error'
                          ? 'bg-[var(--status-error-bg)] text-[var(--status-error)] border-[var(--status-error-border)]'
                          : step.status === 'awaiting_confirmation'
                            ? 'bg-[var(--status-warning-bg)] text-[var(--status-warning)] border-[var(--status-warning-border)]'
                            : step.status === 'skipped'
                              ? 'bg-[var(--bg-canvas)] text-[var(--text-muted)] border-[var(--border-subtle)]'
                              : 'bg-[var(--accent-subtle)] text-[var(--accent-text)] border-[var(--accent-primary)]/30'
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

            {/* Inline Streaming Output Preview */}
            {responseText && (
              <div
                data-testid="bottom-ai-response-text"
                className="ml-9 max-h-36 overflow-y-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 px-3 py-2 whitespace-pre-wrap text-[12px] leading-relaxed text-[var(--text-primary)] select-text"
              >
                {responseText}
              </div>
            )}
          </div>
        ) : (
          <>
            {/* Compact Inline Result Section (contained cleanly inside the bar, no pop-up drawer) */}
            {showResultInline && hasResultContent && (
              <div
                data-testid="bottom-ai-inline-result"
                className="border-b border-[var(--border-subtle)] px-4 py-2.5 max-h-56 overflow-y-auto text-xs text-[var(--text-primary)] space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center flex-wrap gap-1.5">
                    {intentInfo && (
                      <span
                        data-testid="bottom-ai-intent-badge"
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider bg-[var(--accent-subtle)] text-[var(--accent-text)]"
                      >
                        <Wand2 size={10} />
                        {intentInfo.capability}
                      </span>
                    )}
                    {manifest && manifest.sources.length > 0 && (
                      <span
                        data-testid="bottom-ai-manifest-badge"
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] bg-[var(--bg-canvas)] text-[var(--text-secondary)] border border-[var(--border-subtle)]"
                        title={manifest.sources.map((s) => `${s.source_type}: ${s.label}`).join('\n')}
                      >
                        <Layers size={10} />
                        {manifest.sources.length} memory sources ({manifest.total_tokens} tok
                        {typeof manifest.usage_percent === 'number' ? ` • ${Math.round(manifest.usage_percent)}%` : ''})
                      </span>
                    )}
                    {savedMemory && (
                      <span
                        data-testid="bottom-ai-canon-saved-badge"
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-[var(--status-success-bg)] text-[var(--status-success)] border border-[var(--status-success-border)]"
                      >
                        <Check size={10} />
                        Canon Updated: {savedMemory.subject}
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowResultInline(false)}
                    className="cursor-pointer inline-flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--accent-subtle)] hover:text-[var(--text-primary)] transition-colors"
                    title="Dismiss result"
                    aria-label="Dismiss result"
                  >
                    <X size={13} />
                  </button>
                </div>

                {agentSteps.length > 0 && (
                  <div data-testid="bottom-ai-agent-steps" className="flex flex-wrap gap-1.5">
                    {agentSteps.map((step) => (
                      <span
                        key={step.id}
                        data-testid={`agent-step-pill-${step.status}`}
                        title={step.detail || step.label}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                          step.status === 'done'
                            ? 'bg-[var(--status-success-bg)] text-[var(--status-success)] border-[var(--status-success-border)]'
                            : step.status === 'error'
                              ? 'bg-[var(--status-error-bg)] text-[var(--status-error)] border-[var(--status-error-border)]'
                              : 'bg-[var(--bg-canvas)] text-[var(--text-muted)] border-[var(--border-subtle)]'
                        }`}
                      >
                        {step.status === 'done' && <Check size={10} />}
                        {step.status === 'error' && <AlertCircle size={10} />}
                        <span className="max-w-[220px] truncate">{step.label}</span>
                      </span>
                    ))}
                  </div>
                )}

                {errorText && (
                  <div className="text-[var(--status-error)] bg-[var(--status-error-bg)] border border-[var(--status-error-border)] rounded-md px-3 py-2">
                    {errorText}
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
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[var(--bg-canvas)] hover:bg-[var(--accent-subtle)] text-[11px] text-[var(--accent-primary)] border border-[var(--border-subtle)] transition-colors"
                        title={src.snippet}
                      >
                        <Globe size={11} />
                        <span className="truncate max-w-[200px]">{src.title}</span>
                        <ExternalLink size={10} />
                      </a>
                    ))}
                  </div>
                )}

                {responseText && (
                  <div className="flex items-center justify-end flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      data-testid="bottom-ai-copy-btn"
                      onClick={handleCopyResponse}
                      className="cursor-pointer inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md text-[11px] font-medium bg-[var(--bg-canvas)] hover:bg-[var(--accent-subtle)] text-[var(--text-secondary)] border border-[var(--border-subtle)] transition-colors"
                    >
                      {copiedAck ? (
                        <Check size={12} className="text-[var(--status-success)]" />
                      ) : (
                        <Copy size={12} />
                      )}
                      {copiedAck ? 'Copied' : 'Copy'}
                    </button>
                    {agentSteps.length === 0 && (
                      <button
                        type="button"
                        data-testid="bottom-ai-mount-proposal-btn"
                        onClick={handleMountAsProposal}
                        className="cursor-pointer inline-flex items-center gap-1.5 h-7 px-3 rounded-md text-[11px] font-medium bg-[var(--bg-canvas)] hover:bg-[var(--accent-subtle)] text-[var(--text-primary)] border border-[var(--border-subtle)] transition-colors"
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
                      className="cursor-pointer inline-flex items-center gap-1.5 h-7 px-3 rounded-md text-[11px] font-medium bg-[var(--bg-canvas)] hover:bg-[var(--accent-subtle)] text-[var(--text-secondary)] border border-[var(--border-subtle)] disabled:opacity-60 transition-colors"
                    >
                      {canonSavedAck ? (
                        <Check size={12} className="text-[var(--status-success)]" />
                      ) : (
                        <BookmarkPlus size={12} />
                      )}
                      {canonSavedAck ? 'Saved to Canon' : 'Save to Canon'}
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Two-Row Gemini-Style Composer */}
            <form onSubmit={handleSubmit} className="flex flex-col gap-2 px-3.5 py-2.5">
              {allModelsExhausted && (
                <div
                  role="status"
                  data-testid="bottom-ai-exhausted-banner"
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md bg-amber-500/10 border border-amber-500/30 text-amber-600 dark:text-amber-400 text-[11px]"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <AlertCircle size={12} className="shrink-0" />
                    <span className="truncate">
                      All AI models reached their limit
                      {earliestResetAt
                        ? ` · ${earliestResetModel || 'Next model'} resets in ${formatResetCountdown(earliestResetAt)}`
                        : ''}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => useUIStore.getState().setActiveDestination('settings')}
                    className="px-2 py-0.5 rounded bg-[var(--bg-surface)] border border-amber-500/40 text-[10px] font-medium hover:opacity-90 cursor-pointer shrink-0"
                  >
                    Open Settings
                  </button>
                </div>
              )}

              {switchedNotice && (
                <div
                  role="status"
                  data-testid="bottom-ai-switched-notice"
                  className="flex items-center justify-between gap-2 px-2.5 py-1 rounded-md bg-[var(--accent-subtle)] border border-[var(--accent-primary)]/30 text-[var(--accent-text)] text-[11px]"
                >
                  <span className="truncate">{switchedNotice}</span>
                  <button
                    type="button"
                    onClick={() => setSwitchedNotice(null)}
                    aria-label="Dismiss model switch notice"
                    className="p-0.5 hover:opacity-80 cursor-pointer shrink-0"
                  >
                    <X size={11} />
                  </button>
                </div>
              )}

              {contextError && (
                <div
                  role="alert"
                  data-testid="bottom-ai-context-error"
                  className="flex items-center justify-between gap-2 px-2.5 py-1 rounded-md bg-[var(--status-error-bg)] border border-[var(--status-error-border)] text-[var(--status-error)] text-[11px]"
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

              {/* Row 1: Sparkle + Prompt Input + Window Controls */}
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
                  className="flex-1 min-w-0 bg-transparent py-1 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                />

                {prompt && (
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

              {/* Temporary Interaction Bar Attachments */}
              {tempAttachments.length > 0 && (
                <div
                  data-testid="bottom-ai-temp-attachments"
                  className="flex items-center flex-wrap gap-1.5"
                >
                  {tempAttachments.map((file) => (
                    <span
                      key={file.path}
                      className="inline-flex items-center gap-1 h-6 px-2 rounded-full text-[11px] bg-[var(--bg-canvas)] text-[var(--text-primary)] border border-[var(--border-subtle)]"
                    >
                      <FileText size={10} className="text-[var(--accent-primary)] shrink-0" />
                      <span className="max-w-[130px] truncate font-medium" title={file.path}>
                        {file.name}
                      </span>
                      <span className="text-[9px] uppercase tracking-wider text-[var(--text-muted)]">
                        Temp
                      </span>
                      <button
                        type="button"
                        data-testid={`bottom-ai-pin-temp-${file.name}`}
                        onClick={() => promoteTempFileToPin(file.path)}
                        title={`Pin ${file.name} permanently to project`}
                        aria-label={`Pin ${file.name} permanently to project`}
                        className="p-0.5 rounded text-[var(--text-muted)] hover:text-[var(--accent-primary)] cursor-pointer"
                      >
                        <Pin size={10} />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeTempFile(file.path)}
                        title={`Remove ${file.name}`}
                        aria-label={`Remove ${file.name}`}
                        className="p-0.5 rounded text-[var(--text-muted)] hover:text-[var(--status-error)] cursor-pointer"
                      >
                        <X size={10} />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              {/* Row 2: Model Picker, Scope, Web Toggle, Attach, +Chat, Context, Turbo, Clear, and Run */}
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 flex-wrap">
                  <ModelPickerPopover surface="interaction_bar" compact dropUp />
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
                        : 'bg-[var(--bg-canvas)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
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
                        ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)] border-[var(--accent-primary)]/40'
                        : 'bg-[var(--bg-canvas)] text-[var(--text-muted)] border-[var(--border-subtle)] hover:text-[var(--text-secondary)]'
                    }`}
                  >
                    <Globe size={12} />
                    <span>{allowWebSearch ? 'Web On' : 'Web'}</span>
                  </button>

                  <button
                    type="button"
                    data-testid="bottom-ai-attach-btn"
                    onClick={() =>
                      importExternalFiles({
                        scope: 'temporary',
                        onAttach: attachTempFile,
                      })
                    }
                    title="Attach temporary file (.docx, .md, .txt, .rtf, .html) for this task"
                    className="cursor-pointer inline-flex items-center gap-1 h-7 px-2.5 rounded-full text-[11px] font-medium border bg-[var(--bg-canvas)] text-[var(--text-muted)] border-[var(--border-subtle)] hover:text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] transition-colors shrink-0"
                  >
                    <Paperclip size={12} />
                    <span>Attach</span>
                  </button>

                  <button
                    type="button"
                    data-testid="bottom-ai-chat-context-toggle"
                    onClick={() => setIncludeChatContext(!includeChatContext)}
                    title={
                      includeChatContext
                        ? 'AI Chat reference enabled for this bar session (click to isolate)'
                        : 'Optionally include recent AI Chat discussion in this bar request'
                    }
                    className={`cursor-pointer inline-flex items-center gap-1 h-7 px-2.5 rounded-full text-[11px] font-medium border transition-colors shrink-0 ${
                      includeChatContext
                        ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)] border-[var(--accent-primary)]/40'
                        : 'bg-[var(--bg-canvas)] text-[var(--text-muted)] border-[var(--border-subtle)] hover:text-[var(--text-secondary)]'
                    }`}
                  >
                    <MessageSquare size={11} />
                    <span>{includeChatContext ? '+ Chat On' : '+ Chat'}</span>
                  </button>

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

                  {turboMode && (
                    <button
                      type="button"
                      data-testid="bottom-ai-turbo-badge"
                      onClick={() => useUIStore.getState().setActiveDestination('settings')}
                      title="Turbo Mode active: AI executes all file actions without confirmation. Click to manage in Settings."
                      className="cursor-pointer inline-flex items-center gap-1 h-7 px-2.5 rounded-full text-[11px] font-semibold border bg-[var(--status-warning-bg)] text-[var(--status-warning)] border-[var(--status-warning-border)] hover:opacity-90 transition-opacity shrink-0"
                    >
                      <Zap size={11} />
                      <span>Turbo</span>
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {(barTurns.length > 0 || tempAttachments.length > 0) && (
                    <button
                      type="button"
                      data-testid="bottom-ai-clear-session-btn"
                      onClick={handleClearBarSession}
                      className="cursor-pointer inline-flex items-center gap-1 h-7 px-2.5 rounded-full text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--text-primary)] border border-[var(--border-subtle)] transition-colors"
                      title="Clear temporary Interaction Bar session & start a new task"
                    >
                      <RotateCcw size={11} />
                      <span>Clear</span>
                    </button>
                  )}

                  {hasResultContent && (
                    <button
                      type="button"
                      data-testid="bottom-ai-drawer-toggle"
                      onClick={() => setShowResultInline((prev) => !prev)}
                      className="cursor-pointer inline-flex items-center gap-1 h-7 px-2.5 rounded-full text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--accent-subtle)] hover:text-[var(--text-primary)] border border-[var(--border-subtle)] transition-colors"
                      title={showResultInline ? 'Hide result' : 'Show result'}
                    >
                      <span>{showResultInline ? 'Hide' : 'Response'}</span>
                    </button>
                  )}

                  <button
                    type="submit"
                    data-testid="bottom-ai-submit-btn"
                    disabled={!prompt.trim() || isAiLocked}
                    className="cursor-pointer inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full text-xs font-medium bg-[var(--accent-primary)] text-white hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-40 transition-colors shrink-0"
                  >
                    <Send size={12} />
                    <span>Run</span>
                  </button>
                </div>
              </div>
            </form>
          </>
        )}
      </div>

      <ContextPreviewDialog
        isOpen={isContextPreviewOpen}
        onClose={() => setIsContextPreviewOpen(false)}
      />
    </div>
  );
};
