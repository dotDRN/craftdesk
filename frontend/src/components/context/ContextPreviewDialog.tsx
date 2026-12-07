import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Copy, Check, FileText } from 'lucide-react';
import { useContextStore } from '../../stores/useContextStore';

export interface ContextPreviewDialogProps {
  isOpen: boolean;
  onClose: () => void;
}

export const ContextPreviewDialog: React.FC<ContextPreviewDialogProps> = ({
  isOpen,
  onClose,
}) => {
  const { attachedFiles, getCompiledContext, getTotalTokens } = useContextStore();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const compiledContext = getCompiledContext();
  const totalTokens = getTotalTokens();

  const handleCopy = async () => {
    if (!compiledContext) return;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(compiledContext);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }
    } catch (err) {
      console.error('Failed to copy compiled context', err);
    }
  };

  const dialogContent = (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="context-preview-title"
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-150"
    >
      <div className="bg-[var(--bg-surface)] text-[var(--text-primary)] rounded-xl shadow-2xl border border-[var(--border-subtle)] w-full max-w-2xl flex flex-col max-h-[85vh] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 bg-[var(--accent-subtle)] text-[var(--accent-primary)] rounded-md">
              <FileText className="w-4 h-4" />
            </div>
            <div>
              <h3 id="context-preview-title" className="text-sm font-semibold text-[var(--text-primary)]">
                Inspect AI Context Manifest
              </h3>
              <p className="text-2xs text-[var(--text-muted)]">
                {attachedFiles.length} {attachedFiles.length === 1 ? 'file' : 'files'} included • ~{totalTokens.toLocaleString()} tokens total
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="text-[var(--text-muted)] hover:text-[var(--text-primary)] p-1.5 rounded-md hover:bg-[var(--accent-subtle)] transition-colors cursor-pointer"
            title="Close (Escape)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <div className="text-xs text-[var(--text-secondary)]">
            Below is the exact text compiled from your pinned workspace notes, formatted and injected into the AI prompt template under the <code className="bg-[var(--bg-canvas)] px-1 py-0.5 rounded text-[var(--accent-text)] font-mono text-2xs border border-[var(--border-subtle)]">{`{{context}}`}</code> variable.
          </div>

          {compiledContext ? (
            <pre
              data-testid="compiled-context-preview"
              className="p-4 bg-[#16181C] text-[#E8EAED] rounded-lg font-mono text-xs leading-relaxed overflow-x-auto whitespace-pre-wrap select-text max-h-[50vh] border border-[var(--border-subtle)]"
            >
              {compiledContext}
            </pre>
          ) : (
            <div className="text-center py-12 text-[var(--text-muted)] text-xs italic bg-[var(--bg-canvas)]/50 rounded-lg border border-dashed border-[var(--border-subtle)]">
              No files are currently pinned to the AI context manifest.
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-5 py-3 border-t border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70">
          <span className="text-2xs text-[var(--text-muted)]">
            Char count: {compiledContext.length.toLocaleString()}
          </span>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!compiledContext}
              onClick={handleCopy}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:bg-[var(--accent-subtle)] disabled:opacity-40 disabled:cursor-not-allowed rounded-md transition-colors cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-500" />
                  <span className="text-emerald-500 font-medium">Copied!</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                  <span>Copy Text</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[var(--accent-primary)] hover:opacity-90 rounded-md transition-colors cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(dialogContent, document.body);
  }

  return dialogContent;
};
