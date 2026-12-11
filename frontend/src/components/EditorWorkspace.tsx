import { registerTabSaveFlusher, useWorkspaceStore } from '../stores/useWorkspaceStore';
import { AlertTriangle } from 'lucide-react';
import { LexicalEditorComponent } from './LexicalEditorComponent';
import { DocumentTabBar } from './DocumentTabBar';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatRegistry } from '../features/formats/FormatRegistry';
import debounce from 'lodash.debounce';
import type { LexicalEditor } from 'lexical';
import { lexicalToCanonical } from '../features/editor/CanonicalLexicalConverter';
import { DraftRecoveryDialog } from './dialogs/DraftRecoveryDialog';
import { ConflictResolutionDialog } from './dialogs/ConflictResolutionDialog';
import { draftManager } from '../core/recovery/DraftManager';
import {
    getFileSystemAdapter,
    hasReadableFileTarget,
    hasWritableFileTarget,
    resolveFileTarget,
} from '../core/filesystem/fileSystemProvider';
import { FileConflictError } from '../core/filesystem/FileConflictError';
import { workspaceIndexSync } from '../core/filesystem/WorkspaceIndexSync';
import { useContextStore } from '../stores/useContextStore';
import { useAIAgentStore } from '../stores/useAIAgentStore';
import { useSettingsStore } from '../stores/useSettingsStore';
import { BottomAIBar } from './editor/BottomAIBar';
import { AIEditFloatingBar } from './editor/AIEditFloatingBar';
import { AIConfirmationModal } from './editor/AIConfirmationModal';
import { extractCanonicalPlainText } from '../features/formats/CanonicalDocument';

export const EditorWorkspace = () => {
    const { 
        openTabs, 
        activeTabPath, 
        pendingDraftRecovery, 
        resolveDraftRecovery,
        pendingConflict,
        resolveConflictSaveAsCopy,
        resolveConflictReloadDisk,
        resolveConflictOverwrite,
    } = useWorkspaceStore();
    const activeTab = openTabs.find(t => t.path === activeTabPath);

    return (
        <div
            data-testid="editor-workspace"
            className="flex-1 min-w-0 flex flex-col h-full bg-[var(--bg-canvas)] relative transition-colors duration-150"
        >
            {pendingDraftRecovery && (
                <DraftRecoveryDialog
                    isOpen={true}
                    fileName={pendingDraftRecovery.file.name}
                    draft={pendingDraftRecovery.draft}
                    onRestore={() => resolveDraftRecovery(true)}
                    onDiscard={() => resolveDraftRecovery(false)}
                />
            )}

            {pendingConflict && (
                <ConflictResolutionDialog
                    isOpen={true}
                    fileName={pendingConflict.file.name}
                    diskModified={pendingConflict.diskModified}
                    expectedModified={pendingConflict.expectedModified}
                    onSaveAsCopy={resolveConflictSaveAsCopy}
                    onReloadDisk={resolveConflictReloadDisk}
                    onOverwrite={resolveConflictOverwrite}
                />
            )}

            {/* Tier 2: Document Navigation & Panel Toggles */}
            <DocumentTabBar />

            {openTabs.length === 0 ? (
                <div className="flex-1 flex items-center justify-center bg-[var(--bg-canvas)] text-[var(--text-secondary)] h-full">
                    <div className="text-center">
                        <p className="font-medium text-[var(--text-primary)]">No files open</p>
                        <p className="text-sm mt-2 text-[var(--text-muted)]">Select a file from the explorer to begin writing.</p>
                    </div>
                </div>
            ) : (
                <div className="flex-1 overflow-hidden relative">
                    {activeTab && (
                        <EditorContainer 
                            key={activeTab.id || activeTab.path} 
                            tabPath={activeTab.path} 
                        />
                    )}
                </div>
            )}

            {/* Confirmation Dialog */}
            <AIConfirmationModal />

            {/* Bottom Dock: Accept | View Diff | Undo directly above Universal AI Interaction Bar */}
            <div
                data-testid="editor-bottom-dock"
                className="no-print pointer-events-none absolute bottom-3 left-0 right-0 z-30 flex flex-col items-center gap-2 px-4"
            >
                <AIEditFloatingBar />
                <BottomAIBar docked />
            </div>
        </div>
    );
};

