import React, { useState } from 'react';
import {
  Paperclip,
  X,
  Upload,
  Eye,
  AlertTriangle,
  AlertCircle,
  Trash2,
  FileText,
} from 'lucide-react';
import { useContextStore } from '../../stores/useContextStore';
import { ContextPreviewDialog } from './ContextPreviewDialog';

export interface ContextManifestProps {
  className?: string;
}

export const ContextManifest: React.FC<ContextManifestProps> = ({
  className = '',
}) => {
  const {
    attachedFiles,
    maxTokenLimit,
    error,
    loading,
    detachFile,
    clearContext,
    getTotalTokens,
    clearError,
    importExternalFiles,
  } = useContextStore();

  const [isPreviewOpen, setIsPreviewOpen] = useState(false);

  const totalTokens = getTotalTokens();
  const percentage = Math.min(100, Math.round((totalTokens / maxTokenLimit) * 100));
  const isOverBudget = totalTokens > maxTokenLimit;

  let progressColor = 'bg-[var(--status-success)]';
  let badgeColor = 'text-[var(--status-success)] bg-[var(--status-success-bg)] border-[var(--status-success-border)]';
  if (percentage >= 90 || isOverBudget) {
    progressColor = 'bg-[var(--status-error)]';
    badgeColor = 'text-[var(--status-error)] bg-[var(--status-error-bg)] border-[var(--status-error-border)]';
  } else if (percentage >= 60) {
    progressColor = 'bg-[var(--status-warning)]';
    badgeColor = 'text-[var(--status-warning)] bg-[var(--status-warning-bg)] border-[var(--status-warning-border)]';
  }

  return (
    <div className={`flex flex-col h-full bg-[var(--bg-surface)] text-[var(--text-primary)] select-none ${className}`}>
      {/* Header */}
      <div className="p-3.5 border-b border-[var(--border-subtle)] flex items-center justify-between bg-[var(--bg-canvas)]/50">
        <div className="flex items-center gap-2">
          <Paperclip className="w-4 h-4 text-[var(--accent-primary)]" />
          <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
            AI Context Manifest
          </h2>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => importExternalFiles()}
            disabled={loading}
            className="p-1 text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:bg-[var(--accent-subtle)] rounded transition-colors cursor-pointer"
            title="Upload context file (.docx, .md, .txt, .rtf, .html)"
            aria-label="Import external file"
          >
            <Upload className="w-3.5 h-3.5" />
          </button>

          {attachedFiles.length > 0 && (
            <button
              type="button"
              onClick={clearContext}
              className="p-1 text-[var(--text-muted)] hover:text-[var(--status-error)] hover:bg-[var(--accent-subtle)] rounded transition-colors cursor-pointer"
              title="Clear all attached files"
              aria-label="Clear all attached files"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Main Body */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
        {error && (
          <div
            role="alert"
            className="p-2.5 bg-[var(--status-error-bg)] border border-[var(--status-error-border)] rounded-lg text-[var(--status-error)] text-xs flex items-start gap-2"
          >
            <AlertCircle className="w-3.5 h-3.5 text-[var(--status-error)] shrink-0 mt-0.5" />
            <div className="flex-1 text-2xs leading-normal">
              <p className="font-semibold">Context Error</p>
              <p className="mt-0.5">{error}</p>
            </div>
            <button
              type="button"
              onClick={clearError}
              className="text-[var(--status-error)] hover:opacity-80 cursor-pointer"
              title="Dismiss error"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}

        {/* Token Budget Indicator */}
        <div className="p-3 bg-[var(--bg-canvas)]/70 border border-[var(--border-subtle)] rounded-lg space-y-2">
          <div className="flex items-center justify-between text-2xs">
            <span className="font-medium text-[var(--text-secondary)]">Token Budget</span>
            <span
              data-testid="token-budget-badge"
              className={`px-1.5 py-0.5 rounded border text-3xs font-mono font-semibold ${badgeColor}`}
            >
              {totalTokens.toLocaleString()} / {maxTokenLimit.toLocaleString()} tok ({percentage}%)
            </span>
          </div>

          <div
            role="progressbar"
            aria-valuenow={totalTokens}
            aria-valuemin={0}
            aria-valuemax={maxTokenLimit}
            className="w-full bg-[var(--border-subtle)] rounded-full h-1.5 overflow-hidden"
          >
            <div
              className={`h-full rounded-full transition-all duration-300 ${progressColor}`}
              style={{ width: `${Math.min(100, percentage)}%` }}
            />
          </div>

          {isOverBudget && (
            <div
              role="alert"
              className="flex items-start gap-1.5 pt-1 text-3xs text-[var(--status-error)] font-medium leading-tight"
            >
              <AlertTriangle className="w-3 h-3 shrink-0 text-[var(--status-error)] mt-0.5" />
              <span>Context budget exceeded. Distant content will be truncated by model.</span>
            </div>
          )}
        </div>

        {/* Attached Files List / Chips */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <span className="text-2xs font-semibold text-[var(--text-secondary)] uppercase tracking-wider">
              Pinned References ({attachedFiles.length})
            </span>
          </div>

          {attachedFiles.length === 0 ? (
            <div className="text-center py-8 px-2 border border-dashed border-[var(--border-subtle)] rounded-lg bg-[var(--bg-canvas)]/40">
              <FileText className="w-6 h-6 text-[var(--text-muted)] mx-auto mb-1.5 opacity-60" />
              <p className="text-xs font-medium text-[var(--text-secondary)]">No reference files pinned</p>
              <p className="text-3xs text-[var(--text-muted)] mt-1 leading-normal max-w-48 mx-auto">
                Pin files from the explorer or upload .docx, .md, .txt, .rtf, or .html files above.
              </p>
            </div>
          ) : (
            <div className="flex flex-wrap gap-1.5" data-testid="attached-chips-container">
              {attachedFiles.map((file) => (
                <div
                  key={file.path}
                  data-testid={`context-chip-${file.name}`}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[var(--accent-subtle)] text-[var(--text-primary)] border border-[var(--border-subtle)] rounded-full text-2xs transition-colors"
                  title={`${file.path} (~${file.estimatedTokens} tokens)`}
                >
                  <FileText className="w-3 h-3 text-[var(--accent-primary)] shrink-0" />
                  <span className="font-medium truncate max-w-[120px]">{file.name}</span>
                  <span className="text-3xs text-[var(--text-secondary)] font-mono">
                    ~{file.estimatedTokens}t
                  </span>
                  <button
                    type="button"
                    onClick={() => detachFile(file.path)}
                    className="p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]/50 rounded-full transition-colors cursor-pointer"
                    title={`Unpin ${file.name}`}
                    aria-label={`Unpin ${file.name}`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Footer Controls */}
      <div className="p-3 border-t border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50">
        <button
          type="button"
          onClick={() => setIsPreviewOpen(true)}
          className="w-full flex items-center justify-center gap-1.5 py-1.5 px-3 text-xs font-medium text-[var(--text-primary)] bg-[var(--bg-surface)] hover:bg-[var(--accent-subtle)] border border-[var(--border-subtle)] rounded-md shadow-2xs transition-colors cursor-pointer"
        >
          <Eye className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
          <span>Inspect Context</span>
        </button>
      </div>

      {/* Raw Context Preview Dialog */}
      <ContextPreviewDialog
        isOpen={isPreviewOpen}
        onClose={() => setIsPreviewOpen(false)}
      />
    </div>
  );
};
