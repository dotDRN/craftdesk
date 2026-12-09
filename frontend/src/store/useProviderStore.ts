import { create } from 'zustand';
import { apiClient } from '../api/client';
import type { QuotaUpdateEventPayload } from '../api/aiClient';

export interface EnabledModelItem {
  id: string;
  label?: string | null;
  context_window?: number | null;
  input_price_per_1m?: number | null;
  output_price_per_1m?: number | null;
}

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
  enabled_models?: EnabledModelItem[] | null;
  has_api_key?: boolean;
  api_key_hint?: string | null;
  fallback_priority?: number;
  budget_type?: string;
  budget_limit?: number | null;
  budget_period?: string;
}

export interface ModelSelection {
  providerId: string;
  model: string;
}

export type QuotaStateStatus =
  | 'available'
  | 'warning'
  | 'cooldown'
  | 'budget_reached'
  | 'credits_exhausted'
  | 'offline';

export interface ModelQuotaStatus {
  provider_id: string;
  provider_name: string;
  provider_type: string;
  model: string;
  label?: string;
  is_local: boolean;
  status: QuotaStateStatus;
  remaining_percent: number | null;
  percent_source: 'local' | 'openrouter_credits' | 'user_budget' | 'rate_limit' | 'none';
  reset_at: number | null;
  reset_label?: string | null;
  reason?: string | null;
  usage_today: {
    requests: number;
    prompt_tokens: number;
    completion_tokens: number;
    cost_usd: number;
  };
  usage_period: {
    requests: number;
    tokens: number;
    cost_usd: number;
    budget_type: string;
    budget_limit: number | null;
    budget_period: string;
  };
  rate_limits?: {
    rpm_limit: number | null;
    rpm_remaining: number | null;
    tpm_limit: number | null;
    tpm_remaining: number | null;
  };
  credit_limit_usd?: number | null;
  credit_remaining_usd?: number | null;
  context_window: number;
}

export interface RoutingPrefs {
  fallback_mode: 'auto' | 'cheaper_or_local' | 'ask';
  fallback_chain: Array<{ provider_id: string; model: string }>;
  interaction_bar_model?: { provider_id: string; model: string } | null;
  chat_model?: { provider_id: string; model: string } | null;
}

export interface ProviderCatalogEntry {
  provider_type: string;
  label: string;
  default_base_url: string;
  requires_api_key: boolean;
  is_local: boolean;
  description: string;
  curated_models: EnabledModelItem[];
}

export interface LoadedOllamaModel {
  name: string;
  size: number;
  size_vram: number;
  expires_at?: string | null;
}

export interface ProviderTestResult {
  id: string;
  connected: boolean;
  model_available: boolean;
  status: 'ok' | 'error';
  error_type?: string | null;
  message: string;
}

export interface EnabledModelOption {
  key: string;
  provider: AIProvider;
  model: string;
  label: string;
  isLocal: boolean;
  contextWindow: number;
  quota?: ModelQuotaStatus;
}

const SURFACE_STORAGE_KEY = 'writing-studio-surface-models';

function loadPersistedSurfaceSelections(): {
  chatSelection: ModelSelection | null;
  interactionBarSelection: ModelSelection | null;
} {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(SURFACE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          chatSelection:
            parsed?.chatSelection?.providerId && parsed?.chatSelection?.model
              ? parsed.chatSelection
              : null,
          interactionBarSelection:
            parsed?.interactionBarSelection?.providerId &&
            parsed?.interactionBarSelection?.model
              ? parsed.interactionBarSelection
              : null,
        };
      }
    }
  } catch {
    // ignore storage read error
  }
  return { chatSelection: null, interactionBarSelection: null };
}

function savePersistedSurfaceSelections(
  chatSelection: ModelSelection | null,
  interactionBarSelection: ModelSelection | null,
): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(
        SURFACE_STORAGE_KEY,
        JSON.stringify({ chatSelection, interactionBarSelection }),
      );
    }
  } catch {
    // ignore storage write error
  }
}

export function quotaKey(providerId: string, model: string): string {
  return `${providerId}::${model}`;
}

