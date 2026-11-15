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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-md rounded-lg bg-white p-6 shadow-xl border border-gray-200">
                <div className="flex items-center gap-3 text-amber-600 mb-3">
                    <AlertTriangle size={24} className="shrink-0" />
                    <h3 className="text-base font-semibold text-gray-900">
                        Unsaved Draft Detected
                    </h3>
                </div>

                <p className="text-sm text-gray-600 mb-4">
                    An emergency draft of <strong className="text-gray-900">{fileName}</strong> was saved in your browser from an earlier session that differs from the file on disk.
                </p>

                <div className="rounded-md bg-gray-50 border border-gray-200 p-3 mb-6 text-xs text-gray-600 space-y-1">
                    <div>
                        <span className="font-medium text-gray-700">Browser Draft Saved:</span> {draftDate}
                    </div>
                    <div>
                        <span className="font-medium text-gray-700">Disk Baseline:</span> {baselineDate}
                    </div>
                </div>

                <div className="flex flex-col sm:flex-row-reverse gap-2 sm:gap-3">
                    <button
                        type="button"
                        onClick={onRestore}
                        className="inline-flex items-center justify-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
                    >
                        <RotateCcw size={16} />
                        Restore Draft (Recommended)
                    </button>
                    <button
                        type="button"
                        onClick={onDiscard}
                        className="inline-flex items-center justify-center gap-1.5 rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 hover:text-red-600 focus:outline-none focus:ring-2 focus:ring-red-500 focus:ring-offset-2"
                    >
                        <Trash2 size={16} />
                        Discard Draft and Load Disk
                    </button>
                </div>
            </div>
        </div>
    );
};
