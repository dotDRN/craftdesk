import React from 'react';
import { AlertTriangle, RotateCcw, Trash2 } from 'lucide-react';
import type { DraftRecord } from '../../core/recovery/DraftManager';

interface DraftRecoveryDialogProps {
    isOpen: boolean;
    fileName: string;
    draft: DraftRecord;
    onRestore: () => void;
    onDiscard: () => void;
}

export const DraftRecoveryDialog: React.FC<DraftRecoveryDialogProps> = ({
    isOpen,
    fileName,
    draft,
    onRestore,
    onDiscard,
}) => {
    if (!isOpen) return null;

    const draftDate = new Date(draft.timestamp).toLocaleString();
    const baselineDate = draft.diskBaselineTimestamp
        ? new Date(draft.diskBaselineTimestamp).toLocaleString()
        : 'Unknown';

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg-overlay)] p-4 backdrop-blur-xs">
            <div className="w-full max-w-md rounded-xl bg-[var(--bg-surface)] text-[var(--text-primary)] p-6 shadow-2xl border border-[var(--border-subtle)]">
                <div className="flex items-center gap-3 text-[var(--status-warning)] mb-3">
                    <AlertTriangle size={24} className="shrink-0" />
                    <h3 className="text-base font-semibold text-[var(--text-primary)]">
                        Unsaved Draft Detected
                    </h3>
                </div>

                <p className="text-sm text-[var(--text-secondary)] mb-4">
                    An emergency draft of <strong className="text-[var(--text-primary)]">{fileName}</strong> was saved in your browser from an earlier session that differs from the file on disk.
                </p>

                <div className="rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] p-3 mb-6 text-xs text-[var(--text-secondary)] space-y-1">
                    <div>
                        <span className="font-medium text-[var(--text-primary)]">Browser Draft Saved:</span> {draftDate}
                    </div>
                    <div>
                        <span className="font-medium text-[var(--text-primary)]">Disk Baseline:</span> {baselineDate}
                    </div>
                </div>

                <div className="flex flex-col sm:flex-row-reverse gap-2 sm:gap-3">
                    <button
                        type="button"
                        onClick={onRestore}
                        className="cursor-pointer inline-flex items-center justify-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--accent-hover)] focus:outline-none focus:ring-2 focus:ring-[var(--border-focus)] transition-colors"
                    >
                        <RotateCcw size={16} />
                        Restore Draft (Recommended)
                    </button>
                    <button
                        type="button"
                        onClick={onDiscard}
                        className="cursor-pointer inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 py-2 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--status-error-bg)] hover:text-[var(--status-error)] hover:border-[var(--status-error-border)] focus:outline-none focus:ring-2 focus:ring-[var(--status-error)] transition-colors"
                    >
                        <Trash2 size={16} />
                        Discard Draft and Load Disk
                    </button>
                </div>
            </div>
        </div>
    );
};
