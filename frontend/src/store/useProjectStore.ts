import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { apiClient } from '../api/client';

export interface Document {
    id: string;
    project_id: string;
    title: string;
    content: string;
    created_at: string;
    updated_at: string;
}

export interface Project {
    id: string;
    name: string;
    created_at: string;
    updated_at: string;
    documents?: Document[];
}

interface ProjectStore {
    projects: Project[];
    activeProject: Project | null;
    openDocuments: Document[];
    activeDocumentId: string | null;
    loading: boolean;
    saving: boolean;
    error: string | null;
    
    wordCount: number;
    charCount: number;

    fetchProjects: () => Promise<void>;
    createProject: (name: string) => Promise<void>;
    selectProject: (id: string) => Promise<void>;
    createDocument: (title: string) => Promise<void>;
    openDocument: (doc: Document) => void;
    closeDocument: (id: string) => void;
    setActiveDocument: (id: string) => void;
    updateDocument: (id: string, content: string, title?: string) => Promise<void>;
    setStats: (words: number, chars: number) => void;
}

export const useProjectStore = create<ProjectStore>()(
    persist(
        (set, get) => ({
    projects: [],
    activeProject: null,
    openDocuments: [],
    activeDocumentId: null,
    loading: false,
    saving: false,
    error: null,
    wordCount: 0,
    charCount: 0,

    setStats: (words, chars) => set({ wordCount: words, charCount: chars }),

    fetchProjects: async () => {
        set({ loading: true, error: null });
        try {
            const data = await apiClient.get('/projects');
            set({ projects: data, loading: false });
        } catch (err: any) {
            set({ error: err.message, loading: false });
        }
    },

    createProject: async (name: string) => {
        set({ loading: true, error: null });
        try {
            const newProject = await apiClient.post('/projects', { name });
            const { projects } = get();
            set({ projects: [newProject, ...projects], loading: false });
            // Optionally auto-select
            await get().selectProject(newProject.id);
        } catch (err: any) {
            set({ error: err.message, loading: false });
        }
    },

    selectProject: async (id: string) => {
        set({ loading: true, error: null });
        try {
            const data = await apiClient.get(`/projects/${id}`);
            set({ 
                activeProject: data, 
                loading: false,
                // Clear open documents when switching projects
                openDocuments: [],
                activeDocumentId: null
            });
        } catch (err: any) {
            set({ error: err.message, loading: false });
        }
    },

    createDocument: async (title: string) => {
        const { activeProject } = get();
        if (!activeProject) return;

        set({ loading: true, error: null });
        try {
            const newDoc = await apiClient.post(`/projects/${activeProject.id}/documents`, { title, content: '' });
            
            // Update active project's documents list
            set(state => ({
                activeProject: state.activeProject ? {
                    ...state.activeProject,
                    documents: [...(state.activeProject.documents || []), newDoc]
                } : null,
                loading: false
            }));
            
            // Auto open and select the new document
            get().openDocument(newDoc);
        } catch (err: any) {
            set({ error: err.message, loading: false });
        }
    },

    openDocument: (doc: Document) => {
        const { openDocuments } = get();
        const isOpen = openDocuments.find(d => d.id === doc.id);
        
        if (!isOpen) {
            set({ openDocuments: [...openDocuments, doc] });
        }
        set({ activeDocumentId: doc.id });
    },

    closeDocument: (id: string) => {
        const { openDocuments, activeDocumentId } = get();
        const remaining = openDocuments.filter(d => d.id !== id);
        
        let newActiveId = activeDocumentId;
        if (activeDocumentId === id) {
            // Pick the previous tab if available, else null
            newActiveId = remaining.length > 0 ? remaining[remaining.length - 1].id : null;
        }
        
        set({ openDocuments: remaining, activeDocumentId: newActiveId });
    },

    setActiveDocument: (id: string) => {
        set({ activeDocumentId: id });
    },

    updateDocument: async (id: string, content: string, title?: string) => {
        set({ saving: true, error: null });
        try {
            const payload: any = { content };
            if (title) payload.title = title;
            
            const updatedDoc = await apiClient.put(`/documents/${id}`, payload);
            
            set(state => ({
                // Update in openDocuments
                openDocuments: state.openDocuments.map(d => d.id === id ? updatedDoc : d),
                // Update in activeProject.documents
                activeProject: state.activeProject ? {
                    ...state.activeProject,
                    documents: (state.activeProject.documents || []).map(d => d.id === id ? updatedDoc : d)
                } : null,
                saving: false
            }));
        } catch (err: any) {
            set({ error: err.message, saving: false });
        }
    }
        }),
        { name: 'writing-ai-project-store' }
    )
);
