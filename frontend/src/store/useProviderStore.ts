import { create } from 'zustand';
import { apiClient } from '../api/client';

export interface AIProvider {
    id: string;
    name: string;
    provider_type: string;
    base_url?: string;
    default_model: string;
    is_active: boolean;
    context_window?: number | null;
    utility_model?: string | null;
    is_utility?: boolean;
}

export interface ProviderTestResult {
    id: string;
    connected: boolean;
    model_available: boolean;
    status: 'ok' | 'error';
    error_type?: string | null;
    message: string;
}

interface ProviderStore {
    providers: AIProvider[];
    loading: boolean;
    error: string | null;
    testingProviderId: string | null;
    testResults: Record<string, ProviderTestResult>;
    fetchProviders: () => Promise<void>;
    addProvider: (data: Omit<AIProvider, 'id' | 'is_active'> & { api_key?: string }) => Promise<void>;
    updateProvider: (
        id: string,
        data: Partial<Pick<AIProvider, 'name' | 'base_url' | 'default_model' | 'context_window' | 'utility_model' | 'is_utility'>> & { api_key?: string }
    ) => Promise<void>;
    setUtilityProvider: (id: string) => Promise<void>;
    setActiveProvider: (id: string) => Promise<void>;
    deleteProvider: (id: string) => Promise<void>;
    testProvider: (id: string) => Promise<ProviderTestResult | null>;
}

export const useProviderStore = create<ProviderStore>((set, get) => ({
    providers: [],
    loading: false,
    error: null,
    testingProviderId: null,
    testResults: {},
    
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

    updateProvider: async (id, data) => {
        set({ loading: true, error: null });
        try {
            await apiClient.patch(`/providers/${id}`, data);
            await get().fetchProviders();
        } catch (err: any) {
            set({ error: err.message, loading: false });
        }
    },

    setUtilityProvider: async (id) => {
        set({ loading: true, error: null });
        try {
            await apiClient.put(`/providers/${id}/utility`);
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
    },

    testProvider: async (id) => {
        set({ testingProviderId: id, error: null });
        try {
            const result: ProviderTestResult = await apiClient.post(`/providers/${id}/test`);
            set((state) => ({
                testingProviderId: null,
                testResults: { ...state.testResults, [id]: result },
            }));
            return result;
        } catch (err: any) {
            const fallbackResult: ProviderTestResult = {
                id,
                connected: false,
                model_available: false,
                status: 'error',
                error_type: 'network_failure',
                message: err.message || 'Connection test failed',
            };
            set((state) => ({
                testingProviderId: null,
                testResults: { ...state.testResults, [id]: fallbackResult },
            }));
            return fallbackResult;
        }
    },
}));
