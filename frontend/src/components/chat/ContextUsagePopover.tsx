import React, { useState, useRef, useEffect } from 'react';
import { X, Eye, Settings2, FileText, CheckCircle2, AlertTriangle } from 'lucide-react';
import type { ChatContextMetrics } from '../../core/context/chatContextUsage';
import type { AttachedContextFile } from '../../stores/useContextStore';

export interface ContextUsagePopoverProps {
  metrics: ChatContextMetrics;
  attachedFiles: AttachedContextFile[];
  onDetachFile: (path: string) => void;
  onInspectContext: () => void;
  onManageContext: () => void;
}

export const ContextUsagePopover: React.FC<ContextUsagePopoverProps> = ({
  metrics,
  attachedFiles,
  onDetachFile,
  onInspectContext,
  onManageContext,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [isOpen]);

  const strokeColor =
    metrics.status === 'critical'
      ? 'var(--status-error)'
      : metrics.status === 'warning'
        ? 'var(--status-warning)'
        : 'var(--status-success)';

  const barBgClass =
    metrics.status === 'critical'
      ? 'bg-[var(--status-error)]'
      : metrics.status === 'warning'
        ? 'bg-[var(--status-warning)]'
        : 'bg-[var(--status-success)]';

  const statusTextClass =
    metrics.status === 'critical'
      ? 'text-[var(--status-error)]'
      : metrics.status === 'warning'
        ? 'text-[var(--status-warning)]'
        : 'text-[var(--status-success)]';

  const radius = 7;
  const circumference = 2 * Math.PI * radius;
  const clampedPct = Math.max(0, Math.min(100, metrics.usagePercent));
  const strokeDashoffset = circumference - (clampedPct / 100) * circumference;

  return (
    <div ref={containerRef} className="relative flex items-center">
      <button
        type="button"
        data-testid="chat-context-usage-trigger"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        aria-label={`Context usage ${metrics.usagePercent}%`}
        title={`Context: ${metrics.usedTokens.toLocaleString()} / ${metrics.contextWindow.toLocaleString()} tok (${metrics.usagePercent}%) — Click for details`}
        className={`flex items-center gap-1.5 px-2 py-1 rounded-md text-xs border transition-colors cursor-pointer ${
          isOpen
            ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)] border-[var(--accent-primary)]/40'
            : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-canvas)]'
        }`}
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 18 18"
          className="-rotate-90 shrink-0"
          aria-hidden="true"
        >
          <circle
            cx="9"
            cy="9"
            r={radius}
            fill="none"
            stroke="var(--border-subtle)"
            strokeWidth="2.2"
          />
          <circle
            cx="9"
            cy="9"
            r={radius}
            fill="none"
            stroke={strokeColor}
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={strokeDashoffset}
            className="transition-all duration-300"
          />
        </svg>
        <span
          data-testid="chat-context-usage-percent"
          className="font-mono text-[11px] font-medium"
        >
          {metrics.usagePercent}%
        </span>
      </button>

      {isOpen && (
        <div
          role="dialog"
          aria-label="Context Usage Details"
          data-testid="chat-context-usage-popover"
          className="absolute bottom-full right-0 mb-2 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xl z-50 overflow-hidden text-xs"
        >
          {/* Header */}
          <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-[var(--text-primary)]">Context Usage</span>
              <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-muted)]">
                {metrics.isServerVerified ? 'Verified' : 'Estimated'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              aria-label="Close context usage details"
              className="p-1 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] cursor-pointer"
            >
              <X size={13} />
            </button>
          </div>

          {/* Body */}
          <div className="p-3.5 space-y-3">
            {/* Progress & Readability */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-mono font-semibold text-[var(--text-primary)]">
                  {metrics.usedTokens.toLocaleString()} / {metrics.contextWindow.toLocaleString()} tok
                </span>
                <span className={`font-medium flex items-center gap-1 ${statusTextClass}`}>
                  {metrics.truncated ? (
                    <AlertTriangle size={11} />
                  ) : (
                    <CheckCircle2 size={11} />
                  )}
                  <span data-testid="chat-context-readability">
                    {!metrics.truncated && metrics.readablePercent === 100
                      ? '100% readable'
                      : `${metrics.readablePercent}% direct fit • Smart excerpts`}
                  </span>
                </span>
              </div>

              <div
                role="progressbar"
                aria-label="AI Chat context window usage"
                aria-valuenow={metrics.usagePercent}
                aria-valuemin={0}
                aria-valuemax={100}
                className="w-full h-1.5 rounded-full bg-[var(--border-subtle)] overflow-hidden"
              >
                <div
                  className={`h-full rounded-full transition-all duration-300 ${barBgClass}`}
                  style={{ width: `${clampedPct}%` }}
                />
              </div>
            </div>

            {/* Category Breakdown */}
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60 p-2.5 space-y-1.5 text-[11px]">
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-secondary)]">System & Story Canon</span>
                <span className="font-mono text-[var(--text-primary)]">
                  ~{metrics.breakdown.systemTokens.toLocaleString()} tok
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-secondary)]">Attached & Pinned Files</span>
                <span className="font-mono text-[var(--text-primary)]">
                  ~{metrics.breakdown.attachedTokens.toLocaleString()} tok
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-secondary)]">Open Workspace Tabs</span>
                <span className="font-mono text-[var(--text-primary)]">
                  ~{metrics.breakdown.workspaceTokens.toLocaleString()} tok
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-secondary)]">Chat History & Draft</span>
                <span className="font-mono text-[var(--text-primary)]">
                  ~{metrics.breakdown.historyTokens.toLocaleString()} tok
                </span>
              </div>
            </div>

            {/* File Breakdown */}
            {(attachedFiles.length > 0 || metrics.fileCoverage.length > 0) && (
              <div className="space-y-1.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Active Context Sources
                </div>
                <div className="max-h-32 overflow-y-auto space-y-1">
                  {attachedFiles.map((file) => {
                    const cov = metrics.fileCoverage.find((fc) => fc.name === file.name);
                    return (
                      <div
                        key={file.path}
                        className="flex items-center justify-between gap-2 px-2 py-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/40 text-[11px]"
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <FileText size={11} className="text-[var(--accent-primary)] shrink-0" />
                          <span className="truncate font-medium" title={file.path}>
                            {file.name}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="font-mono text-[10px] text-[var(--text-muted)]">
                            ~{file.estimatedTokens}t
                            {cov ? ` (${cov.coverage_percent}%)` : ''}
                          </span>
                          <button
                            type="button"
                            onClick={() => onDetachFile(file.path)}
                            title={`Detach ${file.name}`}
                            aria-label={`Detach ${file.name}`}
                            className="p-0.5 rounded text-[var(--text-muted)] hover:text-[var(--status-error)] cursor-pointer"
                          >
                            <X size={11} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Footer Actions */}
          <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-t border-[var(--border-subtle)] bg-[var(--bg-canvas)]/60">
            <button
              type="button"
              onClick={() => {
                setIsOpen(false);
                onInspectContext();
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--accent-subtle)] text-[11px] font-medium text-[var(--text-primary)] cursor-pointer transition-colors"
            >
              <Eye size={12} />
              <span>Inspect</span>
            </button>
            <button
              type="button"
              data-testid="chat-manage-context-btn"
              onClick={() => {
                setIsOpen(false);
                onManageContext();
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-white text-[11px] font-medium cursor-pointer transition-colors"
            >
              <Settings2 size={12} />
              <span>Manage Context</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
