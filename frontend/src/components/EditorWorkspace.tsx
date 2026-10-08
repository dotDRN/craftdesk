import { getFileSystemCapabilities } from '../features/workspace/FileSystemCapabilities';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import { X, CheckCircle, Save, AlertTriangle } from 'lucide-react';
import { LexicalEditorComponent } from './LexicalEditorComponent';
import { useCallback, useState } from 'react';
import { formatRegistry } from '../features/formats/FormatRegistry';
import debounce from 'lodash.debounce';
import type { LexicalEditor } from 'lexical';
import { lexicalToCanonical } from '../features/editor/CanonicalLexicalConverter';
import type { CanonicalDocument } from '../features/formats/CanonicalDocument';

export const EditorWorkspace = () => {
    const { openTabs, activeTabPath, setActiveTab, closeTab } = useWorkspaceStore();
    const activeTab = openTabs.find(t => t.path === activeTabPath);
    
    if (openTabs.length === 0) {
        return (
            <div className="flex-1 flex items-center justify-center bg-gray-50 h-full">
                <div className="text-center text-gray-500">
                    <p>No files open</p>
                    <p className="text-sm mt-2">Select a file from the explorer to begin writing.</p>
                </div>
            </div>
        );
    }

    return (
        <div className="flex-1 flex flex-col h-full bg-white relative">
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
        </div>
    );
};

const EditorContainer = ({ tabPath }: { tabPath: string }) => {
    const { openTabs, updateTabContent, markDirty } = useWorkspaceStore();
    const tab = openTabs.find(t => t.path === tabPath);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const adapter = tab ? formatRegistry.getAdapterForExtension(tab.name) : undefined;

    // eslint-disable-next-line react-hooks/exhaustive-deps
    const debouncedSave = useCallback(
        debounce(async (tabId: string, canonicalContent: CanonicalDocument) => {
            const storeState = useWorkspaceStore.getState();
            const currentTab = storeState.openTabs.find(t => t.id === tabId);
            if (!currentTab) return;
            if (!adapter) return;
            try {
                setSaving(true);
                setError(null);
                
                // Export Canonical Document to target format string
                const exportedString = await adapter.export(canonicalContent);
                
                // Write to real file system using File System Access API
                const writable = await currentTab.handle.createWritable();
                await writable.write(exportedString);
                await writable.close();
                
                markDirty(currentTab.path, false);
            } catch (err: any) {
                console.error("Save failed", err);
                setError(err.message);
            } finally {
                setSaving(false);
            }
        }, 1000),
        [markDirty, adapter]
    );

    const handleContentChange = (editor: LexicalEditor, _wordCount: number, _charCount: number) => {
        if (tab) {
            markDirty(tab.path, true);
            const canonical = lexicalToCanonical(editor);
            updateTabContent(tab.path, canonical);
            if (tab.id) debouncedSave(tab.id, canonical);
        }
    };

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






