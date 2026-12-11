import { useEffect, useMemo, useState } from 'react';
import {
  formatResetCountdown,
  quotaKey,
  useProviderStore,
  type EnabledModelItem,
} from '../stores/useProviderStore';
import {
  Trash2,
  CheckCircle,
  Circle,
  Plus,
  AlertCircle,
  Activity,
  Cpu,
  Cloud,
  RefreshCw,
  ShieldAlert,
  ArrowUp,
  ArrowDown,
  KeyRound,
  Unlock,
} from 'lucide-react';

const FALLBACK_PRESETS = [
  {
    provider_type: 'ollama',
    label: 'Ollama (Local)',
    default_base_url: 'http://localhost:11434',
    requires_api_key: false,
    is_local: true,
    curated_models: [
      { id: 'qwen3:8b', label: 'Qwen 3 8B', context_window: 32768 },
      { id: 'llama3.1:8b', label: 'Llama 3.1 8B', context_window: 131072 },
    ],
  },
  {
    provider_type: 'openai',
    label: 'OpenAI (GPT)',
    default_base_url: 'https://api.openai.com/v1',
    requires_api_key: true,
    is_local: false,
    curated_models: [
      { id: 'gpt-4.1', label: 'GPT-4.1', context_window: 1047576 },
      { id: 'gpt-4.1-mini', label: 'GPT-4.1 Mini', context_window: 1047576 },
      { id: 'gpt-4o', label: 'GPT-4o', context_window: 128000 },
      { id: 'o4-mini', label: 'o4-mini', context_window: 200000 },
    ],
  },
  {
    provider_type: 'anthropic',
    label: 'Anthropic (Claude)',
    default_base_url: 'https://api.anthropic.com',
    requires_api_key: true,
    is_local: false,
    curated_models: [
      { id: 'claude-sonnet-4-20250514', label: 'Claude Sonnet 4', context_window: 200000 },
      { id: 'claude-3-7-sonnet-latest', label: 'Claude 3.7 Sonnet', context_window: 200000 },
      { id: 'claude-3-5-haiku-latest', label: 'Claude 3.5 Haiku', context_window: 200000 },
    ],
  },
  {
    provider_type: 'gemini',
    label: 'Google Gemini',
    default_base_url: 'https://generativelanguage.googleapis.com',
    requires_api_key: true,
    is_local: false,
    curated_models: [
      { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', context_window: 1048576 },
      { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', context_window: 1048576 },
      { id: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash', context_window: 1048576 },
    ],
  },
  {
    provider_type: 'openrouter',
    label: 'OpenRouter',
    default_base_url: 'https://openrouter.ai/api/v1',
    requires_api_key: true,
    is_local: false,
    curated_models: [
      { id: 'anthropic/claude-sonnet-4', label: 'Claude Sonnet 4 (OR)', context_window: 200000 },
      { id: 'google/gemini-2.5-flash', label: 'Gemini 2.5 Flash (OR)', context_window: 1048576 },
      { id: 'openai/gpt-4.1', label: 'GPT-4.1 (OR)', context_window: 1047576 },
    ],
  },
  {
    provider_type: 'openai_compatible',
    label: 'Custom OpenAI-Compatible',
    default_base_url: 'https://api.openai.com/v1',
    requires_api_key: true,
    is_local: false,
    curated_models: [],
  },
];

export const ProviderSettings: React.FC = () => {
  const {
    providers,
    loading,
    error,
    testingProviderId,
    testResults,
    quotaStatuses,
    routingPrefs,
    catalog,
    discoveredModels,
    loadedLocalModels,
    fetchProviders,
    fetchQuotaStatus,
    fetchCatalog,
    discoverProviderModels,
    fetchLoadedLocalModels,
    addProvider,
    updateProvider,
    setUtilityProvider,
    setActiveProvider,
    deleteProvider,
    testProvider,
    updateRoutingPrefs,
    resetProviderQuotaLock,
    getEnabledModelOptions,
  } = useProviderStore();

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editCtxWindow, setEditCtxWindow] = useState<string>('');
  const [editUtilityModel, setEditUtilityModel] = useState<string>('');
  const [editApiKey, setEditApiKey] = useState<string>('');
  const [editBudgetType, setEditBudgetType] = useState<string>('none');
  const [editBudgetLimit, setEditBudgetLimit] = useState<string>('');
  const [editBudgetPeriod, setEditBudgetPeriod] = useState<string>('monthly');

  const [newModelInputs, setNewModelInputs] = useState<Record<string, string>>({});
  const [discoveringId, setDiscoveringId] = useState<string | null>(null);
  const [selectedCuratedModels, setSelectedCuratedModels] = useState<string[]>([]);

  const [formData, setFormData] = useState({
    name: '',
    provider_type: 'ollama',
    base_url: 'http://localhost:11434',
    default_model: '',
    api_key: '',
    context_window: '',
    utility_model: '',
    budget_type: 'none',
    budget_limit: '',
    budget_period: 'monthly',
  });

  useEffect(() => {
    fetchProviders();
    fetchQuotaStatus();
    fetchCatalog();
  }, [fetchProviders, fetchQuotaStatus, fetchCatalog]);

  useEffect(() => {
    for (const p of providers) {
      if (p.provider_type === 'ollama') {
        fetchLoadedLocalModels(p.id);
      }
    }
  }, [providers, fetchLoadedLocalModels]);

  const presets = catalog.length > 0 ? catalog : FALLBACK_PRESETS;
  const activePreset = useMemo(
    () => presets.find((p) => p.provider_type === formData.provider_type) || presets[0],
    [presets, formData.provider_type],
  );

  const allModelOptions = useMemo(
    () => getEnabledModelOptions(),
    [providers, quotaStatuses, getEnabledModelOptions],
  );

  const handleSelectPresetType = (type: string) => {
    const preset = presets.find((p) => p.provider_type === type);
    const firstModel = preset?.curated_models?.[0]?.id || '';
    setFormData((prev) => ({
      ...prev,
      provider_type: type,
      name: prev.name || (preset ? preset.label : ''),
      base_url: preset?.default_base_url || 'https://api.openai.com/v1',
      default_model: firstModel || prev.default_model,
    }));
    setSelectedCuratedModels(firstModel ? [firstModel] : []);
  };

  const toggleCuratedModel = (modelId: string) => {
    setSelectedCuratedModels((prev) => {
      const next = prev.includes(modelId)
        ? prev.filter((id) => id !== modelId)
        : [...prev, modelId];
      if (next.length > 0 && !next.includes(formData.default_model)) {
        setFormData((fd) => ({ ...fd, default_model: next[0] }));
      } else if (next.length === 1 && !formData.default_model) {
        setFormData((fd) => ({ ...fd, default_model: next[0] }));
      }
      return next;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedCtx = Number(formData.context_window);
    const parsedBudget = Number(formData.budget_limit);
    const primaryModel = formData.default_model.trim();
    const combinedIds = Array.from(
      new Set([primaryModel, ...selectedCuratedModels].filter(Boolean)),
    );
    const enabledModels: EnabledModelItem[] = combinedIds.map((id) => {
      const presetMatch = activePreset?.curated_models?.find((m) => m.id === id);
      return {
        id,
        label: presetMatch?.label || id,
        context_window:
          id === primaryModel && Number.isFinite(parsedCtx) && parsedCtx >= 2048
            ? parsedCtx
            : (presetMatch?.context_window ?? null),
      };
    });

    await addProvider({
      name: formData.name,
      provider_type: formData.provider_type,
      base_url: formData.base_url,
      default_model: primaryModel,
      api_key: formData.api_key || undefined,
      context_window: Number.isFinite(parsedCtx) && parsedCtx >= 2048 ? parsedCtx : null,
      utility_model: formData.utility_model.trim() || null,
      enabled_models: enabledModels.length > 0 ? enabledModels : undefined,
      budget_type: formData.budget_type,
      budget_limit:
        formData.budget_type !== 'none' && Number.isFinite(parsedBudget) && parsedBudget > 0
          ? parsedBudget
          : null,
      budget_period: formData.budget_period,
    });

    setIsFormOpen(false);
    setSelectedCuratedModels([]);
    setFormData({
      name: '',
      provider_type: 'ollama',
      base_url: 'http://localhost:11434',
      default_model: '',
      api_key: '',
      context_window: '',
      utility_model: '',
      budget_type: 'none',
      budget_limit: '',
      budget_period: 'monthly',
    });
  };

  const handleAddModelToProvider = async (
    providerId: string,
    currentModels: EnabledModelItem[],
    modelToAdd: string,
    label?: string,
    contextWindow?: number | null,
  ) => {
    const clean = modelToAdd.trim();
    if (!clean) return;
    if (currentModels.some((m) => m.id === clean)) return;
    const nextModels: EnabledModelItem[] = [
      ...currentModels,
      { id: clean, label: label || clean, context_window: contextWindow ?? null },
    ];
    await updateProvider(providerId, { enabled_models: nextModels });
    setNewModelInputs((prev) => ({ ...prev, [providerId]: '' }));
  };

  const handleRemoveModelFromProvider = async (
    providerId: string,
    defaultModel: string,
    currentModels: EnabledModelItem[],
    modelToRemove: string,
  ) => {
    const remaining = currentModels.filter((m) => m.id !== modelToRemove);
    if (remaining.length === 0) return;
    const nextDefault =
      defaultModel === modelToRemove ? remaining[0].id : defaultModel;
    await updateProvider(providerId, {
      enabled_models: remaining,
      default_model: nextDefault,
    });
  };

  const handleMoveFallbackItem = (index: number, delta: -1 | 1) => {
    const chain = [...(routingPrefs.fallback_chain || [])];
    const target = index + delta;
    if (target < 0 || target >= chain.length) return;
    const [item] = chain.splice(index, 1);
    chain.splice(target, 0, item);
    updateRoutingPrefs({ fallback_chain: chain });
  };

  const handleAddToFallbackChain = (value: string) => {
    if (!value) return;
    const [providerId, ...rest] = value.split('::');
    const model = rest.join('::');
    if (!providerId || !model) return;
    const current = routingPrefs.fallback_chain || [];
    if (current.some((c) => c.provider_id === providerId && c.model === model)) return;
    updateRoutingPrefs({
      fallback_chain: [...current, { provider_id: providerId, model }],
    });
  };

  const handleRemoveFromFallbackChain = (providerId: string, model: string) => {
    updateRoutingPrefs({
      fallback_chain: (routingPrefs.fallback_chain || []).filter(
        (c) => !(c.provider_id === providerId && c.model === model),
      ),
    });
  };

  const nowSec = Date.now() / 1000;

  return (
    <div className="max-w-4xl mx-auto p-6 bg-[var(--bg-surface)] text-[var(--text-primary)] rounded-lg shadow-sm border border-[var(--border-subtle)] space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h2 className="text-2xl font-semibold text-[var(--text-primary)]">AI Providers</h2>
          <p className="text-[var(--text-secondary)] text-sm mt-1">
            Connect local Ollama or cloud AI keys (OpenAI, Claude, Gemini, OpenRouter), manage multiple models per key, and configure usage limits &amp; automatic failover.
          </p>
        </div>
        <button
          type="button"
          data-testid="add-provider-btn"
          onClick={() => setIsFormOpen(!isFormOpen)}
          className="flex items-center gap-2 bg-[var(--accent-primary)] text-white px-4 py-2 rounded-md hover:opacity-90 transition cursor-pointer shrink-0"
        >
          <Plus size={18} /> Add Provider
        </button>
      </div>

      {error && (
        <div className="p-4 bg-[var(--status-error-bg)] text-[var(--status-error)] rounded-md flex items-center gap-2 border border-[var(--status-error-border)]">
          <AlertCircle size={20} /> {error}
        </div>
      )}

      {isFormOpen && (
        <form
          onSubmit={handleSubmit}
          data-testid="new-provider-form"
          className="p-6 bg-[var(--bg-canvas)] rounded-lg border border-[var(--border-subtle)] space-y-4"
        >
          <h3 className="text-lg font-medium text-[var(--text-primary)]">New AI Provider</h3>

          {/* Preset Selector Pills */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {presets.map((preset) => {
              const selected = formData.provider_type === preset.provider_type;
              return (
                <button
                  key={preset.provider_type}
                  type="button"
                  data-testid={`preset-${preset.provider_type}`}
                  onClick={() => handleSelectPresetType(preset.provider_type)}
                  className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-left text-xs transition cursor-pointer ${
                    selected
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-subtle)] text-[var(--accent-text)] font-semibold'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {preset.is_local ? (
                    <Cpu size={14} className="text-emerald-500 shrink-0" />
                  ) : (
                    <Cloud size={14} className="text-sky-500 shrink-0" />
                  )}
                  <span className="truncate">{preset.label}</span>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-[var(--text-secondary)] mb-1">
                Provider Name
              </label>
              <input
                required
                type="text"
                className="w-full p-2 border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] rounded-md"
                placeholder="e.g. Claude Personal or Local Ollama"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-[var(--text-secondary)] mb-1">
                Provider Type
              </label>
              <select
                className="w-full p-2 border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] rounded-md"
                value={formData.provider_type}
                onChange={(e) => handleSelectPresetType(e.target.value)}
              >
                {presets.map((p) => (
                  <option key={p.provider_type} value={p.provider_type}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-[var(--text-secondary)] mb-1">
                Base URL
              </label>
              <input
                type="text"
                className="w-full p-2 border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] rounded-md"
                value={formData.base_url}
                onChange={(e) => setFormData({ ...formData, base_url: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-[var(--text-secondary)] mb-1">
                Default Model
              </label>
              <input
                required
                type="text"
                className="w-full p-2 border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] rounded-md"
                placeholder="e.g. qwen3:8b, gpt-4.1, claude-sonnet-4-20250514"
                value={formData.default_model}
                onChange={(e) => setFormData({ ...formData, default_model: e.target.value })}
              />
            </div>

            {formData.provider_type !== 'ollama' && (
              <div className="sm:col-span-2">
                <label className="block text-sm font-medium text-[var(--text-secondary)] mb-1">
                  API Key (Encrypted at rest)
                </label>
                <input
                  type="password"
                  data-testid="new-provider-api-key"
                  className="w-full p-2 border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] rounded-md"
                  placeholder={
                    formData.provider_type === 'anthropic'
                      ? 'sk-ant-...'
                      : formData.provider_type === 'gemini'
                        ? 'AIza...'
                        : 'sk-...'
                  }
                  value={formData.api_key}
                  onChange={(e) => setFormData({ ...formData, api_key: e.target.value })}
                />
              </div>
            )}

            {activePreset?.curated_models && activePreset.curated_models.length > 0 && (
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  Quick-enable models under this key (you can add more later)
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {activePreset.curated_models.map((cm) => {
                    const checked =
                      selectedCuratedModels.includes(cm.id) ||
                      formData.default_model.trim() === cm.id;
                    return (
                      <button
                        key={cm.id}
                        type="button"
                        onClick={() => toggleCuratedModel(cm.id)}
                        className={`px-2.5 py-1 rounded-full text-xs border transition cursor-pointer ${
                          checked
                            ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)] border-[var(--accent-primary)]/40 font-medium'
                            : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {cm.label || cm.id}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div>
              <label className="block text-sm font-medium text-[var(--text-secondary)] mb-1">
                Context Window (tokens, optional)
              </label>
              <input
                type="number"
                min={2048}
                max={2000000}
                data-testid="new-provider-context-window"
                className="w-full p-2 border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] rounded-md"
                placeholder="Auto-detected (e.g. 12288, 200000, 1048576)"
                value={formData.context_window}
                onChange={(e) => setFormData({ ...formData, context_window: e.target.value })}
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-[var(--text-secondary)] mb-1">
                Utility Model (optional)
              </label>
              <input
                type="text"
                data-testid="new-provider-utility-model"
                className="w-full p-2 border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] rounded-md"
                placeholder="Defaults to active model"
                value={formData.utility_model}
                onChange={(e) => setFormData({ ...formData, utility_model: e.target.value })}
              />
              <p className="text-[11px] text-[var(--text-muted)] mt-1">
                Used for chat compaction &amp; file abstracts.
              </p>
            </div>

            {formData.provider_type !== 'ollama' && (
              <div className="sm:col-span-2 grid grid-cols-3 gap-3 p-3 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    Usage Cap Type
                  </label>
                  <select
                    className="w-full p-1.5 text-xs border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] rounded-md"
                    value={formData.budget_type}
                    onChange={(e) => setFormData({ ...formData, budget_type: e.target.value })}
                  >
                    <option value="none">No Cap (Rate Headers Only)</option>
                    <option value="usd">USD Budget ($)</option>
                    <option value="requests">Request Count</option>
                    <option value="tokens">Token Count</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    Cap Limit
                  </label>
                  <input
                    type="number"
                    step="any"
                    min={0}
                    disabled={formData.budget_type === 'none'}
                    placeholder={formData.budget_type === 'usd' ? 'e.g. 10.00' : 'e.g. 250'}
                    className="w-full p-1.5 text-xs border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] rounded-md disabled:opacity-40"
                    value={formData.budget_limit}
                    onChange={(e) => setFormData({ ...formData, budget_limit: e.target.value })}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                    Reset Period
                  </label>
                  <select
                    disabled={formData.budget_type === 'none'}
                    className="w-full p-1.5 text-xs border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] rounded-md disabled:opacity-40"
                    value={formData.budget_period}
                    onChange={(e) => setFormData({ ...formData, budget_period: e.target.value })}
                  >
                    <option value="daily">Daily (UTC)</option>
                    <option value="monthly">Monthly</option>
                    <option value="rolling_24h">Rolling 24h</option>
                  </select>
                </div>
              </div>
            )}
          </div>

          <div className="flex gap-2 justify-end">
            <button
              type="button"
              onClick={() => setIsFormOpen(false)}
              className="px-4 py-2 text-[var(--text-secondary)] hover:bg-[var(--accent-subtle)] rounded-md cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-4 py-2 bg-[var(--accent-primary)] text-white rounded-md hover:opacity-90 cursor-pointer"
            >
              Save Provider
            </button>
          </div>
        </form>
      )}

      {/* Provider Cards */}
      <div className="space-y-4">
        {loading && providers.length === 0 ? (
          <p className="text-[var(--text-muted)]">Loading providers...</p>
        ) : providers.length === 0 ? (
          <p className="text-[var(--text-muted)] text-center py-8">No AI providers configured.</p>
        ) : (
          providers.map((provider) => {
            const testResult = testResults[provider.id];
            const isTesting = testingProviderId === provider.id;
            const isLocal = provider.provider_type === 'ollama';
            const enabledModels: EnabledModelItem[] =
              provider.enabled_models && provider.enabled_models.length > 0
                ? provider.enabled_models
                : [
                    {
                      id: provider.default_model,
                      label: provider.default_model,
                      context_window: provider.context_window,
                    },
                  ];
            const discovered = discoveredModels[provider.id] || [];
            const loadedVram = loadedLocalModels[provider.id] || [];
            const hasLock = enabledModels.some((em) => {
              const st = quotaStatuses[quotaKey(provider.id, em.id)]?.status;
              return st === 'credits_exhausted' || st === 'cooldown';
            });

            return (
              <div
                key={provider.id}
                data-testid={`provider-card-${provider.id}`}
                className={`flex flex-col p-4 rounded-lg border ${
                  provider.is_active
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-subtle)]/40'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]'
                }`}
              >
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div className="flex items-center gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() => setActiveProvider(provider.id)}
                      className={`cursor-pointer shrink-0 ${
                        provider.is_active
                          ? 'text-[var(--accent-primary)]'
                          : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                      }`}
                      title={provider.is_active ? 'Default Provider' : 'Set as Default Provider'}
                    >
                      {provider.is_active ? <CheckCircle size={22} /> : <Circle size={22} />}
                    </button>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="font-semibold text-[var(--text-primary)]">{provider.name}</h4>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
                          {isLocal ? (
                            <Cpu size={10} className="text-emerald-500" />
                          ) : (
                            <Cloud size={10} className="text-sky-500" />
                          )}
                          <span>{provider.provider_type}</span>
                        </span>
                        {provider.is_utility && (
                          <span
                            data-testid={`provider-utility-badge-${provider.id}`}
                            className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-500 border border-emerald-500/30"
                          >
                            Utility Model
                          </span>
                        )}
                        {!isLocal && provider.has_api_key && (
                          <span
                            data-testid={`provider-key-hint-${provider.id}`}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-[var(--text-muted)]"
                          >
                            <KeyRound size={10} />
                            <span>{provider.api_key_hint || 'Key saved'}</span>
                          </span>
                        )}
                        {isLocal && loadedVram.length > 0 && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] bg-emerald-500/10 text-emerald-500 border border-emerald-500/30">
                            In VRAM: {loadedVram.map((m) => m.name).join(', ')}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[var(--text-secondary)] flex flex-wrap gap-3 mt-1">
                        <span>Default: {provider.default_model}</span>
                        {provider.context_window && (
                          <span>Context: {provider.context_window.toLocaleString()}t</span>
                        )}
                        {provider.utility_model && <span>Utility: {provider.utility_model}</span>}
                        {provider.budget_type && provider.budget_type !== 'none' && provider.budget_limit && (
                          <span className="text-[var(--accent-text)]">
                            Cap: {provider.budget_type === 'usd' ? `$${provider.budget_limit}` : provider.budget_limit}{' '}
                            ({provider.budget_period})
                          </span>
                        )}
                        {provider.base_url && (
                          <span className="text-[var(--text-muted)]">{provider.base_url}</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    {hasLock && (
                      <button
                        type="button"
                        data-testid={`clear-lock-${provider.id}`}
                        onClick={() => resetProviderQuotaLock(provider.id)}
                        className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-amber-500/40 bg-amber-500/10 text-amber-500 hover:opacity-90 cursor-pointer"
                        title="Clear cooldown or credits-exhausted lock"
                      >
                        <Unlock size={13} />
                        <span>Clear Lock</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setUtilityProvider(provider.id)}
                      data-testid={`toggle-utility-${provider.id}`}
                      className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition cursor-pointer ${
                        provider.is_utility
                          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-500'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                      title="Route chat compaction & Tier 0 abstracts through this provider"
                    >
                      <Cpu size={14} />
                      <span>{provider.is_utility ? 'Utility Active' : 'Set as Utility'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (editingId === provider.id) {
                          setEditingId(null);
                        } else {
                          setEditingId(provider.id);
                          setEditCtxWindow(
                            provider.context_window ? String(provider.context_window) : '',
                          );
                          setEditUtilityModel(provider.utility_model || '');
                          setEditApiKey('');
                          setEditBudgetType(provider.budget_type || 'none');
                          setEditBudgetLimit(
                            provider.budget_limit ? String(provider.budget_limit) : '',
                          );
                          setEditBudgetPeriod(provider.budget_period || 'monthly');
                        }
                      }}
                      data-testid={`configure-provider-${provider.id}`}
                      className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
                      title="Configure Context Window, Utility Model, API Key & Limits"
                    >
                      Configure
                    </button>
                    <button
                      type="button"
                      disabled={isTesting}
                      onClick={() => testProvider(provider.id)}
                      data-testid={`test-provider-${provider.id}`}
                      className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:border-[var(--accent-primary)] disabled:opacity-50 transition cursor-pointer"
                      title="Test provider connection and model availability"
                    >
                      <Activity size={14} />
                      <span>{isTesting ? 'Testing...' : 'Test Connection'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteProvider(provider.id)}
                      className="text-[var(--text-muted)] hover:text-[var(--status-error)] transition p-2 cursor-pointer"
                      title="Delete Provider"
                    >
                      <Trash2 size={18} />
                    </button>
                  </div>
                </div>

                {/* Enabled Models & Live Antigravity-Style Usage Bars */}
                <div className="mt-3 pt-3 border-t border-[var(--border-subtle)]/70 space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      Enabled Models ({enabledModels.length})
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        data-testid={`fetch-models-${provider.id}`}
                        disabled={discoveringId === provider.id}
                        onClick={async () => {
                          setDiscoveringId(provider.id);
                          await discoverProviderModels(provider.id);
                          setDiscoveringId(null);
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        <RefreshCw
                          size={11}
                          className={discoveringId === provider.id ? 'animate-spin' : ''}
                        />
                        <span>Fetch Models</span>
                      </button>
                      <input
                        type="text"
                        placeholder="Add model ID..."
                        data-testid={`add-model-input-${provider.id}`}
                        value={newModelInputs[provider.id] || ''}
                        onChange={(e) =>
                          setNewModelInputs((prev) => ({
                            ...prev,
                            [provider.id]: e.target.value,
                          }))
                        }
                        className="px-2 py-1 text-[11px] rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] w-40"
                      />
                      <button
                        type="button"
                        data-testid={`add-model-btn-${provider.id}`}
                        onClick={() =>
                          handleAddModelToProvider(
                            provider.id,
                            enabledModels,
                            newModelInputs[provider.id] || '',
                          )
                        }
                        className="px-2 py-1 text-[11px] font-medium rounded bg-[var(--accent-primary)] text-white hover:opacity-90 cursor-pointer"
                      >
                        Add
                      </button>
                    </div>
                  </div>

                  {discovered.length > 0 && (
                    <div className="flex items-center gap-1.5 flex-wrap p-2 rounded bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
                      <span className="text-[10px] text-[var(--text-muted)] mr-1">
                        Available:
                      </span>
                      {discovered.slice(0, 14).map((dm) => {
                        const already = enabledModels.some((em) => em.id === dm.id);
                        return (
                          <button
                            key={dm.id}
                            type="button"
                            disabled={already}
                            onClick={() =>
                              handleAddModelToProvider(
                                provider.id,
                                enabledModels,
                                dm.id,
                                dm.label || dm.id,
                                dm.context_window,
                              )
                            }
                            className={`px-2 py-0.5 rounded-full text-[10px] border transition ${
                              already
                                ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)] border-[var(--accent-primary)]/30 opacity-70'
                                : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:border-[var(--accent-primary)] cursor-pointer'
                            }`}
                          >
                            {already ? '✓ ' : '+ '}
                            {dm.id}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {enabledModels.map((em) => {
                      const q = quotaStatuses[quotaKey(provider.id, em.id)];
                      const pct = q?.remaining_percent ?? (isLocal ? 100 : null);
                      const status = q?.status ?? 'available';
                      const resetCountdown =
                        q?.reset_at && q.reset_at > nowSec
                          ? formatResetCountdown(q.reset_at, nowSec)
                          : '';
                      const isDef = em.id === provider.default_model;

                      return (
                        <div
                          key={em.id}
                          data-testid={`provider-model-row-${provider.id}-${em.id}`}
                          className="p-2.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex flex-col gap-1.5 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="font-medium text-[var(--text-primary)] truncate">
                                {em.label || em.id}
                              </span>
                              {isDef && (
                                <span className="px-1.5 py-0.2 rounded text-[9px] font-semibold bg-[var(--accent-subtle)] text-[var(--accent-text)]">
                                  Default
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {!isDef && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateProvider(provider.id, { default_model: em.id })
                                  }
                                  className="text-[10px] text-[var(--text-secondary)] hover:text-[var(--accent-primary)] cursor-pointer"
                                >
                                  Make Default
                                </button>
                              )}
                              {enabledModels.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleRemoveModelFromProvider(
                                      provider.id,
                                      provider.default_model,
                                      enabledModels,
                                      em.id,
                                    )
                                  }
                                  className="text-[10px] text-[var(--text-muted)] hover:text-[var(--status-error)] cursor-pointer"
                                  title="Remove model"
                                >
                                  ×
                                </button>
                              )}
                            </div>
                          </div>

                          {!isLocal && pct !== null && (
                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-[10px]">
                                <span className="text-[var(--text-secondary)]">
                                  {status === 'credits_exhausted'
                                    ? 'Credits exhausted'
                                    : status === 'cooldown' || status === 'budget_reached'
                                      ? `Limit reached${resetCountdown ? ` · resets in ${resetCountdown}` : ''}`
                                      : `${Math.round(pct)}% remaining${resetCountdown ? ` · resets in ${resetCountdown}` : ''}`}
                                </span>
                                <span className="font-mono text-[var(--text-muted)]">
                                  {Math.round(pct)}%
                                </span>
                              </div>
                              <div className="w-full h-1.5 rounded-full bg-[var(--bg-surface)] overflow-hidden">
                                <div
                                  className={`h-full rounded-full ${
                                    status === 'cooldown' ||
                                    status === 'budget_reached' ||
                                    status === 'credits_exhausted'
                                      ? 'bg-red-500'
                                      : pct <= 20
                                        ? 'bg-amber-500'
                                        : 'bg-emerald-500'
                                  }`}
                                  style={{ width: `${Math.max(0, Math.min(100, pct))}%` }}
                                />
                              </div>
                            </div>
                          )}

                          <div className="flex items-center justify-between text-[10px] text-[var(--text-muted)]">
                            <span>
                              Today: {q?.usage_today?.requests ?? 0} req ·{' '}
                              {(
                                (q?.usage_today?.prompt_tokens ?? 0) +
                                (q?.usage_today?.completion_tokens ?? 0)
                              ).toLocaleString()}{' '}
                              tok
                            </span>
                            <span>
                              {isLocal
                                ? 'Local ∞'
                                : `$${(q?.usage_today?.cost_usd ?? 0).toFixed(4)}`}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {editingId === provider.id && (
                  <div className="mt-3 p-3 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] grid grid-cols-1 sm:grid-cols-3 gap-3 items-end text-xs">
                    <div>
                      <label className="block font-medium text-[var(--text-secondary)] mb-1">
                        Context Window (tokens)
                      </label>
                      <input
                        type="number"
                        min={2048}
                        max={2000000}
                        data-testid={`edit-context-window-${provider.id}`}
                        placeholder="Auto (12288+)"
                        value={editCtxWindow}
                        onChange={(e) => setEditCtxWindow(e.target.value)}
                        className="w-full p-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-[var(--text-secondary)] mb-1">
                        Utility Model Override
                      </label>
                      <input
                        type="text"
                        data-testid={`edit-utility-model-${provider.id}`}
                        placeholder={provider.default_model}
                        value={editUtilityModel}
                        onChange={(e) => setEditUtilityModel(e.target.value)}
                        className="w-full p-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                      />
                    </div>
                    {!isLocal && (
                      <div>
                        <label className="block font-medium text-[var(--text-secondary)] mb-1">
                          Replace API Key (optional)
                        </label>
                        <input
                          type="password"
                          placeholder={provider.api_key_hint || 'Leave blank to keep saved key'}
                          value={editApiKey}
                          onChange={(e) => setEditApiKey(e.target.value)}
                          className="w-full p-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                        />
                      </div>
                    )}
                    {!isLocal && (
                      <>
                        <div>
                          <label className="block font-medium text-[var(--text-secondary)] mb-1">
                            Usage Cap Type
                          </label>
                          <select
                            value={editBudgetType}
                            onChange={(e) => setEditBudgetType(e.target.value)}
                            className="w-full p-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                          >
                            <option value="none">No Cap</option>
                            <option value="usd">USD ($)</option>
                            <option value="requests">Requests</option>
                            <option value="tokens">Tokens</option>
                          </select>
                        </div>
                        <div>
                          <label className="block font-medium text-[var(--text-secondary)] mb-1">
                            Cap Limit
                          </label>
                          <input
                            type="number"
                            step="any"
                            min={0}
                            disabled={editBudgetType === 'none'}
                            value={editBudgetLimit}
                            onChange={(e) => setEditBudgetLimit(e.target.value)}
                            className="w-full p-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] disabled:opacity-40"
                          />
                        </div>
                        <div>
                          <label className="block font-medium text-[var(--text-secondary)] mb-1">
                            Reset Period
                          </label>
                          <select
                            disabled={editBudgetType === 'none'}
                            value={editBudgetPeriod}
                            onChange={(e) => setEditBudgetPeriod(e.target.value)}
                            className="w-full p-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] disabled:opacity-40"
                          >
                            <option value="daily">Daily</option>
                            <option value="monthly">Monthly</option>
                            <option value="rolling_24h">Rolling 24h</option>
                          </select>
                        </div>
                      </>
                    )}
                    <div className="flex gap-2 justify-end sm:col-span-3">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="px-3 py-1.5 rounded text-[var(--text-secondary)] hover:bg-[var(--accent-subtle)] cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        data-testid={`save-provider-config-${provider.id}`}
                        onClick={async () => {
                          const parsed = Number(editCtxWindow);
                          const parsedBudget = Number(editBudgetLimit);
                          await updateProvider(provider.id, {
                            context_window:
                              Number.isFinite(parsed) && parsed >= 2048 ? parsed : null,
                            utility_model: editUtilityModel.trim() || null,
                            ...(editApiKey.trim() ? { api_key: editApiKey.trim() } : {}),
                            budget_type: editBudgetType,
                            budget_limit:
                              editBudgetType !== 'none' &&
                              Number.isFinite(parsedBudget) &&
                              parsedBudget > 0
                                ? parsedBudget
                                : null,
                            budget_period: editBudgetPeriod,
                          });
                          setEditingId(null);
                        }}
                        className="px-3 py-1.5 rounded bg-[var(--accent-primary)] text-white font-medium hover:opacity-90 cursor-pointer"
                      >
                        Save
                      </button>
                    </div>
                  </div>
                )}

                {testResult && (
                  <div
                    data-testid={`provider-test-status-${provider.id}`}
                    className={`mt-3 px-3 py-2 rounded-md text-xs flex items-center gap-2 border ${
                      testResult.status === 'ok'
                        ? 'bg-[var(--status-success-bg)] border-[var(--status-success-border)] text-[var(--status-success)]'
                        : 'bg-[var(--status-error-bg)] border-[var(--status-error-border)] text-[var(--status-error)]'
                    }`}
                  >
                    {testResult.status === 'ok' ? (
                      <CheckCircle size={14} className="shrink-0" />
                    ) : (
                      <AlertCircle size={14} className="shrink-0" />
                    )}
                    <span>{testResult.message}</span>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Routing & Failover Chain Settings */}
      {allModelOptions.length > 0 && (
        <div
          data-testid="routing-preferences-section"
          className="p-5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] space-y-4"
        >
          <div className="flex items-center gap-2">
            <ShieldAlert size={16} className="text-[var(--accent-primary)]" />
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Surface Defaults &amp; Automatic Failover
              </h3>
              <p className="text-xs text-[var(--text-secondary)]">
                Run different models concurrently in AI Chat vs. Interaction Bar, and configure automatic switching when a model hits its limit.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <label className="block font-medium text-[var(--text-secondary)] mb-1">
                Default Interaction Bar &amp; Editor Model
              </label>
              <select
                data-testid="default-bar-model-select"
                value={
                  routingPrefs.interaction_bar_model
                    ? `${routingPrefs.interaction_bar_model.provider_id}::${routingPrefs.interaction_bar_model.model}`
                    : ''
                }
                onChange={(e) => {
                  const val = e.target.value;
                  if (!val) {
                    updateRoutingPrefs({ interaction_bar_model: null });
                    return;
                  }
                  const [pid, ...rest] = val.split('::');
                  updateRoutingPrefs({
                    interaction_bar_model: { provider_id: pid, model: rest.join('::') },
                  });
                }}
                className="w-full p-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
              >
                <option value="">Follow Active Default</option>
                {allModelOptions.map((o) => (
                  <option key={o.key} value={o.key}>
                    {o.provider.name} — {o.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-medium text-[var(--text-secondary)] mb-1">
                Default AI Chat Model
              </label>
              <select
                data-testid="default-chat-model-select"
                value={
                  routingPrefs.chat_model
                    ? `${routingPrefs.chat_model.provider_id}::${routingPrefs.chat_model.model}`
                    : ''
                }
                onChange={(e) => {
                  const val = e.target.value;
                  if (!val) {
                    updateRoutingPrefs({ chat_model: null });
                    return;
                  }
                  const [pid, ...rest] = val.split('::');
                  updateRoutingPrefs({
                    chat_model: { provider_id: pid, model: rest.join('::') },
                  });
                }}
                className="w-full p-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
              >
                <option value="">Follow Active Default</option>
                {allModelOptions.map((o) => (
                  <option key={o.key} value={o.key}>
                    {o.provider.name} — {o.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-medium text-[var(--text-secondary)] mb-1">
                When Limit Reached
              </label>
              <select
                data-testid="fallback-mode-select"
                value={routingPrefs.fallback_mode}
                onChange={(e) =>
                  updateRoutingPrefs({
                    fallback_mode: e.target.value as 'auto' | 'cheaper_or_local' | 'ask',
                  })
                }
                className="w-full p-2 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
              >
                <option value="auto">Auto-switch to next available (Recommended)</option>
                <option value="cheaper_or_local">Auto-switch to cheaper or local only</option>
                <option value="ask">Pause &amp; show limit error</option>
              </select>
            </div>
          </div>

          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="font-medium text-[var(--text-secondary)]">
                Fallback Priority Order (when primary hits rate/budget limit)
              </span>
              <select
                value=""
                onChange={(e) => handleAddToFallbackChain(e.target.value)}
                className="p-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
              >
                <option value="">+ Add model to fallback chain...</option>
                {allModelOptions.map((o) => (
                  <option key={o.key} value={o.key}>
                    {o.provider.name} — {o.label}
                  </option>
                ))}
              </select>
            </div>

            {(routingPrefs.fallback_chain || []).length === 0 ? (
              <p className="text-[11px] text-[var(--text-muted)]">
                No custom order set — automatically falls back across remaining enabled models (local models preferred as safety net).
              </p>
            ) : (
              <div className="space-y-1.5">
                {routingPrefs.fallback_chain.map((ref, idx) => {
                  const prov = providers.find((p) => p.id === ref.provider_id);
                  return (
                    <div
                      key={`${ref.provider_id}::${ref.model}`}
                      className="flex items-center justify-between px-3 py-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                    >
                      <span>
                        <span className="font-mono text-[var(--text-muted)] mr-2">#{idx + 1}</span>
                        <span className="font-medium">{prov?.name || ref.provider_id}</span> —{' '}
                        {ref.model}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleMoveFallbackItem(idx, -1)}
                          className="p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-30 cursor-pointer"
                          title="Move up"
                        >
                          <ArrowUp size={12} />
                        </button>
                        <button
                          type="button"
                          disabled={idx === routingPrefs.fallback_chain.length - 1}
                          onClick={() => handleMoveFallbackItem(idx, 1)}
                          className="p-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-30 cursor-pointer"
                          title="Move down"
                        >
                          <ArrowDown size={12} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveFromFallbackChain(ref.provider_id, ref.model)}
                          className="px-1.5 text-[var(--text-muted)] hover:text-[var(--status-error)] cursor-pointer"
                          title="Remove from chain"
                        >
                          ×
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
