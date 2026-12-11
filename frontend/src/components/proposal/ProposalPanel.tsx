import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Sparkles,
  CheckCheck,
  Eye,
  Maximize2,
  Minimize2,
  StopCircle,
  Check,
  X,
  RotateCcw,
  GitCompare,
  FileText,
  AlertCircle,
  AlertTriangle,
  Copy,
} from 'lucide-react';
import { useProposalStore } from '../../stores/useProposalStore';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { useChatStore } from '../../stores/useChatStore';
import { useProviderStore } from '../../stores/useProviderStore';
import { workspaceIndexSync } from '../../core/filesystem/WorkspaceIndexSync';
import { buildWorkspaceContext } from '../../core/context/buildWorkspaceContext';
import { APPLY_PROPOSAL_COMMAND } from '../editor/plugins/proposalCommands';
import { aiClient, type ContextManifestPayload } from '../../api/aiClient';
import { WordDiffView } from './WordDiffView';
import {
  computeProposalHunks,
  assembleAcceptedHunks,
  type ProposalHunk,
} from '../../core/diff/hunkDiff';
import type { SelectionSnapshot } from '../../types/selection';
import {
  EDITING_OPERATIONS,
  getOperationById,
  type OperationId,
} from '../../core/operations/OperationRegistry';

const OPERATION_ICONS: Record<
  OperationId,
  React.ComponentType<{ className?: string }>
> = {
  rewrite: Sparkles,
  grammar: CheckCheck,
  improve_description: Eye,
  expand: Maximize2,
  condense: Minimize2,
};

export interface ProposalPanelProps {
  onAcceptProposal?: (proposedText: string, snapshot: SelectionSnapshot) => void;
  onRejectProposal?: () => void;
  className?: string;
}

