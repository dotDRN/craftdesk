import { useProjectStore } from '../store/useProjectStore';
import { X, CheckCircle, Save } from 'lucide-react';
import { LexicalEditorComponent } from './LexicalEditorComponent';
import { useCallback } from 'react';
import debounce from 'lodash.debounce';

export const EditorWorkspace = () => {
    const { openDocuments, activeDocumentId, setActiveDocument, closeDocument, updateDocument, saving } = useProjectStore();
    const activeDoc = openDocuments.find(d => d.id === activeDocumentId);
    
    // Create a debounced save function
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const debouncedSave = useCallback(
        debounce((id: string, content: string) => {
            updateDocument(id, content);
        }, 1000),
        [updateDocument]
    );

    const handleContentChange = (content: string, wordCount: number, charCount: number) => {
        if (activeDoc) {
            debouncedSave(activeDoc.id, content);
            useProjectStore.getState().setStats(wordCount, charCount);
        }
    };

    if (openDocuments.length === 0) {
        return (
            <div className="flex-1 flex items-center justify-center bg-gray-50 h-full">
                <div className="text-center text-gray-500">
                    <p>No documents open</p>
                    <p className="text-sm mt-2">Select a document from the sidebar to begin writing.</p>
                </div>
            </div>
        );
    }

    return (
        <div className="flex-1 flex flex-col h-full bg-white relative">
            {/* Tabs */}
            <div className="flex bg-gray-100 border-b border-gray-200 overflow-x-auto">
                {openDocuments.map(doc => (
                    <div 
                        key={doc.id}
                        onClick={() => setActiveDocument(doc.id)}
                        className={`group flex items-center gap-2 px-4 py-2 border-r border-gray-200 cursor-pointer min-w-[120px] max-w-[200px] ${
                            activeDocumentId === doc.id ? 'bg-white border-t-2 border-t-blue-500 text-gray-900' : 'text-gray-600 hover:bg-gray-50'
                        }`}
                    >
                        <span className="text-sm truncate flex-1 select-none">{doc.title}</span>
                        <button 
                            onClick={(e) => {
                                e.stopPropagation();
                                closeDocument(doc.id);
                            }}
                            className={`p-0.5 rounded-sm opacity-0 group-hover:opacity-100 hover:bg-gray-200 ${activeDocumentId === doc.id ? 'opacity-100' : ''}`}
                        >
                            <X size={14} />
                        </button>
                    </div>
                ))}
            </div>

            {/* Editor Area */}
            {activeDoc && (
                <div className="flex-1 overflow-hidden flex flex-col relative">
                    <div className="absolute top-2 right-4 z-10 flex items-center gap-1 text-xs text-gray-400">
                        {saving ? (
                            <><Save size={12} className="animate-pulse" /> Saving...</>
                        ) : (
                            <><CheckCircle size={12} /> Saved</>
                        )}
                    </div>
                    
                    {/* We use a key so Lexical re-initializes when switching tabs. 
                        Ideally, we'd persist editor states or clear/set Lexical state natively, 
                        but re-mounting is a clean MVP way to ensure no state leakage between docs. */}
                    <LexicalEditorComponent 
                        key={activeDoc.id} 
                        initialContent={activeDoc.content} 
                        onChange={handleContentChange}
                    />
                </div>
            )}
        </div>
    );
};
