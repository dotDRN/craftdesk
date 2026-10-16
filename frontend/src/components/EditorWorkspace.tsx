import { getFileSystemCapabilities } from '../features/workspace/FileSystemCapabilities';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import { X, CheckCircle, Save, AlertTriangle } from 'lucide-react';
import { LexicalEditorComponent } from './LexicalEditorComponent';
import { useCallback, useEffect, useState } from 'react';
import { formatRegistry } from '../features/formats/FormatRegistry';
import debounce from 'lodash.debounce';
import type { LexicalEditor } from 'lexical';
import { lexicalToCanonical } from '../features/editor/CanonicalLexicalConverter';
import { DraftRecoveryDialog } from './dialogs/DraftRecoveryDialog';
import { ConflictResolutionDialog } from './dialogs/ConflictResolutionDialog';
import { draftManager } from '../core/recovery/DraftManager';
import { browserFileSystemAdapter } from '../core/filesystem/BrowserFileSystemAdapter';
import { FileConflictError } from '../core/filesystem/FileConflictError';

export const EditorWorkspace = () => {
    const { 
        openTabs, 
        activeTabPath, 
        setActiveTab, 
        closeTab, 
        pendingDraftRecovery, 
        resolveDraftRecovery,
        pendingConflict,
        resolveConflictSaveAsCopy,
        resolveConflictReloadDisk,
        resolveConflictOverwrite,
    } = useWorkspaceStore();
    const activeTab = openTabs.find(t => t.path === activeTabPath);

    return (
        <div className="flex-1 flex flex-col h-full bg-white relative">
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

            {openTabs.length === 0 ? (
                <div className="flex-1 flex items-center justify-center bg-gray-50 h-full">
                    <div className="text-center text-gray-500">
                        <p>No files open</p>
                        <p className="text-sm mt-2">Select a file from the explorer to begin writing.</p>
                    </div>
                </div>
            ) : (
                <>
                    {/* Tabs */}
                    <div className="flex bg-gray-100 border-b border-gray-200 overflow-x-auto shrink-0">
                        {openTabs.map(tab => (
                            <div 
                                key={tab.path}
                                onClick={() => setActiveTab(tab.path)}
                                className={`group flex items-center gap-2 px-4 py-2 border-r border-gray-200 cursor-pointer min-w-[120px] max-w-[200px] ${
                                    activeTabPath === tab.path ? 'bg-white border-t-2 border-t-blue-500 text-gray-900' : 'text-gray-600 hover:bg-gray-50'
                                }`}
                            >
                                <span className="text-sm truncate flex-1 select-none" title={tab.path}>{tab.name}</span>
                                {tab.isDirty && <div className="w-2 h-2 rounded-full bg-yellow-500 shrink-0"></div>}
                                <button 
                                    onClick={(e) => { e.stopPropagation(); closeTab(tab.path); }}
                                    className={`p-0.5 rounded-sm hover:bg-gray-200 ${activeTabPath === tab.path ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}
                                >
                                    <X size={14} />
                                </button>
                            </div>
                        ))}
                    </div>

                    {/* Editor Area */}
                    <div className="flex-1 overflow-hidden relative">
                        {activeTab && (
                            <EditorContainer 
                                key={activeTab.id || activeTab.path} 
                                tabPath={activeTab.path} 
                            />
                        )}
                    </div>
                </>
            )}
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
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const adapter = tab ? formatRegistry.getAdapterForExtension(tab.name) : undefined;

    // Debounced emergency draft persistence in IndexedDB (500ms)
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const debouncedDraftSave = useCallback(
        debounce(async (filePath: string, content: string, baselineTimestamp: number) => {
            await draftManager.saveDraft(filePath, content, baselineTimestamp);
        }, 500),
        []
    );

    // Debounced disk autosave (1000ms) with conflict checking
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const debouncedDiskSave = useCallback(
        debounce(async (path: string) => {
            const storeState = useWorkspaceStore.getState();
            if (storeState.pendingConflict) return;

            const currentTab = storeState.openTabs.find(t => t.path === path);
            if (!currentTab || !currentTab.isDirty) return;
            const currentAdapter = formatRegistry.getAdapterForExtension(currentTab.name);
            if (!currentAdapter || !currentTab.canonicalContent) return;

            let exportedString = '';
            try {
                setSaving(true);
                setError(null);

                const exported = await currentAdapter.export(currentTab.canonicalContent);
                exportedString = typeof exported === 'string' ? exported : await (exported as Blob).text();
                const normalizedExport = exportedString.replace(/\r\n/g, '\n');

                // If content matches clean snapshot, skip disk write
                if (normalizedExport === (currentTab.cleanSnapshot ?? '')) {
                    markDirty(currentTab.path, false);
                    await draftManager.clearDraft(currentTab.path);
                    return;
                }

                const expected = currentTab.loadedLastModified || currentTab.diskBaselineTimestamp;
                const writeResult = await browserFileSystemAdapter.writeFile(
                    currentTab.handle,
                    exportedString,
                    { expectedLastModified: expected },
                    currentTab.path
                );

                updateCleanSnapshot(currentTab.path, normalizedExport, writeResult.newLastModified);
                await draftManager.clearDraft(currentTab.path);
            } catch (err: any) {
                if (err instanceof FileConflictError || err.name === 'FileConflictError') {
                    console.warn("File conflict detected on disk:", err);
                    setPendingConflict({
                        file: currentTab,
                        currentContent: exportedString,
                        diskModified: err.diskModified,
                        expectedModified: err.expectedModified,
                    });
                } else {
                    console.error("Save failed", err);
                    setError(err.message);
                }
            } finally {
                setSaving(false);
            }
        }, 1000),
        [updateCleanSnapshot, markDirty, setPendingConflict]
    );

    // Flush on unmount to prevent unsaved loss
    useEffect(() => {
        return () => {
            debouncedDraftSave.flush();
            debouncedDiskSave.flush();
        };
    }, [debouncedDraftSave, debouncedDiskSave]);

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
            if (!currentTab || !currentTab.isDirty || !currentTab.handle) return;
            if (store.pendingConflict) return;

            try {
                if (typeof currentTab.handle.getFile === 'function') {
                    const freshFile = await currentTab.handle.getFile();
                    const expected = currentTab.loadedLastModified || currentTab.diskBaselineTimestamp || 0;
                    if (freshFile.lastModified > expected) {
                        const currentAdapter = formatRegistry.getAdapterForExtension(currentTab.name);
                        let currentContent = '';
                        if (currentTab.canonicalContent && currentAdapter) {
                            const exported = await currentAdapter.export(currentTab.canonicalContent);
                            currentContent = typeof exported === 'string' ? exported : await (exported as Blob).text();
                        }
                        store.setPendingConflict({
                            file: currentTab,
                            currentContent,
                            diskModified: freshFile.lastModified,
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
            debouncedDiskSave(currentTab.path);
        } else {
            debouncedDraftSave.cancel();
            debouncedDiskSave.cancel();
            await draftManager.clearDraft(currentTab.path);
        }
    }, [tabPath, updateTabContent, markDirty, debouncedDraftSave, debouncedDiskSave]);

    if (!tab) return null;

    if (!adapter) {
        return (
            <div className="flex flex-col items-center justify-center h-full text-gray-500">
                <AlertTriangle size={32} className="mb-2 text-yellow-500" />
                <p>Unsupported file format</p>
                <p className="text-sm">Cannot edit {tab.name}</p>
            </div>
        );
    }

    return (
        <div className="h-full relative">
            <div className="absolute top-2 right-4 z-10 flex items-center gap-2 text-xs">
                {error && (
                    <span className="text-red-500 flex items-center gap-1">
                        <AlertTriangle size={12} /> Save Failed
                    </span>
                )}
                {saving && (
                    <span className="text-gray-400 flex items-center gap-1">
                        <Save size={12} className="animate-pulse" /> Saving...
                    </span>
                )}
                {!saving && !error && !tab.isDirty && (
                    <span className="text-green-500 flex items-center gap-1">
                        <CheckCircle size={12} /> Saved
                    </span>
                )}
                <button 
                    onClick={async () => {
                        if (!tab.canonicalContent) return;
                        const caps = getFileSystemCapabilities();
                        if (!caps.supported) {
                            alert(caps.reason);
                            return;
                        }
                        try {
                            // @ts-ignore
                            const handle = await window.showSaveFilePicker({
                                suggestedName: tab.name.split('.')[0],
                                types: formatRegistry.getAllAdapters().map(a => ({
                                    description: a.name,
                                    accept: { [a.mimeType || 'text/plain']: a.extensions }
                                }))
                            });
                            const targetAdapter = formatRegistry.getAdapterForExtension(handle.name);
                            if (!targetAdapter) {
                                alert("Unsupported format selected.");
                                return;
                            }
                            const exportedString = await targetAdapter.export(tab.canonicalContent);
                            const writable = await handle.createWritable();
                            await writable.write(exportedString);
                            await writable.close();
                            alert("Export successful!");
                        } catch(e: any) {
                            if (e.name === 'SecurityError' || e.name === 'NotAllowedError') {
                                alert("Local file access permission was denied. Allow filesystem access and try again.");
                            } else if (e.name !== 'AbortError') {
                                alert("Export failed: " + e.message);
                            }
                        }
                    }}
                    className="ml-2 px-2 py-1 bg-gray-100 text-gray-700 hover:bg-gray-200 rounded border border-gray-300"
                >
                    Export As...
                </button>
            </div>

            <LexicalEditorComponent 
                canonicalContent={tab.canonicalContent} 
                onChange={handleContentChange} 
            />
        </div>
    );
};
