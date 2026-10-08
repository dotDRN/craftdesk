import { useEffect, useState } from 'react';
import { useProviderStore } from '../store/useProviderStore';
import { Trash2, CheckCircle, Circle, Plus, AlertCircle } from 'lucide-react';

export const ProviderSettings: React.FC = () => {
    const { providers, loading, error, fetchProviders, addProvider, setActiveProvider, deleteProvider } = useProviderStore();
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
        <div className="max-w-4xl mx-auto p-6 bg-white rounded-lg shadow-sm border border-gray-100">
            <div className="flex justify-between items-center mb-6">
                <div>
                    <h2 className="text-2xl font-semibold text-gray-800">AI Providers</h2>
                    <p className="text-gray-500 text-sm mt-1">Configure local or cloud AI models.</p>
                </div>
                <button 
                    onClick={() => setIsFormOpen(!isFormOpen)}
                    className="flex items-center gap-2 bg-blue-600 text-white px-4 py-2 rounded-md hover:bg-blue-700 transition"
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
                <form onSubmit={handleSubmit} className="mb-8 p-6 bg-gray-50 rounded-lg border border-gray-200">
                    <h3 className="text-lg font-medium mb-4">New AI Provider</h3>
                    <div className="grid grid-cols-2 gap-4">
                        <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1">Provider Name</label>
                            <input 
                                required
                                type="text"
                                className="w-full p-2 border rounded-md"
                                placeholder="e.g. Local Ollama"
                                value={formData.name}
                                onChange={e => setFormData({...formData, name: e.target.value})}
                            />
                        </div>
                        <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1">Provider Type</label>
                            <select 
                                className="w-full p-2 border rounded-md"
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
                            <label className="block text-sm font-medium text-gray-700 mb-1">Base URL</label>
                            <input 
                                type="text"
                                className="w-full p-2 border rounded-md"
                                value={formData.base_url}
                                onChange={e => setFormData({...formData, base_url: e.target.value})}
                            />
                        </div>
                        <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1">Default Model</label>
                            <input 
                                required
                                type="text"
                                className="w-full p-2 border rounded-md"
                                placeholder="e.g. qwen2.5:1.5b or gpt-4o"
                                value={formData.default_model}
                                onChange={e => setFormData({...formData, default_model: e.target.value})}
                            />
                        </div>
                        {formData.provider_type === 'openai_compatible' && (
                            <div className="col-span-2">
                                <label className="block text-sm font-medium text-gray-700 mb-1">API Key</label>
                                <input 
                                    type="password"
                                    className="w-full p-2 border rounded-md"
                                    placeholder="sk-..."
                                    value={formData.api_key}
                                    onChange={e => setFormData({...formData, api_key: e.target.value})}
                                />
                            </div>
                        )}
                    </div>
                    <div className="mt-4 flex gap-2 justify-end">
                        <button type="button" onClick={() => setIsFormOpen(false)} className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-md">Cancel</button>
                        <button type="submit" disabled={loading} className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700">Save Provider</button>
                    </div>
                </form>
            )}

            <div className="space-y-3">
                {loading && providers.length === 0 ? (
                    <p className="text-gray-500">Loading providers...</p>
                ) : providers.length === 0 ? (
                    <p className="text-gray-500 text-center py-8">No AI providers configured.</p>
                ) : (
                    providers.map(provider => (
                        <div key={provider.id} className={`flex items-center justify-between p-4 rounded-lg border ${provider.is_active ? 'border-blue-300 bg-blue-50' : 'border-gray-200 bg-white'}`}>
                            <div className="flex items-center gap-4">
                                <button 
                                    onClick={() => setActiveProvider(provider.id)}
                                    className={`${provider.is_active ? 'text-blue-600' : 'text-gray-300 hover:text-gray-400'}`}
                                    title={provider.is_active ? "Active Provider" : "Set as Active"}
                                >
                                    {provider.is_active ? <CheckCircle size={24} /> : <Circle size={24} />}
                                </button>
                                <div>
                                    <h4 className="font-medium text-gray-900">{provider.name}</h4>
                                    <div className="text-sm text-gray-500 flex gap-3 mt-1">
                                        <span className="bg-gray-100 px-2 py-0.5 rounded text-xs">{provider.provider_type}</span>
                                        <span>Model: {provider.default_model}</span>
                                    </div>
                                </div>
                            </div>
                            <button 
                                onClick={() => deleteProvider(provider.id)}
                                className="text-gray-400 hover:text-red-500 transition p-2"
                                title="Delete Provider"
                            >
                                <Trash2 size={18} />
                            </button>
                        </div>
                    ))
                )}
            </div>
        </div>
    );
};