export function formatResetCountdown(resetAt: number | null | undefined, nowSeconds?: number): string {
  if (!resetAt) return '';
  const now = nowSeconds ?? Date.now() / 1000;
  const diff = Math.max(0, Math.ceil(resetAt - now));
  if (diff <= 0) return 'now';
  if (diff < 60) return `${diff}s`;
  const mins = Math.floor(diff / 60);
  const secs = diff % 60;
  if (mins < 60) return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hrs < 24) return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
  const days = Math.floor(hrs / 24);
  return `${days}d ${hrs % 24}h`;
}

interface ProviderStore {
  providers: AIProvider[];
  loading: boolean;
  error: string | null;
  testingProviderId: string | null;
  testResults: Record<string, ProviderTestResult>;
  chatSelection: ModelSelection | null;
  interactionBarSelection: ModelSelection | null;
  quotaStatuses: Record<string, ModelQuotaStatus>;
  hasAnyAvailableModel: boolean;
  earliestResetAt: number | null;
  earliestResetModel: string | null;
  routingPrefs: RoutingPrefs;
  catalog: ProviderCatalogEntry[];
  discoveredModels: Record<string, EnabledModelItem[]>;
  loadedLocalModels: Record<string, LoadedOllamaModel[]>;

  fetchProviders: () => Promise<void>;
  addProvider: (
    data: Omit<AIProvider, 'id' | 'is_active'> & { api_key?: string },
  ) => Promise<void>;
  updateProvider: (
    id: string,
    data: Partial<
      Pick<
        AIProvider,
        | 'name'
        | 'base_url'
        | 'default_model'
        | 'context_window'
        | 'utility_model'
        | 'is_utility'
        | 'enabled_models'
        | 'fallback_priority'
        | 'budget_type'
        | 'budget_limit'
        | 'budget_period'
      >
    > & { api_key?: string },
  ) => Promise<void>;
  setUtilityProvider: (id: string) => Promise<void>;
  setActiveProvider: (id: string) => Promise<void>;
  deleteProvider: (id: string) => Promise<void>;
  testProvider: (id: string) => Promise<ProviderTestResult | null>;

  setChatSelection: (sel: ModelSelection) => void;
  setInteractionBarSelection: (sel: ModelSelection) => void;
  fetchQuotaStatus: () => Promise<void>;
  fetchCatalog: () => Promise<void>;
  discoverProviderModels: (id: string) => Promise<EnabledModelItem[]>;
  fetchLoadedLocalModels: (id: string) => Promise<LoadedOllamaModel[]>;
  updateRoutingPrefs: (prefs: Partial<RoutingPrefs>) => Promise<void>;
  resetProviderQuotaLock: (id: string, model?: string) => Promise<void>;
  applyQuotaUpdate: (evt: QuotaUpdateEventPayload) => void;

  getEnabledModelOptions: () => EnabledModelOption[];
  resolveSurfaceModel: (surface: 'chat' | 'interaction_bar') => EnabledModelOption | null;
  getLocalConcurrencyWarning: () => string | null;
}

const initialSurface = loadPersistedSurfaceSelections();

