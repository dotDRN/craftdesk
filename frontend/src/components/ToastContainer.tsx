import React from 'react';
import { CheckCircle2, AlertTriangle, AlertCircle, Info, X } from 'lucide-react';
import { useToastStore, type ToastType } from '../stores/useToastStore';

const ICON_MAP: Record<ToastType, React.ReactNode> = {
  info: <Info size={14} className="text-[var(--accent-primary)] shrink-0" />,
  success: <CheckCircle2 size={14} className="text-[var(--status-success)] shrink-0" />,
  warning: <AlertTriangle size={14} className="text-[var(--status-warning)] shrink-0" />,
  error: <AlertCircle size={14} className="text-[var(--status-error)] shrink-0" />,
};

export const ToastContainer: React.FC = () => {
  const toasts = useToastStore((s) => s.toasts);
  const dismissToast = useToastStore((s) => s.dismissToast);

  if (toasts.length === 0) return null;

  return (
    <div
      data-testid="toast-container"
      aria-live="polite"
      className="fixed bottom-9 right-4 z-[80] flex flex-col gap-2 max-w-sm pointer-events-none"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role="status"
          data-testid={`toast-${toast.type}`}
          className="pointer-events-auto flex items-center gap-2.5 px-3 py-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-lg text-xs text-[var(--text-primary)]"
        >
          {ICON_MAP[toast.type]}
          <span className="flex-1 leading-snug">{toast.message}</span>
          {toast.action && (
            <button
              type="button"
              onClick={async () => {
                await toast.action?.onClick();
                dismissToast(toast.id);
              }}
              className="px-2 py-0.5 rounded bg-[var(--accent-subtle)] text-[var(--accent-text)] font-semibold hover:opacity-90 cursor-pointer shrink-0"
            >
              {toast.action.label}
            </button>
          )}
          <button
            type="button"
            onClick={() => dismissToast(toast.id)}
            aria-label="Dismiss notification"
            className="p-0.5 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
          >
            <X size={12} />
          </button>
        </div>
      ))}
    </div>
  );
};
