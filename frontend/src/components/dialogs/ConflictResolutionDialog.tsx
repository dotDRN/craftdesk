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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-lg rounded-lg bg-white p-6 shadow-xl border border-gray-200">
                <div className="flex items-center gap-3 text-amber-600 mb-3">
                    <AlertTriangle size={24} className="shrink-0" />
                    <h3 className="text-base font-semibold text-gray-900">
                        External File Modification Detected
                    </h3>
                </div>

                <p className="text-sm text-gray-600 mb-4">
                    <strong className="text-gray-900">{fileName}</strong> was modified on disk outside the editor (e.g. via VS Code, Obsidian, or git) while you had unsaved changes open.
                </p>

                <div className="rounded-md bg-gray-50 border border-gray-200 p-3 mb-5 text-xs text-gray-600 space-y-1">
                    <div>
                        <span className="font-medium text-gray-700">Modified on Disk:</span> {diskDate}
                    </div>
                    <div>
                        <span className="font-medium text-gray-700">Editor Loaded At:</span> {loadedDate}
                    </div>
                </div>

                <div className="space-y-2">
                    <button
                        type="button"
                        onClick={onSaveAsCopy}
                        className="w-full flex items-center justify-between gap-2 rounded-md bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
                    >
                        <span className="flex items-center gap-2">
                            <Copy size={16} />
                            Save as Copy (Recommended)
                        </span>
                        <span className="text-xs bg-blue-500 text-white px-2 py-0.5 rounded">Safe</span>
                    </button>

                    <button
                        type="button"
                        onClick={onReloadDisk}
                        className="w-full flex items-center gap-2 rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-gray-400 focus:ring-offset-2"
                    >
                        <RotateCcw size={16} />
                        Reload Disk Version (Discard Editor Changes)
                    </button>

                    <button
                        type="button"
                        onClick={onOverwrite}
                        className="w-full flex items-center gap-2 rounded-md border border-red-200 bg-red-50 px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-100 focus:outline-none focus:ring-2 focus:ring-red-500 focus:ring-offset-2"
                    >
                        <AlertOctagon size={16} />
                        Overwrite Disk (Discard External Changes)
                    </button>
                </div>
            </div>
        </div>
    );
};
