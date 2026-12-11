import React, { useEffect, useState } from 'react';
import { Download, FileText, Printer, X } from 'lucide-react';
import { formatRegistry } from '../../features/formats/FormatRegistry';
import { createEmptyDocument, type CanonicalDocument } from '../../features/formats/CanonicalDocument';
import { analyzeExportFidelity } from '../../features/formats/ExportFidelityAnalyzer';
import { browserFileSystemAdapter } from '../../core/filesystem/BrowserFileSystemAdapter';
import { isDesktopRuntime } from '../../core/filesystem/IFileSystemAdapter';
import { nativeFileSystemAdapter } from '../../core/filesystem/NativeFileSystemAdapter';
import { getFileSystemAdapter, hasReadableFileTarget, resolveFileTarget } from '../../core/filesystem/fileSystemProvider';
import { useSettingsStore } from '../../stores/useSettingsStore';
import type { WorkspaceFile } from '../../stores/useWorkspaceStore';

export interface ExportModalProps {
    isOpen: boolean;
    fileName: string;
    canonicalContent?: CanonicalDocument;
    targetFile?: WorkspaceFile | null;
    onClose: () => void;
}

type ExportTargetId = 'md' | 'docx' | 'rtf' | 'html' | 'txt' | 'pdf';

interface ExportOption {
    id: ExportTargetId;
    name: string;
    extension: string;
    mimeType: string;
    fidelityLabel: string;
    description: string;
    isPrint?: boolean;
}

const EXPORT_OPTIONS: ExportOption[] = [
    {
        id: 'docx',
        name: 'Word Document',
        extension: '.docx',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        fidelityLabel: 'HIGH',
        description: 'OpenXML document compatible with Microsoft Word, Google Docs, and LibreOffice.',
    },
    {
        id: 'md',
        name: 'Markdown',
        extension: '.md',
        mimeType: 'text/markdown',
        fidelityLabel: 'EXACT',
        description: 'Lossless plain-text Markdown preserving headings, lists, quotes, and inline styles.',
    },
    {
        id: 'rtf',
        name: 'Rich Text Format',
        extension: '.rtf',
        mimeType: 'application/rtf',
        fidelityLabel: 'HIGH',
        description: 'Universal rich text format supported by Scrivener, Word, and macOS TextEdit.',
    },
    {
        id: 'html',
        name: 'HTML Document',
        extension: '.html',
        mimeType: 'text/html',
        fidelityLabel: 'HIGH',
        description: 'Standalone semantic HTML5 document ready for web publishing.',
    },
    {
        id: 'txt',
        name: 'Plain Text',
        extension: '.txt',
        mimeType: 'text/plain',
        fidelityLabel: 'LOSSY',
        description: 'Clean unformatted prose with all markup stripped.',
    },
    {
        id: 'pdf',
        name: 'PDF / Print',
        extension: '.pdf',
        mimeType: 'application/pdf',
        fidelityLabel: 'LAYOUT',
        description: 'Print or save as vector PDF using the paginated manuscript print stylesheet.',
        isPrint: true,
    },
];