const EditorContainer = ({ tabPath }: { tabPath: string }) => {
    const { 
        openTabs, 
        updateTabContent, 
        markDirty, 
        updateCleanSnapshot, 
        setPendingConflict 
    } = useWorkspaceStore();
    const tab = openTabs.find(t => t.path === tabPath);
    const [_saving, setSaving] = useState(false);
    const [_error, setError] = useState<string | null>(null);

    const adapter = tab ? formatRegistry.getAdapterForExtension(tab.name) : undefined;
    const autoSaveEnabled = useSettingsStore((s) => s.files.autoSaveEnabled);
    const autoSaveDelayMs = useSettingsStore((s) => s.files.autoSaveDelayMs);
    const draftSaveDelayMs = useSettingsStore((s) => s.files.draftSaveDelayMs);

    // Debounced emergency draft persistence in IndexedDB
    const debouncedDraftSave = useMemo(
        () =>
            debounce(async (
                filePath: string,
                content: string,
                baselineTimestamp: number,
                options?: { canonicalContent?: typeof tab extends undefined ? never : NonNullable<typeof tab>['canonicalContent']; isBinary?: boolean }
            ) => {
                await draftManager.saveDraft(filePath, content, baselineTimestamp, options);
            }, draftSaveDelayMs),
        [draftSaveDelayMs]
    );

    // Debounced disk autosave with conflict checking
    const debouncedDiskSave = useMemo(
        () =>
            debounce(async (path: string) => {
            const storeState = useWorkspaceStore.getState();
            if (storeState.pendingConflict) return;
            if (useAIAgentStore.getState().isBusyFileOp) return;

            const currentTab = storeState.openTabs.find(t => t.path === path);
            if (!currentTab || !currentTab.isDirty) return;
            if (!hasWritableFileTarget(currentTab)) return;
            const currentAdapter = formatRegistry.getAdapterForExtension(currentTab.name);
            if (!currentAdapter || !currentTab.canonicalContent) return;
            const fsAdapter = getFileSystemAdapter(currentTab);
            const target = resolveFileTarget(currentTab);

            let exportedString = '';
            let exportedBinary: ArrayBuffer | Uint8Array | Blob | undefined;
            try {
                setSaving(true);
                setError(null);
                useWorkspaceStore.getState().setTabSaving(path, true, null);

                if (currentAdapter.isBinary) {
                    const snapshot = JSON.stringify(currentTab.canonicalContent);
                    exportedString = snapshot;

                    if (snapshot === (currentTab.cleanSnapshot ?? '')) {
                        markDirty(currentTab.path, false);
                        useWorkspaceStore.getState().setTabSaving(path, false, null);
                        await draftManager.clearDraft(currentTab.path);
                        return;
                    }

                    const exported = await currentAdapter.export(currentTab.canonicalContent);
                    if (typeof exported !== 'string') {
                        exportedBinary = exported;
                    }
                    const expected = currentTab.loadedLastModified || currentTab.diskBaselineTimestamp;
                    const writeResult = await fsAdapter.writeFile(
                        target,
                        exported,
                        { expectedLastModified: expected },
                        currentTab.path
                    );

                    updateCleanSnapshot(currentTab.path, snapshot, writeResult.newLastModified);
                    await draftManager.clearDraft(currentTab.path);

                    if (import.meta.env.MODE !== 'test') {
                        const activeProjId = workspaceIndexSync.getCurrentProjectId();
                        const indexableText = extractCanonicalPlainText(currentTab.canonicalContent);
                        if (activeProjId) {
                            workspaceIndexSync.syncDocument(
                                activeProjId,
                                currentTab.path,
                                currentTab.name,
                                indexableText,
                                writeResult.newLastModified,
                                true
                            ).catch(() => {});
                        }
                        if (indexableText.trim() && useContextStore.getState().isAttached(currentTab.path)) {
                            useContextStore.getState().attachFile(currentTab.path, currentTab.name, indexableText);
                        }
                    }
                    return;
                }

                const exported = await currentAdapter.export(currentTab.canonicalContent);
                exportedString = typeof exported === 'string' ? exported : await (exported as Blob).text();
                const normalizedExport = exportedString.replace(/\r\n/g, '\n');

                // If content matches clean snapshot, skip disk write
                if (normalizedExport === (currentTab.cleanSnapshot ?? '')) {
                    markDirty(currentTab.path, false);
                    useWorkspaceStore.getState().setTabSaving(path, false, null);
                    await draftManager.clearDraft(currentTab.path);
                    return;
                }

                const expected = currentTab.loadedLastModified || currentTab.diskBaselineTimestamp;
                const writeResult = await fsAdapter.writeFile(
                    target,
                    exportedString,
                    { expectedLastModified: expected },
                    currentTab.path
                );

                updateCleanSnapshot(currentTab.path, normalizedExport, writeResult.newLastModified);
                await draftManager.clearDraft(currentTab.path);

                // Background FTS5 index sync
                if (import.meta.env.MODE !== 'test') {
                    const activeProjId = workspaceIndexSync.getCurrentProjectId();
                    const ext = currentTab.name.includes('.')
                        ? currentTab.name.slice(currentTab.name.lastIndexOf('.')).toLowerCase()
                        : '.md';
                    const indexableText =
                        ext === '.rtf' || ext === '.html' || ext === '.htm'
                            ? extractCanonicalPlainText(currentTab.canonicalContent)
                            : normalizedExport;
                    if (activeProjId) {
                        workspaceIndexSync.syncDocument(
                            activeProjId,
                            currentTab.path,
                            currentTab.name,
                            indexableText,
                            writeResult.newLastModified,
                            true
                        ).catch(() => {});
                    }
                    if (indexableText.trim() && useContextStore.getState().isAttached(currentTab.path)) {
                        useContextStore.getState().attachFile(currentTab.path, currentTab.name, indexableText);
                    }
                }
            } catch (err: any) {
                if (err instanceof FileConflictError || err.name === 'FileConflictError') {
                    console.warn("File conflict detected on disk:", err);
                    useWorkspaceStore.getState().setTabSaving(path, false, "File conflict detected on disk");
                    setPendingConflict({
                        file: currentTab,
                        currentContent: exportedString,
                        currentBinaryContent: exportedBinary,
                        currentCanonicalContent: currentTab.canonicalContent,
                        diskModified: err.diskModified,
                        expectedModified: err.expectedModified,
                    });
                } else {
                    console.error("Save failed", err);
                    setError(err.message);
                    useWorkspaceStore.getState().setTabSaving(path, false, err.message);
                }
            } finally {
                setSaving(false);
                useWorkspaceStore.getState().setTabSaving(path, false);
            }
        }, autoSaveDelayMs),
        [autoSaveDelayMs, updateCleanSnapshot, markDirty, setPendingConflict]
    );

    // Flush on unmount, page hide, or beforeunload to prevent unsaved loss
    useEffect(() => {
        const handleBeforeUnload = (e: BeforeUnloadEvent) => {
            debouncedDraftSave.flush();
            debouncedDiskSave.flush();
            const hasDirty = useWorkspaceStore.getState().openTabs.some(t => t.isDirty);
            if (hasDirty) {
                e.preventDefault();
            }
        };

        const handleVisibilityChange = () => {
            if (document.visibilityState === 'hidden') {
                debouncedDraftSave.flush();
                debouncedDiskSave.flush();
            }
        };

        window.addEventListener('beforeunload', handleBeforeUnload);
        document.addEventListener('visibilitychange', handleVisibilityChange);

        return () => {
            window.removeEventListener('beforeunload', handleBeforeUnload);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            debouncedDraftSave.flush();
            debouncedDiskSave.flush();
        };
    }, [debouncedDraftSave, debouncedDiskSave]);

    // Register imperative save flusher for File -> Save / Save All / Dirty-tab close
    useEffect(() => {
        return registerTabSaveFlusher(tabPath, async () => {
            await debouncedDiskSave.flush();
            const updated = useWorkspaceStore.getState().openTabs.find((t) => t.path === tabPath);
            return updated ? !updated.isDirty : true;
        });
    }, [tabPath, debouncedDiskSave]);

    // Ctrl+S / Cmd+S shortcut to immediately save
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 's') {
                e.preventDefault();
                debouncedDiskSave.flush();
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [debouncedDiskSave]);

    // Window focus check: detect external modifications while buffer is dirty
    useEffect(() => {
        const handleWindowFocus = async () => {
            const store = useWorkspaceStore.getState();
            const currentTab = store.openTabs.find(t => t.path === tabPath);
            if (!currentTab || !currentTab.isDirty || !hasReadableFileTarget(currentTab)) return;
            if (store.pendingConflict) return;

            try {
                const fsAdapter = getFileSystemAdapter(currentTab);
                if (typeof fsAdapter.getLastModified === 'function') {
                    const diskModified = await fsAdapter.getLastModified(resolveFileTarget(currentTab));
                    const expected = currentTab.loadedLastModified || currentTab.diskBaselineTimestamp || 0;
                    if (diskModified > expected) {
                        const currentAdapter = formatRegistry.getAdapterForExtension(currentTab.name);
                        let currentContent = '';
                        let currentBinaryContent: ArrayBuffer | Uint8Array | Blob | undefined;
                        if (currentTab.canonicalContent && currentAdapter) {
                            const exported = await currentAdapter.export(currentTab.canonicalContent);
                            if (currentAdapter.isBinary) {
                                currentContent = JSON.stringify(currentTab.canonicalContent);
                                if (typeof exported !== 'string') {
                                    currentBinaryContent = exported;
                                }
                            } else {
                                currentContent = typeof exported === 'string' ? exported : await (exported as Blob).text();
                            }
                        }
                        store.setPendingConflict({
                            file: currentTab,
                            currentContent,
                            currentBinaryContent,
                            currentCanonicalContent: currentTab.canonicalContent,
                            diskModified,
                            expectedModified: expected,
                        });
                    }
                }
            } catch (err) {
                console.warn("Focus conflict check encountered an error", err);
            }
        };

        window.addEventListener('focus', handleWindowFocus);
        return () => window.removeEventListener('focus', handleWindowFocus);
    }, [tabPath]);

    const handleContentChange = useCallback(async (editor: LexicalEditor, _wordCount: number, _charCount: number) => {
        const storeState = useWorkspaceStore.getState();
        const currentTab = storeState.openTabs.find(t => t.path === tabPath);
        if (!currentTab) return;
        const currentAdapter = formatRegistry.getAdapterForExtension(currentTab.name);
        if (!currentAdapter) return;

        const canonical = lexicalToCanonical(editor);
        updateTabContent(currentTab.path, canonical);

        if (currentAdapter.isBinary) {
            const snapshot = JSON.stringify(canonical);
            const baseline = currentTab.cleanSnapshot ?? '';
            const isDirty = snapshot !== baseline;

            markDirty(currentTab.path, isDirty);

            if (isDirty) {
                debouncedDraftSave(
                    currentTab.path,
                    snapshot,
                    currentTab.diskBaselineTimestamp || Date.now(),
                    { canonicalContent: canonical, isBinary: true }
                );
                if (autoSaveEnabled) {
                    debouncedDiskSave(currentTab.path);
                }
            } else {
                debouncedDraftSave.cancel();
                debouncedDiskSave.cancel();
                await draftManager.clearDraft(currentTab.path);
            }
            return;
        }

        const exported = await currentAdapter.export(canonical);
        const exportedString = typeof exported === 'string' ? exported : await (exported as Blob).text();
        const normalizedExport = exportedString.replace(/\r\n/g, '\n');
        const baseline = (currentTab.cleanSnapshot ?? '').replace(/\r\n/g, '\n');
        const isDirty = normalizedExport !== baseline;

        markDirty(currentTab.path, isDirty);

        if (isDirty) {
            debouncedDraftSave(
                currentTab.path,
                normalizedExport,
                currentTab.diskBaselineTimestamp || Date.now()
            );
            if (autoSaveEnabled) {
                debouncedDiskSave(currentTab.path);
            }
        } else {
            debouncedDraftSave.cancel();
            debouncedDiskSave.cancel();
            await draftManager.clearDraft(currentTab.path);
        }
    }, [tabPath, autoSaveEnabled, updateTabContent, markDirty, debouncedDraftSave, debouncedDiskSave]);

    if (!tab) return null;

    if (!adapter) {
        return (
            <div className="flex flex-col items-center justify-center h-full text-[var(--text-secondary)]">
                <AlertTriangle size={32} className="mb-2 text-[var(--status-warning)]" />
                <p>Unsupported file format</p>
                <p className="text-sm text-[var(--text-muted)]">Cannot edit {tab.name}</p>
            </div>
        );
    }

    return (
        <div className="h-full relative flex flex-col overflow-hidden">
            <LexicalEditorComponent 
                canonicalContent={tab.canonicalContent} 
                onChange={handleContentChange} 
            />
        </div>
    );
};
