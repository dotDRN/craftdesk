import { create } from 'zustand';
import { apiClient } from '../api/client';

export interface AIProvider {
    id: string;
    name: string;
    provider_type: string;
    base_url?: string;
    default_model: string;
    is_active: boolean;
}

interface ProviderStore {
    providers: AIProvider[];
    loading: boolean;
    error: string | null;
    fetchProviders: () => Promise<void>;
    addProvider: (data: Omit<AIProvider, 'id' | 'is_active'> & { api_key?: string }) => Promise<void>;
    setActiveProvider: (id: string) => Promise<void>;
    deleteProvider: (id: string) => Promise<void>;
}

export const useProviderStore = create<ProviderStore>((set, get) => ({
    providers: [],
    loading: false,
    error: null,
    
    fetchProviders: async () => {
        set({ loading: true, error: null });
        try {
            const data = await apiClient.get('/providers');
            set({ providers: data, loading: false });
        } catch (err: any) {
            set({ error: err.message, loading: false });
        }
    },
    
    addProvider: async (data) => {
        set({ loading: true, error: null });
        try {
            await apiClient.post('/providers', data);
            await get().fetchProviders();
        } catch (err: any) {
            set({ error: err.message, loading: false });
        }
    },
    
    setActiveProvider: async (id) => {
        set({ loading: true, error: null });
        try {
            await apiClient.put(`/providers/${id}/active`);
            await get().fetchProviders();
        } catch (err: any) {
            set({ error: err.message, loading: false });
        }
    },
    
    deleteProvider: async (id) => {
        set({ loading: true, error: null });
        try {
            await apiClient.delete(`/providers/${id}`);
            await get().fetchProviders();
        } catch (err: any) {
            set({ error: err.message, loading: false });
        }
    }
}));
