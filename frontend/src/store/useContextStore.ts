import { create } from 'zustand';

export interface ExternalFile {
    id: string; // generated locally
    name: string;
    content: string;
    isAttached: boolean; // True if actively used as AI context
    handle?: any; // FileSystemFileHandle if using File System Access API
}

interface ContextStore {
    externalFiles: ExternalFile[];
    loading: boolean;
    error: string | null;

    importFiles: () => Promise<void>;
    removeFile: (id: string) => void;
    toggleAttachment: (id: string) => void;
    clearError: () => void;
    getAttachedFiles: () => { name: string; content: string }[];
}

export const useContextStore = create<ContextStore>((set, get) => ({
    externalFiles: [],
    loading: false,
    error: null,

    importFiles: async () => {
        set({ loading: true, error: null });
        try {
            // Check if File System Access API is supported
            if ('showOpenFilePicker' in window) {
                const handles = await (window as any).showOpenFilePicker({
                    multiple: true,
                    types: [
                        {
                            description: 'Text Files',
                            accept: {
                                'text/plain': ['.txt'],
                                'text/markdown': ['.md']
                            },
                        },
                    ],
                });

                const newFiles: ExternalFile[] = [];
                for (const handle of handles) {
                    const file = await handle.getFile();
                    if (file.size > 1024 * 1024) { // 1MB limit
                        set({ error: `File ${file.name} is too large. Maximum size is 1MB.` });
                        continue;
                    }
                    const content = await file.text();
                    if (content.trim().length === 0) {
                        set({ error: `File ${file.name} is empty.` });
                        continue;
                    }
                    
                    const existing = get().externalFiles.find(f => f.name === file.name);
                    if (!existing) {
                        newFiles.push({
                            id: crypto.randomUUID(),
                            name: file.name,
                            content: content,
                            isAttached: false,
                            handle: handle
                        });
                    }
                }

                set(state => ({
                    externalFiles: [...state.externalFiles, ...newFiles],
                    loading: false
                }));
            } else {
                // Fallback to <input type="file">
                const input = document.createElement('input');
                input.type = 'file';
                input.multiple = true;
                input.accept = '.txt,.md';
                
                input.onchange = async (e: any) => {
                    const files = e.target.files;
                    if (!files) return set({ loading: false });

                    const newFiles: ExternalFile[] = [];
                    for (let i = 0; i < files.length; i++) {
                        const file = files[i];
                        if (file.size > 1024 * 1024) {
                            set({ error: `File ${file.name} is too large. Maximum size is 1MB.` });
                            continue;
                        }
                        const content = await file.text();
                        if (content.trim().length === 0) {
                            set({ error: `File ${file.name} is empty.` });
                            continue;
                        }
                        
                        const existing = get().externalFiles.find(f => f.name === file.name);
                        if (!existing) {
                            newFiles.push({
                                id: crypto.randomUUID(),
                                name: file.name,
                                content: content,
                                isAttached: false
                            });
                        }
                    }

                    set(state => ({
                        externalFiles: [...state.externalFiles, ...newFiles],
                        loading: false
                    }));
                };
                input.click();
            }
        } catch (err: any) {
            // User cancellation throws an AbortError, which we ignore
            if (err.name !== 'AbortError') {
                set({ error: err.message || 'Failed to read files', loading: false });
            } else {
                set({ loading: false });
            }
        }
    },

    removeFile: (id: string) => {
        set(state => ({
            externalFiles: state.externalFiles.filter(f => f.id !== id)
        }));
    },

    toggleAttachment: (id: string) => {
        set(state => ({
            externalFiles: state.externalFiles.map(f => 
                f.id === id ? { ...f, isAttached: !f.isAttached } : f
            )
        }));
    },

    clearError: () => set({ error: null }),
    
    getAttachedFiles: () => {
        return get().externalFiles
            .filter(f => f.isAttached)
            .map(f => ({ name: f.name, content: f.content }));
    }
}));