function triggerBrowserDownload(blob: Blob, suggestedFileName: string) {
    if (typeof URL.createObjectURL !== 'function') return;
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = suggestedFileName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const ExportModal: React.FC<ExportModalProps> = ({
    isOpen,
    fileName,
    canonicalContent,
    targetFile,
    onClose,
}) => {
    const defaultExportFormat = useSettingsStore((s) => s.files.defaultExportFormat);
    const [selectedId, setSelectedId] = useState<ExportTargetId>(defaultExportFormat);
    const [isExporting, setIsExporting] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [loadedCanonical, setLoadedCanonical] = useState<CanonicalDocument | undefined>(undefined);

    useEffect(() => {
        if (!isOpen) {
            setLoadedCanonical(undefined);
            return;
        }
        setSelectedId(defaultExportFormat);
        if (canonicalContent || !targetFile || !hasReadableFileTarget(targetFile)) {
            return;
        }
        let cancelled = false;
        void (async () => {
            try {
                const srcAdapter = formatRegistry.getAdapterForExtension(targetFile.name);
                const isBin = Boolean(srcAdapter?.isBinary);
                const fsAdapter = getFileSystemAdapter(targetFile);
                const res = await fsAdapter.readFile(resolveFileTarget(targetFile), { binary: isBin });
                let doc: CanonicalDocument;
                if (srcAdapter) {
                    doc = isBin
                        ? (res.binaryContent && res.binaryContent.byteLength > 0
                              ? await srcAdapter.import(res.binaryContent)
                              : createEmptyDocument())
                        : await srcAdapter.import(res.content.replace(/\r\n/g, '\n'));
                } else {
                    doc = {
                        type: 'document',
                        children: res.content.split(/\n\n+/).map((p) => ({
                            type: 'paragraph',
                            children: [{ type: 'text', text: p }],
                        })),
                    };
                }
                if (!cancelled) setLoadedCanonical(doc);
            } catch (err: any) {
                if (!cancelled) setError(err?.message || 'Failed to read file for export.');
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [isOpen, canonicalContent, targetFile]);

    const effectiveCanonical = canonicalContent ?? loadedCanonical;

    const handleClose = () => {
        if (isExporting) return;
        setError(null);
        onClose();
    };

    useEffect(() => {
        if (!isOpen) return;
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && !isExporting) {
                e.stopPropagation();
                setError(null);
                onClose();
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isOpen, isExporting, onClose]);

    if (!isOpen) return null;

    const baseName = fileName.includes('.')
        ? fileName.substring(0, fileName.lastIndexOf('.'))
        : fileName || 'Untitled';

    const selectedOption = EXPORT_OPTIONS.find((o) => o.id === selectedId) ?? EXPORT_OPTIONS[0];
    const fidelityReport = analyzeExportFidelity(effectiveCanonical, selectedId);

    const handleConfirmExport = async () => {
        if (!effectiveCanonical) {
            setError('No document content available to export.');
            return;
        }

        if (selectedOption.isPrint) {
            setError(null);
            onClose();
            setTimeout(() => {
                if (typeof window !== 'undefined' && typeof window.print === 'function') {
                    window.print();
                }
            }, 50);
            return;
        }

        const adapter = formatRegistry.getAdapter(selectedOption.id);
        if (!adapter) {
            setError(`Format adapter "${selectedOption.name}" is not registered.`);
            return;
        }

        setIsExporting(true);
        setError(null);

        try {
            const suggestedName = `${baseName}${selectedOption.extension}`;

            if (isDesktopRuntime()) {
                const extWithoutDot = selectedOption.extension.replace(/^\./, '');
                const savePath = await nativeFileSystemAdapter.pickSaveFile(suggestedName, [
                    {
                        name: selectedOption.name,
                        extensions: [extWithoutDot],
                    },
                ]);
                if (!savePath) {
                    setIsExporting(false);
                    return;
                }
                const exportedData = await adapter.export(effectiveCanonical);
                await nativeFileSystemAdapter.writeFile(
                    savePath,
                    exportedData,
                    { force: true },
                    suggestedName
                );
            } else if (typeof window !== 'undefined' && 'showSaveFilePicker' in window) {
                // Request file handle first while transient user activation is active
                // @ts-expect-error File System Access API
                const handle = await window.showSaveFilePicker({
                    suggestedName,
                    types: [
                        {
                            description: selectedOption.name,
                            accept: {
                                [selectedOption.mimeType]: [selectedOption.extension],
                            },
                        },
                    ],
                });

                const exportedData = await adapter.export(effectiveCanonical);
                await browserFileSystemAdapter.writeFile(
                    handle,
                    exportedData,
                    { force: true },
                    handle.name || suggestedName
                );
            } else {
                const exportedData = await adapter.export(effectiveCanonical);
                const blobPart =
                    exportedData instanceof Uint8Array
                        ? new Uint8Array(exportedData)
                        : exportedData;
                const blob =
                    blobPart instanceof Blob
                        ? blobPart
                        : new Blob([blobPart], { type: selectedOption.mimeType });
                triggerBrowserDownload(blob, suggestedName);
            }

            onClose();
        } catch (err: any) {
            if (err?.name === 'AbortError') {
                // User cancelled the native save dialog
                setIsExporting(false);
                return;
            }
            if (err?.name === 'SecurityError' || err?.name === 'NotAllowedError') {
                setError('Local file access permission was denied. Allow filesystem access and try again.');
            } else {
                setError(err?.message || 'Failed to export document.');
            }
        } finally {
            setIsExporting(false);
        }
    };

    return (
        <div
            data-testid="export-modal-backdrop"
            className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg-overlay)] backdrop-blur-xs p-4 no-print"
            onClick={handleClose}
        >
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="export-modal-title"
                data-testid="export-modal"
                className="w-full max-w-lg rounded-xl bg-[var(--bg-surface)] text-[var(--text-primary)] p-6 shadow-2xl border border-[var(--border-subtle)]"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex items-center justify-between mb-4">
                    <div className="flex items-center gap-2">
                        <Download className="w-5 h-5 text-[var(--accent-primary)]" />
                        <h3 id="export-modal-title" className="text-base font-semibold">
                            Export "{fileName}"
                        </h3>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={isExporting}
                        aria-label="Close export modal"
                        data-testid="export-modal-close-btn"
                        className="p-1 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] cursor-pointer"
                    >
                        <X size={16} />
                    </button>
                </div>

                <p className="text-xs text-[var(--text-secondary)] mb-3">
                    Choose a target format to export or print your manuscript:
                </p>

                <div className="space-y-2 max-h-80 overflow-y-auto pr-1 mb-4">
                    {EXPORT_OPTIONS.map((option) => {
                        const isSelected = option.id === selectedId;
                        return (
                            <button
                                key={option.id}
                                type="button"
                                data-testid={`export-format-${option.id}`}
                                onClick={() => setSelectedId(option.id)}
                                className={`w-full text-left p-3 rounded-md border transition-colors flex items-start justify-between gap-3 cursor-pointer ${
                                    isSelected
                                        ? 'border-[var(--accent-primary)] bg-[var(--accent-subtle)]/60'
                                        : 'border-[var(--border-subtle)] hover:bg-[var(--accent-subtle)]/30'
                                }`}
                            >
                                <div className="flex items-start gap-2.5 min-w-0">
                                    {option.isPrint ? (
                                        <Printer className="w-4 h-4 mt-0.5 text-[var(--accent-primary)] shrink-0" />
                                    ) : (
                                        <FileText className="w-4 h-4 mt-0.5 text-[var(--text-muted)] shrink-0" />
                                    )}
                                    <div className="min-w-0">
                                        <div className="flex items-center gap-2">
                                            <span className="text-sm font-medium text-[var(--text-primary)]">
                                                {option.name}
                                            </span>
                                            <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-[var(--bg-canvas)] text-[var(--text-secondary)] border border-[var(--border-subtle)]">
                                                {option.extension}
                                            </span>
                                        </div>
                                        <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                                            {option.description}
                                        </p>
                                    </div>
                                </div>
                                <span className="text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded bg-[var(--bg-canvas)] text-[var(--text-muted)] shrink-0">
                                    {option.fidelityLabel}
                                </span>
                            </button>
                        );
                    })}
                </div>

                {fidelityReport.notes.length > 0 && (
                    <div
                        data-testid="export-fidelity-notice"
                        className="mb-3 p-2.5 rounded bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)] space-y-1"
                    >
                        <div className="font-semibold text-[var(--text-primary)]">
                            Format Compatibility ({fidelityReport.level})
                        </div>
                        {fidelityReport.notes.map((note, idx) => (
                            <p key={idx}>{note}</p>
                        ))}
                    </div>
                )}

                {error && (
                    <div
                        data-testid="export-modal-error"
                        className="mb-4 p-2.5 rounded bg-[var(--status-error-bg)] border border-[var(--status-error-border)] text-xs text-[var(--status-error)]"
                    >
                        {error}
                    </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
                    <button
                        type="button"
                        onClick={onClose}
                        disabled={isExporting}
                        className="px-4 py-1.5 rounded-md text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--accent-subtle)] cursor-pointer"
                    >
                        Cancel
                    </button>
                    <button
                        type="button"
                        data-testid="export-confirm-btn"
                        onClick={handleConfirmExport}
                        disabled={isExporting}
                        className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-md text-xs font-medium bg-[var(--accent-primary)] text-white hover:opacity-90 disabled:opacity-50 cursor-pointer"
                    >
                        {selectedOption.isPrint ? (
                            <>
                                <Printer size={14} />
                                Print / Save PDF
                            </>
                        ) : (
                            <>
                                <Download size={14} />
                                {isExporting ? 'Exporting...' : `Export ${selectedOption.extension}`}
                            </>
                        )}
                    </button>
                </div>
            </div>
        </div>
    );
};