export const ProposalPanel: React.FC<ProposalPanelProps> = ({
  onAcceptProposal,
  onRejectProposal,
  className = '',
}) => {
  const {
    activeSnapshot,
    activeOperationId,
    setOperationId,
    isGenerating,
    proposedText,
    error,
    isPanelOpen,
    currentBufferVersion,
    activeEditor,
    setGenerating,
    appendToken,
    setProposedText,
    setError,
    closePanel,
    reset,
  } = useProposalStore();

  const [activeTab, setActiveTab] = useState<'diff' | 'clean'>('diff');
  const [customInstruction, setCustomInstruction] = useState('');
  const [copied, setCopied] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [hunks, setHunks] = useState<ProposalHunk[]>([]);
  const [ragManifest, setRagManifest] = useState<ContextManifestPayload | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const streamInitiatedForSnapshotRef = useRef<string | null>(null);

  const currentOp = getOperationById(activeOperationId) || EDITING_OPERATIONS[0];
  const OpIcon = OPERATION_ICONS[currentOp.id] || Sparkles;

  const isStale = Boolean(
    activeSnapshot && currentBufferVersion !== activeSnapshot.bufferVersion,
  );

  // Compute multi-paragraph hunks whenever finished proposal arrives
  useEffect(() => {
    if (!isGenerating && proposedText && activeSnapshot) {
      setHunks(computeProposalHunks(activeSnapshot.originalText, proposedText));
    } else {
      setHunks([]);
    }
  }, [isGenerating, proposedText, activeSnapshot]);

  const toggleHunk = (hunkIndex: number) => {
    setHunks((prev) =>
      prev.map((h) => (h.index === hunkIndex ? { ...h, accepted: !h.accepted } : h)),
    );
  };

  const startGeneration = useCallback(
    (targetOpId?: OperationId, instructionOverride?: string) => {
      if (!activeSnapshot) return;

      const opId = targetOpId || activeOperationId || 'rewrite';
      const effectiveInstruction =
        (instructionOverride !== undefined ? instructionOverride : customInstruction).trim() ||
        'Improve phrasing, prose rhythm, and sensory details.';

      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setGenerating(true);
      setProposedText('');
      setError(null);
      setRagManifest(null);

      const wsCtx = buildWorkspaceContext({ proseMode: 'prose' });

      const hasSurrounding = Boolean(
        activeSnapshot.contextBefore || activeSnapshot.contextAfter,
      );
      const surroundingText = hasSurrounding
        ? `[Surrounding Text]:\n${activeSnapshot.contextBefore || ''}\n[Selection]\n${activeSnapshot.contextAfter || ''}`
        : '';

      const fullContext = [
        surroundingText,
        wsCtx.combinedExplicitContext
          ? `[Attached Reference Notes]:\n${wsCtx.combinedExplicitContext}`
          : '',
      ]
        .filter(Boolean)
        .join('\n\n');

      const activeProjectId = workspaceIndexSync.getCurrentProjectId();
      const activeTabPath =
        activeSnapshot.documentPath || wsCtx.activeTabPath;
      const activeConvId = useChatStore.getState().activeConversationId;
      const barSelection = useProviderStore.getState().resolveSurfaceModel('interaction_bar');
      const isStaleOrAborted = () =>
        controller.signal.aborted || abortControllerRef.current !== controller;

      aiClient.streamRewrite(
        {
          selection: activeSnapshot.originalText,
          operation: opId,
          instruction: effectiveInstruction,
          context: fullContext || undefined,
          ...(barSelection
            ? { provider_id: barSelection.provider.id, model: barSelection.model }
            : {}),
          ...(activeProjectId ? { project_id: activeProjectId } : {}),
          ...(activeConvId ? { conversation_id: activeConvId } : {}),
          ...(activeProjectId && activeTabPath
            ? { active_doc_path: activeTabPath }
            : {}),
          ...(activeProjectId &&
          activeSnapshot.startOffset !== undefined &&
          activeSnapshot.endOffset !== undefined &&
          activeSnapshot.endOffset > activeSnapshot.startOffset
            ? {
                active_selection_start: activeSnapshot.startOffset,
                active_selection_end: activeSnapshot.endOffset,
              }
            : {}),
        },
        {
          onStart: () => {
            if (isStaleOrAborted()) return;
            setGenerating(true);
          },
          onModelSwitched: (sw) => {
            if (isStaleOrAborted()) return;
            setToastMessage(`Switched to ${sw.to_model} (${sw.reason})`);
            setTimeout(() => setToastMessage(null), 4000);
          },
          onQuotaUpdate: (q) => {
            useProviderStore.getState().applyQuotaUpdate(q);
          },
          onContextManifest: (manifest) => {
            if (isStaleOrAborted()) return;
            setRagManifest(manifest);
          },
          onToken: (token) => {
            if (isStaleOrAborted()) return;
            appendToken(token);
          },
          onDone: (fullText, meta) => {
            if (isStaleOrAborted()) return;
            setGenerating(false);
            setProposedText(fullText);
            if (meta?.conversation_id) {
              useChatStore.getState().syncActiveConversationId(meta.conversation_id);
            }
          },
          onError: (err) => {
            if (isStaleOrAborted()) return;
            setError(err.message);
            setGenerating(false);
          },
          onAbort: () => {
            setGenerating(false);
          },
        },
        controller.signal,
      );
    },
    [activeSnapshot, activeOperationId, customInstruction, setGenerating, setProposedText, setError, appendToken],
  );

  // Trigger stream when a new snapshot arrives and panel opens
  useEffect(() => {
    if (isPanelOpen && activeSnapshot) {
      const runKey = `${activeSnapshot.id}:${activeOperationId}`;
      if (
        streamInitiatedForSnapshotRef.current !== runKey &&
        !proposedText &&
        !isGenerating
      ) {
        streamInitiatedForSnapshotRef.current = runKey;
        startGeneration(activeOperationId);
      }
    } else if (!isPanelOpen) {
      streamInitiatedForSnapshotRef.current = null;
    }
  }, [isPanelOpen, activeSnapshot, activeOperationId, proposedText, isGenerating, startGeneration]);

  // Clean up abort controller on unmount
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const handleStop = () => {
    abortControllerRef.current?.abort();
    setGenerating(false);
  };

  const handleOperationChange = (newOpId: OperationId) => {
    if (newOpId === activeOperationId) return;
    abortControllerRef.current?.abort();
    setOperationId(newOpId);
    setProposedText('');
    setError(null);
    if (activeSnapshot) {
      streamInitiatedForSnapshotRef.current = `${activeSnapshot.id}:${newOpId}`;
      startGeneration(newOpId);
    }
  };

  const handleRetry = () => {
    if (activeSnapshot) {
      streamInitiatedForSnapshotRef.current = `${activeSnapshot.id}:${activeOperationId}`;
      startGeneration(activeOperationId);
    }
  };

  const handleCopyProposal = async () => {
    if (!proposedText) return;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(proposedText);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy proposal', err);
    }
  };

  const handleReject = useCallback(() => {
    abortControllerRef.current?.abort();
    if (activeEditor) {
      activeEditor.focus();
    }
    reset();
    onRejectProposal?.();
  }, [activeEditor, reset, onRejectProposal]);

  const handleAccept = useCallback(() => {
    if (!activeSnapshot || isGenerating || !proposedText || isStale) return;

    const finalProposed =
      hunks.length > 1 ? assembleAcceptedHunks(hunks) : proposedText;

    if (onAcceptProposal) {
      onAcceptProposal(finalProposed, activeSnapshot);
    }

    if (activeEditor) {
      activeEditor.dispatchCommand(APPLY_PROPOSAL_COMMAND, {
        proposedText: finalProposed,
        snapshot: activeSnapshot,
      });
      activeEditor.focus();
    }

    const { activeTabPath, markDirty } = useWorkspaceStore.getState();
    if (activeTabPath) {
      markDirty(activeTabPath, true);
    }

    setToastMessage('AI edit applied (Ctrl+Z to undo)');
    setTimeout(() => {
      setToastMessage(null);
    }, 3000);

    closePanel();
    reset();
  }, [
    activeSnapshot,
    isGenerating,
    proposedText,
    isStale,
    hunks,
    onAcceptProposal,
    activeEditor,
    closePanel,
    reset,
  ]);

  // Keyboard shortcut listener (Ctrl+Enter to accept, Escape to reject)
  useEffect(() => {
    if (!isPanelOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        handleAccept();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        handleReject();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isPanelOpen, handleAccept, handleReject]);

  return (
    <>
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 right-4 z-50 flex items-center gap-2 bg-[var(--bg-surface)] text-[var(--text-primary)] text-xs px-3.5 py-2.5 rounded-lg shadow-xl border border-[var(--border-subtle)] animate-in fade-in slide-in-from-bottom-2 duration-200"
        >
          <Check className="w-4 h-4 text-[var(--status-success)]" />
          <span className="font-medium">{toastMessage}</span>
        </div>
      )}

      {isPanelOpen && activeSnapshot && (
        <div
          role="dialog"
          aria-label="AI Proposal Review"
          className={`fixed bottom-8 right-8 w-120 max-w-[calc(100vw-2rem)] max-h-[85vh] flex flex-col bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-subtle)] rounded-xl shadow-2xl z-40 overflow-hidden animate-in fade-in slide-in-from-bottom-4 duration-200 ${className}`}
        >
          {/* Header */}
          <div className="flex items-center justify-between px-4 py-3 bg-[var(--bg-canvas)]/60 border-b border-[var(--border-subtle)]">
            <div className="flex items-center gap-2.5">
              <div className="p-1.5 bg-[var(--accent-subtle)] text-[var(--accent-primary)] rounded-md">
                <OpIcon className="w-4 h-4" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                    AI Proposal Review
                  </h3>
                  <span
                    data-testid="operation-badge"
                    className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--accent-subtle)] text-[var(--accent-text)] border border-[var(--border-subtle)]"
                  >
                    {currentOp.label}
                  </span>
                </div>
                <div className="flex items-center gap-2 mt-0.5">
                  <span className="text-2xs text-[var(--text-muted)]">
                    {isGenerating ? 'Streaming proposal...' : 'Review changes'}
                  </span>
                  <span className="text-[var(--border-subtle)] text-2xs">•</span>
                  <div className="flex items-center gap-1">
                    <label
                      htmlFor="operation-selector"
                      className="text-[10px] text-[var(--text-muted)] font-medium"
                    >
                      Op:
                    </label>
                    <select
                      id="operation-selector"
                      aria-label="Select editing operation"
                      value={activeOperationId}
                      disabled={isGenerating}
                      onChange={(e) =>
                        handleOperationChange(e.target.value as OperationId)
                      }
                      className="text-[11px] bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded px-1.5 py-0.5 text-[var(--text-primary)] font-medium hover:border-[var(--accent-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--accent-primary)] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {EDITING_OPERATIONS.map((op) => (
                        <option key={op.id} value={op.id}>
                          {op.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={handleReject}
              className="text-[var(--text-muted)] hover:text-[var(--text-primary)] p-1 rounded-md hover:bg-[var(--accent-subtle)] transition-colors cursor-pointer"
              title="Close (Escape)"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Custom Instruction Bar */}
          <div className="flex items-center gap-1.5 px-4 py-2 bg-[var(--bg-canvas)]/60 border-b border-[var(--border-subtle)]">
            <input
              type="text"
              data-testid="proposal-custom-instruction-input"
              aria-label="Custom editing instruction"
              value={customInstruction}
              disabled={isGenerating}
              onChange={(e) => setCustomInstruction(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  startGeneration(activeOperationId, customInstruction);
                }
              }}
              placeholder="Optional custom direction (e.g., 'Make tone more urgent')..."
              className="flex-1 min-w-0 text-xs bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded px-2.5 py-1 text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--border-focus)] disabled:opacity-50"
            />
            <button
              type="button"
              data-testid="proposal-custom-instruction-submit"
              disabled={isGenerating || !customInstruction.trim()}
              onClick={() => startGeneration(activeOperationId, customInstruction)}
              className="px-2.5 py-1 text-[11px] font-medium text-[var(--accent-text)] bg-[var(--accent-subtle)] hover:opacity-90 border border-[var(--accent-primary)]/30 rounded transition-opacity disabled:opacity-40 cursor-pointer"
            >
              Refine
            </button>
          </div>

          {/* Tabs (when generation has produced output or finished) */}
          {!isGenerating && proposedText && (
            <div className="flex border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]/40 px-4 pt-2 gap-2 text-xs">
              <button
                type="button"
                onClick={() => setActiveTab('diff')}
                className={`flex items-center gap-1.5 pb-2 px-2 font-medium border-b-2 transition-colors cursor-pointer ${
                  activeTab === 'diff'
                    ? 'border-[var(--accent-primary)] text-[var(--accent-text)]'
                    : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <GitCompare className="w-3.5 h-3.5" />
                <span>Diff View</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('clean')}
                className={`flex items-center gap-1.5 pb-2 px-2 font-medium border-b-2 transition-colors cursor-pointer ${
                  activeTab === 'clean'
                    ? 'border-[var(--accent-primary)] text-[var(--accent-text)]'
                    : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Clean Proposal</span>
              </button>
            </div>
          )}

          {/* Content Area */}
          <div className="flex-1 overflow-y-auto p-4 min-h-36 max-h-96">
            {isStale && (
              <div
                role="alert"
                className="mb-3 p-3 bg-[var(--status-warning-bg)] border border-[var(--status-warning-border)] rounded-lg text-[var(--text-primary)] text-xs"
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-[var(--status-warning)] shrink-0 mt-0.5" />
                  <div className="flex-1">
                    <p className="font-semibold text-[var(--text-primary)]">
                      Document changed during generation.
                    </p>
                    <p className="mt-0.5 text-[var(--text-secondary)] leading-normal">
                      The targeted text was edited while this proposal was being created. Auto-apply is disabled to prevent text corruption. You can copy the proposal below to paste manually.
                    </p>
                  </div>
                </div>
                <div className="mt-2.5 flex justify-end">
                  <button
                    type="button"
                    onClick={handleCopyProposal}
                    className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] bg-[var(--bg-surface)] hover:bg-[var(--accent-subtle)] border border-[var(--border-subtle)] rounded-md transition-colors cursor-pointer"
                  >
                    {copied ? (
                      <Check className="w-3.5 h-3.5 text-[var(--status-success)]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copied ? 'Copied!' : 'Copy to Clipboard'}</span>
                  </button>
                </div>
              </div>
            )}

            {error ? (
              <div className="space-y-3">
                <div className="flex items-start gap-2.5 p-3 bg-[var(--status-error-bg)] border border-[var(--status-error-border)] rounded-lg text-[var(--status-error)] text-xs">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="flex-1">
                    <p className="font-semibold">Generation Failed</p>
                    <p className="mt-1">{error}</p>
                  </div>
                </div>
                {proposedText && (
                  <div className="font-serif text-sm text-[var(--text-primary)] leading-relaxed whitespace-pre-wrap bg-[var(--bg-canvas)]/50 p-3 rounded-lg border border-[var(--border-subtle)]">
                    {proposedText}
                  </div>
                )}
              </div>
            ) : isGenerating ? (
              <div>
                <div className="flex items-center gap-2 mb-3 text-xs text-[var(--accent-text)] font-medium">
                  <span className="relative flex h-2 w-2">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[var(--accent-primary)] opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-[var(--accent-primary)]"></span>
                  </span>
                  <span>Generating streaming proposal...</span>
                </div>
                <div className="font-serif text-sm text-[var(--text-primary)] leading-relaxed whitespace-pre-wrap bg-[var(--bg-canvas)]/50 p-3 rounded-lg border border-[var(--border-subtle)] min-h-24">
                  {proposedText || (
                    <span className="text-[var(--text-muted)] italic">
                      Connecting to AI provider...
                    </span>
                  )}
                </div>
              </div>
            ) : proposedText ? (
              <div className="space-y-3">
                {ragManifest && ragManifest.sources.length > 0 && (
                  <div
                    data-testid="proposal-rag-receipt"
                    className="flex items-center flex-wrap gap-1.5 p-2 rounded-lg bg-[var(--accent-subtle)]/60 border border-[var(--border-subtle)] text-[11px]"
                  >
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--accent-text)] mr-1">
                      Context Used ({ragManifest.retrieval_mode}):
                    </span>
                    {ragManifest.sources.map((src, idx) => (
                      <span
                        key={`${src.label}-${idx}`}
                        className="inline-flex items-center px-1.5 py-0.5 rounded bg-[var(--bg-surface)] text-[var(--accent-text)] border border-[var(--border-subtle)] text-[10px] font-medium"
                      >
                        {src.label}
                      </span>
                    ))}
                  </div>
                )}

                {activeTab === 'diff' ? (
                  hunks.length > 1 ? (
                    <div
                      data-testid="multi-hunk-diff-list"
                      className="space-y-2.5"
                    >
                      {hunks.map((hunk) => (
                        <div
                          key={hunk.id}
                          data-testid={`proposal-hunk-${hunk.index}`}
                          className={`rounded-lg border p-2.5 transition-colors ${
                            hunk.accepted
                              ? 'bg-[var(--bg-canvas)]/60 border-[var(--border-subtle)]'
                              : 'bg-[var(--bg-canvas)]/30 border-[var(--border-subtle)] opacity-60'
                          }`}
                        >
                          <div className="flex items-center justify-between mb-1.5 pb-1 border-b border-[var(--border-subtle)]">
                            <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-primary)] cursor-pointer select-none">
                              <input
                                type="checkbox"
                                data-testid={`hunk-checkbox-${hunk.index}`}
                                checked={hunk.accepted}
                                onChange={() => toggleHunk(hunk.index)}
                                className="rounded border-[var(--border-subtle)] accent-[var(--accent-primary)] cursor-pointer"
                              />
                              <span>Paragraph {hunk.index + 1}</span>
                            </label>
                            <span className="text-[10px] font-medium text-[var(--text-muted)]">
                              {hunk.accepted ? 'Include edit' : 'Keep original'}
                            </span>
                          </div>
                          <WordDiffView
                            original={hunk.originalText}
                            proposed={
                              hunk.accepted
                                ? hunk.proposedText
                                : hunk.originalText
                            }
                          />
                        </div>
                      ))}
                    </div>
                  ) : (
                    <WordDiffView
                      original={activeSnapshot.originalText}
                      proposed={proposedText}
                      className="bg-[var(--bg-canvas)]/50 text-[var(--text-primary)] p-3 rounded-lg border border-[var(--border-subtle)]"
                    />
                  )
                ) : (
                  <div className="font-serif text-sm text-[var(--text-primary)] leading-relaxed whitespace-pre-wrap bg-[var(--bg-canvas)]/50 p-3 rounded-lg border border-[var(--border-subtle)]">
                    {hunks.length > 1 ? assembleAcceptedHunks(hunks) : proposedText}
                  </div>
                )}
              </div>
            ) : (
              <div className="text-center py-6 text-[var(--text-muted)] text-xs">
                No proposal text available.
              </div>
            )}
          </div>

          {/* Footer Controls */}
          <div className="flex items-center justify-between px-4 py-3 bg-[var(--bg-canvas)]/60 border-t border-[var(--border-subtle)]">
            <div>
              {isGenerating ? (
                <button
                  type="button"
                  onClick={handleStop}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[var(--status-error)] bg-[var(--status-error-bg)] hover:opacity-90 border border-[var(--status-error-border)] rounded-md transition-opacity cursor-pointer"
                >
                  <StopCircle className="w-3.5 h-3.5" />
                  <span>Stop Generating</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleRetry}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] rounded-md transition-colors cursor-pointer"
                  title="Regenerate proposal"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                  <span>Retry</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleReject}
                className="px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:bg-[var(--accent-subtle)] rounded-md transition-colors cursor-pointer"
              >
                Reject <span className="text-[var(--text-muted)] font-mono text-2xs">(Esc)</span>
              </button>

              <button
                type="button"
                disabled={isGenerating || !proposedText || isStale}
                title={isStale ? 'Document changed during generation' : undefined}
                onClick={handleAccept}
                className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[var(--status-success)] hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed rounded-md shadow-xs transition-opacity cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Accept</span>
                <span className="opacity-80 font-mono text-2xs">(Ctrl+Enter)</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
