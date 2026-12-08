import React from 'react';
import { AlertTriangle, Copy, RotateCcw, AlertOctagon } from 'lucide-react';

interface ConflictResolutionDialogProps {
    isOpen: boolean;
    fileName: string;
    diskModified: number;
    expectedModified: number;
    onSaveAsCopy: () => void;
    onReloadDisk: () => void;
    onOverwrite: () => void;
}

export const ConflictResolutionDialog: React.FC<ConflictResolutionDialogProps> = ({
    isOpen,
    fileName,
    diskModified,
    expectedModified,
    onSaveAsCopy,
    onReloadDisk,
    onOverwrite,
}) => {
    if (!isOpen) return null;

    const diskDate = diskModified ? new Date(diskModified).toLocaleString() : 'Unknown';
    const loadedDate = expectedModified ? new Date(expectedModified).toLocaleString() : 'Unknown';

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg-overlay)] p-4 backdrop-blur-xs">
            <div className="w-full max-w-lg rounded-xl bg-[var(--bg-surface)] text-[var(--text-primary)] p-6 shadow-2xl border border-[var(--border-subtle)]">
                <div className="flex items-center gap-3 text-[var(--status-warning)] mb-3">
                    <AlertTriangle size={24} className="shrink-0" />
                    <h3 className="text-base font-semibold text-[var(--text-primary)]">
                        External File Modification Detected
                    </h3>
                </div>

                <p className="text-sm text-[var(--text-secondary)] mb-4">
                    <strong className="text-[var(--text-primary)]">{fileName}</strong> was modified on disk outside the editor (e.g. via VS Code, Obsidian, or git) while you had unsaved changes open.
                </p>

                <div className="rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)] p-3 mb-5 text-xs text-[var(--text-secondary)] space-y-1">
                    <div>
                        <span className="font-medium text-[var(--text-primary)]">Modified on Disk:</span> {diskDate}
                    </div>
                    <div>
                        <span className="font-medium text-[var(--text-primary)]">Editor Loaded At:</span> {loadedDate}
                    </div>
                </div>

                <div className="space-y-2">
                    <button
                        type="button"
                        onClick={onSaveAsCopy}
                        className="cursor-pointer w-full flex items-center justify-between gap-2 rounded-lg bg-[var(--accent-primary)] px-4 py-2.5 text-sm font-medium text-white hover:bg-[var(--accent-hover)] focus:outline-none focus:ring-2 focus:ring-[var(--border-focus)] transition-colors"
                    >
                        <span className="flex items-center gap-2">
                            <Copy size={16} />
                            Save as Copy (Recommended)
                        </span>
                        <span className="text-xs bg-white/20 text-white px-2 py-0.5 rounded">Safe</span>
                    </button>

                    <button
                        type="button"
                        onClick={onReloadDisk}
                        className="cursor-pointer w-full flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-4 py-2 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] focus:outline-none focus:ring-2 focus:ring-[var(--border-focus)] transition-colors"
                    >
                        <RotateCcw size={16} />
                        Reload Disk Version (Discard Editor Changes)
                    </button>

                    <button
                        type="button"
                        onClick={onOverwrite}
                        className="cursor-pointer w-full flex items-center gap-2 rounded-lg border border-[var(--status-error-border)] bg-[var(--status-error-bg)] px-4 py-2 text-sm font-medium text-[var(--status-error)] hover:opacity-90 focus:outline-none focus:ring-2 focus:ring-[var(--status-error)] transition-opacity"
                    >
                        <AlertOctagon size={16} />
                        Overwrite Disk (Discard External Changes)
                    </button>
                </div>
            </div>
        </div>
    );
};
