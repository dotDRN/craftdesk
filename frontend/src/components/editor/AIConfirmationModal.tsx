import React from 'react';
import { AlertTriangle, ShieldAlert, Settings, Check, X } from 'lucide-react';
import { useAIAgentStore } from '../../stores/useAIAgentStore';
import { useUIStore } from '../../stores/useUIStore';

export const AIConfirmationModal: React.FC = () => {
  const pendingConfirmations = useAIAgentStore((s) => s.pendingConfirmations);
  const resolveConfirmation = useAIAgentStore((s) => s.resolveConfirmation);
  const current = pendingConfirmations[0];

  if (!current) return null;

  const handleOpenSettings = () => {
    resolveConfirmation(current.callId, false);
    useUIStore.getState().setActiveDestination('settings');
  };

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-label={current.title}
      data-testid="ai-confirmation-modal"
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg-overlay)] p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-md rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xl overflow-hidden">
        <div className="flex items-start gap-3 px-4 py-4 border-b border-[var(--border-subtle)]">
          <div
            className={`p-2 rounded-lg shrink-0 ${
              current.isDestructive
                ? 'bg-[var(--status-error-bg)] text-[var(--status-error)]'
                : 'bg-[var(--status-warning-bg)] text-[var(--status-warning)]'
            }`}
          >
            {current.isDestructive ? (
              <AlertTriangle size={18} />
            ) : (
              <ShieldAlert size={18} />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              {current.title}
            </h3>
            <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
              {current.summary}
            </p>
            {current.targetPath && (
              <div className="mt-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--text-primary)] break-all">
                {current.targetPath}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 px-4 py-3 bg-[var(--bg-canvas)]/60">
          <button
            type="button"
            data-testid="ai-confirm-settings-btn"
            onClick={handleOpenSettings}
            className="cursor-pointer inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)] hover:text-[var(--accent-primary)] transition-colors"
            title="Configure auto-approve / Turbo permissions in Settings"
          >
            <Settings size={12} />
            <span>Permissions</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="ai-confirm-cancel-btn"
              onClick={() => resolveConfirmation(current.callId, false)}
              className="cursor-pointer inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--accent-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors"
            >
              <X size={13} />
              <span>Cancel</span>
            </button>
            <button
              type="button"
              data-testid="ai-confirm-approve-btn"
              onClick={() => resolveConfirmation(current.callId, true)}
              className={`cursor-pointer inline-flex items-center gap-1 rounded-md px-3.5 py-1.5 text-xs font-semibold text-white transition-opacity hover:opacity-90 ${
                current.isDestructive
                  ? 'bg-[var(--status-error)]'
                  : 'bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)]'
              }`}
            >
              <Check size={13} />
              <span>Confirm</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
