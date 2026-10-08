import { useProjectStore } from '../store/useProjectStore';
import { useProviderStore } from '../store/useProviderStore';
import { CheckCircle, Save, AlertCircle } from 'lucide-react';

export const StatusBar = () => {
    const { wordCount, charCount, saving, activeProject, activeDocumentId } = useProjectStore();
    const { providers } = useProviderStore();
    
    const activeProvider = providers.find(p => p.is_active);

    return (
        <footer className="h-7 bg-gray-100 border-t border-gray-200 flex items-center justify-between px-4 text-xs text-gray-500 shrink-0 select-none">
            <div className="flex items-center gap-4">
                {activeProject ? (
                    <>
                        <span>{activeDocumentId ? 'Editing' : 'Ready'}</span>
                        <span className="hidden sm:inline">Words: {wordCount}</span>
                        <span className="hidden sm:inline">Chars: {charCount}</span>
                    </>
                ) : (
                    <span>No project active</span>
                )}
            </div>
            
            <div className="flex items-center gap-4">
                <span className="flex items-center gap-1">
                    {saving ? (
                        <><Save size={12} className="animate-pulse text-blue-500" /> Saving...</>
                    ) : (
                        <><CheckCircle size={12} className="text-green-500" /> Saved</>
                    )}
                </span>
                
                {activeProvider ? (
                    <span className="bg-blue-100 text-blue-700 px-1.5 rounded">{activeProvider.default_model}</span>
                ) : (
                    <span className="flex items-center gap-1 text-red-500"><AlertCircle size={12}/> No AI Provider</span>
                )}
            </div>
        </footer>
    );
};
