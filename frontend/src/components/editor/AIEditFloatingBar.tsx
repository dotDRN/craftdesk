import React, { useEffect } from 'react';
import { Sparkles, Check, GitCompare, RotateCcw, X } from 'lucide-react';
import { useAIAgentStore } from '../../stores/useAIAgentStore';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { extractCanonicalPlainText } from '../../features/formats/CanonicalDocument';
import { WordDiffView } from '../proposal/WordDiffView';

export const AIEditFloatingBar: React.FC = () => {
  const activeEditSession = useAIAgentStore((s) => s.activeEditSession);
  const isDiffModalOpen = useAIAgentStore((s) => s.isDiffModalOpen);
  const undoNotice = useAIAgentStore((s) => s.undoNotice);
  const keepChanges = useAIAgentStore((s) => s.keepChanges);
  const undoAllChanges = useAIAgentStore((s) => s.undoAllChanges);
  const openDiffModal = useAIAgentStore((s) => s.openDiffModal);
  const closeDiffModal = useAIAgentStore((s) => s.closeDiffModal);
  const clearUndoNotice = useAIAgentStore((s) => s.clearUndoNotice);

  const activeTabPath = useWorkspaceStore((s) => s.activeTabPath);

  useEffect(() => {
    if (!undoNotice) return;
    const t = setTimeout(() => clearUndoNotice(), 2500);
    return () => clearTimeout(t);
  }, [undoNotice, clearUndoNotice]);

  const matchesActiveDoc = Boolean(
    activeEditSession &&
      (!activeEditSession.documentPath ||
        !activeTabPath ||
        activeEditSession.documentPath === activeTabPath),
  );

  const beforeText = activeEditSession
    ? extractCanonicalPlainText(activeEditSession.beforeCanonical)
    : '';
  const afterText = activeEditSession
    ? extractCanonicalPlainText(activeEditSession.afterCanonical)
    : '';

  return (
    <>
      {undoNotice && (
        <div
          role="status"
          data-testid="ai-edit-undo-toast"
          className="no-print pointer-events-auto flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] shadow-lg"
        >
          <RotateCcw size={13} className="text-[var(--accent-primary)]" />
          <span>{undoNotice}</span>
        </div>
      )}

      {matchesActiveDoc && activeEditSession && (
        <div
          data-testid="ai-edit-floating-bar"
          className="no-print pointer-events-auto flex items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 px-3.5 py-1.5 text-xs shadow-lg backdrop-blur-md"
        >
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[var(--status-success-bg)] text-[var(--status-success)]">
            <Sparkles size={12} />
          </span>
          <span className="font-medium text-[var(--text-primary)] whitespace-nowrap">
            AI applied {activeEditSession.appliedCount}{' '}
            {activeEditSession.appliedCount === 1 ? 'edit' : 'edits'}
          </span>
          <span className="text-[var(--border-subtle)]">|</span>

          <button
            type="button"
            data-testid="ai-edit-keep-btn"
            onClick={keepChanges}
            className="cursor-pointer inline-flex items-center gap-1 rounded-full bg-[var(--status-success)] hover:opacity-90 px-2.5 py-1 text-[11px] font-semibold text-white transition-opacity"
          >
            <Check size={12} />
            <span>Accept</span>
          </button>

          <button
            type="button"
            data-testid="ai-edit-diff-btn"
            onClick={openDiffModal}
            className="cursor-pointer inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:bg-[var(--accent-subtle)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] transition-colors"
          >
            <GitCompare size={12} />
            <span>View Diff</span>
          </button>

          <button
            type="button"
            data-testid="ai-edit-undo-btn"
            onClick={undoAllChanges}
            className="cursor-pointer inline-flex items-center gap-1 rounded-full border border-[var(--status-error-border)] bg-[var(--status-error-bg)] hover:opacity-90 px-2.5 py-1 text-[11px] font-semibold text-[var(--status-error)] transition-opacity"
          >
            <RotateCcw size={12} />
            <span>Undo</span>
          </button>
        </div>
      )}

      {isDiffModalOpen && activeEditSession && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="AI Changes Diff Review"
          data-testid="ai-edit-diff-modal"
          className="no-print pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg-overlay)] p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-2xl max-h-[82vh] flex flex-col rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60">
              <div className="flex items-center gap-2">
                <GitCompare size={16} className="text-[var(--accent-primary)]" />
                <h3 className="text-sm font-semibold">
                  AI Document Changes ({activeEditSession.appliedCount}{' '}
                  {activeEditSession.appliedCount === 1 ? 'edit' : 'edits'})
                </h3>
              </div>
              <button
                type="button"
                onClick={closeDiffModal}
                aria-label="Close diff preview"
                className="cursor-pointer p-1 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--accent-subtle)]"
              >
                <X size={16} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4">
              <WordDiffView
                original={beforeText}
                proposed={afterText}
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50 p-3.5 text-sm leading-relaxed"
              />
            </div>

            <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60">
              <button
                type="button"
                data-testid="ai-diff-undo-btn"
                onClick={undoAllChanges}
                className="cursor-pointer inline-flex items-center gap-1.5 rounded-md border border-[var(--status-error-border)] bg-[var(--status-error-bg)] hover:opacity-90 px-3 py-1.5 text-xs font-semibold text-[var(--status-error)] transition-opacity"
              >
                <RotateCcw size={13} />
                <span>Undo</span>
              </button>
              <button
                type="button"
                data-testid="ai-diff-keep-btn"
                onClick={keepChanges}
                className="cursor-pointer inline-flex items-center gap-1.5 rounded-md bg-[var(--status-success)] hover:opacity-90 px-3.5 py-1.5 text-xs font-semibold text-white transition-opacity"
              >
                <Check size={13} />
                <span>Accept Changes</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
