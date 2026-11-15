import { useEffect, useState } from 'react';
import { useProviderStore } from '../store/useProviderStore';
import { Trash2, CheckCircle, Circle, Plus, AlertCircle, Activity } from 'lucide-react';

export const ProviderSettings: React.FC = () => {
    const {
        providers,
        loading,
        error,
        testingProviderId,
        testResults,
        fetchProviders,
        addProvider,
        setActiveProvider,
        deleteProvider,
        testProvider,
    } = useProviderStore();
    const [isFormOpen, setIsFormOpen] = useState(false);
    const [formData, setFormData] = useState({
        name: '',
        provider_type: 'ollama',
        base_url: 'http://localhost:11434',
        default_model: '',
        api_key: ''
    });

    useEffect(() => {
        fetchProviders();
    }, [fetchProviders]);

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        await addProvider(formData);
        setIsFormOpen(false);
        setFormData({ name: '', provider_type: 'ollama', base_url: 'http://localhost:11434', default_model: '', api_key: '' });
    };

    return (
        <div className="max-w-4xl mx-auto p-6 bg-[var(--bg-surface)] text-[var(--text-primary)] rounded-lg shadow-sm border border-[var(--border-subtle)]">
            <div className="flex justify-between items-center mb-6">
                <div>
                    <h2 className="text-2xl font-semibold text-[var(--text-primary)]">AI Providers</h2>
                    <p className="text-[var(--text-secondary)] text-sm mt-1">Configure local or cloud AI models.</p>
                </div>
                <button 
                    onClick={() => setIsFormOpen(!isFormOpen)}
                    className="flex items-center gap-2 bg-[var(--accent-primary)] text-white px-4 py-2 rounded-md hover:opacity-90 transition cursor-pointer"
                >
                    <Plus size={18} /> Add Provider
                </button>
            </div>

            {error && (
                <div className="mb-4 p-4 bg-red-50 text-red-700 rounded-md flex items-center gap-2 border border-red-200">
                    <AlertCircle size={20} /> {error}
                </div>
            )}

            {isFormOpen && (
                <form onSubmit={handleSubmit} className="mb-8 p-6 bg-[var(--bg-canvas)] rounded-lg border border-[var(--border-subtle)]">
                    <h3 className="text-lg font-medium mb-4 text-[var(--text-primary)]">New AI Provider</h3>
                    <div className="grid grid-cols-2 gap-4">
                        <div>
                            <label className="block text-sm font-medium text-[var(--text-secondary)] mb-1">Provider Name</label>
                            <input 
                                required
                                type="text"
                                className="w-full p-2 border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] rounded-md"
                                placeholder="e.g. Local Ollama"
                                value={formData.name}
                                onChange={e => setFormData({...formData, name: e.target.value})}
                            />
                        </div>
                        <div>
                            <label className="block text-sm font-medium text-[var(--text-secondary)] mb-1">Provider Type</label>
                            <select 
                                className="w-full p-2 border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] rounded-md"
                                value={formData.provider_type}
                                onChange={e => {
                                    const type = e.target.value;
                                    setFormData({
                                        ...formData, 
                                        provider_type: type,
                                        base_url: type === 'ollama' ? 'http://localhost:11434' : 'https://api.openai.com/v1'
                                    });
                                }}
                            >
                                <option value="ollama">Ollama (Local)</option>
                                <option value="openai_compatible">OpenAI Compatible (Cloud/vLLM)</option>
                            </select>
                        </div>
                        <div>
                            <label className="block text-sm font-medium text-[var(--text-secondary)] mb-1">Base URL</label>
                            <input 
                                type="text"
                                className="w-full p-2 border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] rounded-md"
                                value={formData.base_url}
                                onChange={e => setFormData({...formData, base_url: e.target.value})}
                            />
                        </div>
                        <div>
                            <label className="block text-sm font-medium text-[var(--text-secondary)] mb-1">Default Model</label>
                            <input 
                                required
                                type="text"
                                className="w-full p-2 border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] rounded-md"
                                placeholder="e.g. qwen3:8b or gpt-4o"
                                value={formData.default_model}
                                onChange={e => setFormData({...formData, default_model: e.target.value})}
                            />
                        </div>
                        {formData.provider_type === 'openai_compatible' && (
                            <div className="col-span-2">
                                <label className="block text-sm font-medium text-[var(--text-secondary)] mb-1">API Key</label>
                                <input 
                                    type="password"
                                    className="w-full p-2 border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] rounded-md"
                                    placeholder="sk-..."
                                    value={formData.api_key}
                                    onChange={e => setFormData({...formData, api_key: e.target.value})}
                                />
                            </div>
                        )}
                    </div>
                    <div className="mt-4 flex gap-2 justify-end">
                        <button type="button" onClick={() => setIsFormOpen(false)} className="px-4 py-2 text-[var(--text-secondary)] hover:bg-[var(--accent-subtle)] rounded-md cursor-pointer">Cancel</button>
                        <button type="submit" disabled={loading} className="px-4 py-2 bg-[var(--accent-primary)] text-white rounded-md hover:opacity-90 cursor-pointer">Save Provider</button>
                    </div>
                </form>
            )}

            <div className="space-y-3">
                {loading && providers.length === 0 ? (
                    <p className="text-[var(--text-muted)]">Loading providers...</p>
                ) : providers.length === 0 ? (
                    <p className="text-[var(--text-muted)] text-center py-8">No AI providers configured.</p>
                ) : (
                    providers.map(provider => {
                        const testResult = testResults[provider.id];
                        const isTesting = testingProviderId === provider.id;
                        return (
                            <div
                                key={provider.id}
                                className={`flex flex-col p-4 rounded-lg border ${
                                    provider.is_active
                                        ? 'border-[var(--accent-primary)] bg-[var(--accent-subtle)]'
                                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]'
                                }`}
                            >
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-4">
                                        <button 
                                            onClick={() => setActiveProvider(provider.id)}
                                            className={`cursor-pointer ${provider.is_active ? 'text-[var(--accent-primary)]' : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'}`}
                                            title={provider.is_active ? "Active Provider" : "Set as Active"}
                                        >
                                            {provider.is_active ? <CheckCircle size={24} /> : <Circle size={24} />}
                                        </button>
                                        <div>
                                            <h4 className="font-medium text-[var(--text-primary)]">{provider.name}</h4>
                                            <div className="text-sm text-[var(--text-secondary)] flex flex-wrap gap-3 mt-1">
                                                <span className="bg-[var(--bg-canvas)] border border-[var(--border-subtle)] px-2 py-0.5 rounded text-xs">{provider.provider_type}</span>
                                                <span>Model: {provider.default_model}</span>
                                                {provider.base_url && (
                                                    <span className="text-xs text-[var(--text-muted)]">{provider.base_url}</span>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-2">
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
                                            onClick={() => deleteProvider(provider.id)}
                                            className="text-[var(--text-muted)] hover:text-[var(--status-error)] transition p-2 cursor-pointer"
                                            title="Delete Provider"
                                        >
                                            <Trash2 size={18} />
                                        </button>
                                    </div>
                                </div>
                                {testResult && (
                                    <div
                                        data-testid={`provider-test-status-${provider.id}`}
                                        className={`mt-3 px-3 py-2 rounded-md text-xs flex items-center gap-2 border ${
                                            testResult.status === 'ok'
                                                ? 'bg-emerald-500/10 border-emerald-500/30 text-[var(--status-success)]'
                                                : 'bg-red-500/10 border-red-500/30 text-[var(--status-error)]'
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
        </div>
    );
};
