import { useMemo } from 'react';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import { useProviderStore } from '../store/useProviderStore';
import type { ElementNode, TextNode } from '../features/formats/CanonicalDocument';
import { CheckCircle, Save, AlertCircle } from 'lucide-react';

const extractText = (nodes: (TextNode | ElementNode)[]): string => {
    let text = '';
    for (const node of nodes) {
        if (node.type === 'text') {
            text += node.text;
        } else if ('children' in node && Array.isArray(node.children)) {
            text += extractText(node.children) + ' ';
        }
    }
    return text;
};

export const StatusBar = () => {
    const { openTabs, activeTabPath } = useWorkspaceStore();
    const { providers } = useProviderStore();

    const activeFile = openTabs.find(tab => tab.path === activeTabPath);
    const activeProvider = providers.find(p => p.is_active);

    const children = activeFile?.canonicalContent?.children;
    const { wordCount, charCount } = useMemo(() => {
        if (!children) {
            return { wordCount: 0, charCount: 0 };
        }
        const text = extractText(children);
        const chars = text.length;
        const words = text.trim().length > 0 ? text.trim().split(/\s+/).filter(Boolean).length : 0;
        return { wordCount: words, charCount: chars };
    }, [children]);

    const isSaving = (activeFile as any)?.isSaving ?? false;

    return (
        <footer className="h-7 bg-gray-100 border-t border-gray-200 flex items-center justify-between px-4 text-xs text-gray-500 shrink-0 select-none">
            <div className="flex items-center gap-4">
                <span className="font-medium text-gray-700">
                    {activeFile ? activeFile.name : 'No file open'}
                </span>
            </div>

            <div className="flex items-center gap-4">
                {activeFile && (
                    <>
                        <span className="hidden sm:inline">{wordCount} words</span>
                        <span className="hidden sm:inline">{charCount} characters</span>
                    </>
                )}
            </div>

            <div className="flex items-center gap-4">
                {activeFile && (
                    <span className="flex items-center gap-1">
                        {isSaving ? (
                            <>
                                <Save size={12} className="animate-pulse text-blue-500" /> Saving...
                            </>
                        ) : activeFile.isDirty ? (
                            <span className="flex items-center gap-1 text-amber-600">
                                <AlertCircle size={12} /> Unsaved changes
                            </span>
                        ) : (
                            <span className="flex items-center gap-1 text-green-600">
                                <CheckCircle size={12} /> Saved
                            </span>
                        )}
                    </span>
                )}

                {activeProvider ? (
                    <span className="bg-blue-100 text-blue-700 px-1.5 py-0.5 rounded text-[11px]">
                        {activeProvider.default_model}
                    </span>
                ) : (
                    <span className="flex items-center gap-1 text-red-500">
                        <AlertCircle size={12} /> No AI Provider
                    </span>
                )}
            </div>
        </footer>
    );
};