export const useProviderStore = create<ProviderStore>((set, get) => ({
  providers: [],
  loading: false,
  error: null,
  testingProviderId: null,
  testResults: {},
  chatSelection: initialSurface.chatSelection,
  interactionBarSelection: initialSurface.interactionBarSelection,
  quotaStatuses: {},
  hasAnyAvailableModel: true,
  earliestResetAt: null,
  earliestResetModel: null,
  routingPrefs: {
    fallback_mode: 'auto',
    fallback_chain: [],
    interaction_bar_model: null,
    chat_model: null,
  },
  catalog: [],
  discoveredModels: {},
  loadedLocalModels: {},

  fetchProviders: async () => {
    set({ loading: true, error: null });
    try {
      const data = await apiClient.get('/providers');
      set({ providers: Array.isArray(data) ? data : [], loading: false });
    } catch (err: any) {
      set({ error: err.message, loading: false });
    }
  },

  addProvider: async (data) => {
    set({ loading: true, error: null });
    try {
      await apiClient.post('/providers', data);
      await get().fetchProviders();
      await get().fetchQuotaStatus().catch(() => {});
    } catch (err: any) {
      set({ error: err.message, loading: false });
    }
  },

  updateProvider: async (id, data) => {
    set({ loading: true, error: null });
    try {
      await apiClient.patch(`/providers/${id}`, data);
      await get().fetchProviders();
      await get().fetchQuotaStatus().catch(() => {});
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
      await get().fetchQuotaStatus().catch(() => {});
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
      if (result.status === 'ok') {
        get().fetchQuotaStatus().catch(() => {});
      }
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

  setChatSelection: (sel) => {
    savePersistedSurfaceSelections(sel, get().interactionBarSelection);
    set({ chatSelection: sel });
  },

  setInteractionBarSelection: (sel) => {
    savePersistedSurfaceSelections(get().chatSelection, sel);
    set({ interactionBarSelection: sel });
  },

  fetchQuotaStatus: async () => {
    if (import.meta.env.MODE === 'test') return;
    try {
      const res = await apiClient.get('/providers/quota-status');
      const map: Record<string, ModelQuotaStatus> = {};
      for (const item of res?.models || []) {
        map[quotaKey(item.provider_id, item.model)] = item;
      }
      const nextPrefs: RoutingPrefs = res?.routing_prefs || get().routingPrefs;
      set((state) => {
        // Hydrate surface defaults from backend routing_prefs if local selection is unset
        const nextChat =
          state.chatSelection ??
          (nextPrefs.chat_model
            ? {
                providerId: nextPrefs.chat_model.provider_id,
                model: nextPrefs.chat_model.model,
              }
            : null);
        const nextBar =
          state.interactionBarSelection ??
          (nextPrefs.interaction_bar_model
            ? {
                providerId: nextPrefs.interaction_bar_model.provider_id,
                model: nextPrefs.interaction_bar_model.model,
              }
            : null);
        return {
          quotaStatuses: map,
          hasAnyAvailableModel:
            typeof res?.has_any_available === 'boolean' ? res.has_any_available : true,
          earliestResetAt: res?.earliest_reset_at ?? null,
          earliestResetModel: res?.earliest_reset_model ?? null,
          routingPrefs: nextPrefs,
          chatSelection: nextChat,
          interactionBarSelection: nextBar,
        };
      });
    } catch {
      // keep existing quota state on transient network error
    }
  },

  fetchCatalog: async () => {
    try {
      const res = await apiClient.get('/providers/catalog');
      set({ catalog: Array.isArray(res?.presets) ? res.presets : [] });
    } catch {
      // ignore catalog errors
    }
  },

  discoverProviderModels: async (id) => {
    try {
      const res = await apiClient.get(`/providers/${id}/models`);
      const models: EnabledModelItem[] = Array.isArray(res?.models) ? res.models : [];
      set((state) => ({
        discoveredModels: { ...state.discoveredModels, [id]: models },
      }));
      return models;
    } catch {
      return [];
    }
  },

  fetchLoadedLocalModels: async (id) => {
    try {
      const res = await apiClient.get(`/providers/${id}/loaded`);
      const loaded: LoadedOllamaModel[] = Array.isArray(res?.loaded) ? res.loaded : [];
      set((state) => ({
        loadedLocalModels: { ...state.loadedLocalModels, [id]: loaded },
      }));
      return loaded;
    } catch {
      return [];
    }
  },

  updateRoutingPrefs: async (prefs) => {
    const merged: RoutingPrefs = { ...get().routingPrefs, ...prefs };
    set({ routingPrefs: merged });
    try {
      const res = await apiClient.put('/providers/routing-preferences', prefs);
      if (res?.routing_prefs) {
        set({ routingPrefs: res.routing_prefs });
      }
    } catch (err: any) {
      set({ error: err.message });
    }
  },

  resetProviderQuotaLock: async (id, model) => {
    try {
      const qs = model ? `?model=${encodeURIComponent(model)}` : '';
      await apiClient.post(`/providers/${id}/reset-quota-status${qs}`);
      await get().fetchQuotaStatus();
    } catch (err: any) {
      set({ error: err.message });
    }
  },

  applyQuotaUpdate: (evt) => {
    set((state) => {
      const k = quotaKey(evt.provider_id, evt.model);
      const existing = state.quotaStatuses[k];
      if (!existing) return state;
      const updated: ModelQuotaStatus = {
        ...existing,
        status: evt.status as QuotaStateStatus,
        remaining_percent:
          evt.remaining_percent !== undefined
            ? evt.remaining_percent
            : existing.remaining_percent,
        reset_at: evt.reset_at !== undefined ? evt.reset_at : existing.reset_at,
        reason: evt.reason !== undefined ? evt.reason : existing.reason,
        usage_today: evt.usage_today ?? existing.usage_today,
      };
      const nextMap = { ...state.quotaStatuses, [k]: updated };
      const allEntries = Object.values(nextMap);
      const anyAvail =
        allEntries.length === 0 ||
        allEntries.some((m) => m.status === 'available' || m.status === 'warning');
      const resets = allEntries
        .filter((m) => m.reset_at && m.status !== 'available' && m.status !== 'warning')
        .sort((a, b) => (a.reset_at || 0) - (b.reset_at || 0));
      return {
        quotaStatuses: nextMap,
        hasAnyAvailableModel: anyAvail,
        earliestResetAt: anyAvail ? null : (resets[0]?.reset_at ?? null),
        earliestResetModel: anyAvail ? null : (resets[0]?.model ?? null),
      };
    });
  },

  getEnabledModelOptions: () => {
    const { providers, quotaStatuses } = get();
    const options: EnabledModelOption[] = [];
    for (const p of providers) {
      const isLocal = p.provider_type === 'ollama';
      const items =
        p.enabled_models && p.enabled_models.length > 0
          ? p.enabled_models
          : [{ id: p.default_model, label: p.default_model, context_window: p.context_window }];
      const seen = new Set<string>();
      for (const item of items) {
        const mid = (item?.id || '').trim();
        if (!mid || seen.has(mid)) continue;
        seen.add(mid);
        const q = quotaStatuses[quotaKey(p.id, mid)];
        options.push({
          key: quotaKey(p.id, mid),
          provider: p,
          model: mid,
          label: item.label || mid,
          isLocal,
          contextWindow: q?.context_window || item.context_window || p.context_window || 12288,
          quota: q,
        });
      }
    }
    return options;
  },

  resolveSurfaceModel: (surface) => {
    const { providers, chatSelection, interactionBarSelection, routingPrefs } = get();
    const options = get().getEnabledModelOptions();
    if (options.length === 0) return null;

    const chosen = surface === 'chat' ? chatSelection : interactionBarSelection;
    if (chosen) {
      const exact = options.find(
        (o) => o.provider.id === chosen.providerId && o.model === chosen.model,
      );
      if (exact) return exact;
    }

    const prefRef =
      surface === 'chat' ? routingPrefs.chat_model : routingPrefs.interaction_bar_model;
    if (prefRef) {
      const prefMatch = options.find(
        (o) => o.provider.id === prefRef.provider_id && o.model === prefRef.model,
      );
      if (prefMatch) return prefMatch;
    }

    const activeProvider = providers.find((p) => p.is_active) || providers[0];
    if (activeProvider) {
      const defaultOpt = options.find(
        (o) => o.provider.id === activeProvider.id && o.model === activeProvider.default_model,
      );
      if (defaultOpt) return defaultOpt;
      const firstFromActive = options.find((o) => o.provider.id === activeProvider.id);
      if (firstFromActive) return firstFromActive;
    }

    return options[0];
  },

  getLocalConcurrencyWarning: () => {
    const chatOpt = get().resolveSurfaceModel('chat');
    const barOpt = get().resolveSurfaceModel('interaction_bar');
    if (!chatOpt || !barOpt) return null;
    if (!chatOpt.isLocal || !barOpt.isLocal) return null;
    if (chatOpt.model === barOpt.model) return null;
    const chatBase = (chatOpt.provider.base_url || 'http://localhost:11434').replace(/\/+$/, '');
    const barBase = (barOpt.provider.base_url || 'http://localhost:11434').replace(/\/+$/, '');
    if (chatBase !== barBase) return null;
    return `Chat (${chatOpt.model}) & Bar (${barOpt.model}) use different local models on the same Ollama server — running both at once may swap VRAM.`;
  },
}));
