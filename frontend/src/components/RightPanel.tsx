import { useContextStore } from '../store/useContextStore';
import { Paperclip, X, FileText, AlertCircle, Upload, CheckSquare, Square } from 'lucide-react';

export const RightPanel = () => {
    const { externalFiles, loading, error, importFiles, removeFile, toggleAttachment, clearError } = useContextStore();

    return (
        <div className="w-72 bg-gray-50 border-l border-gray-200 h-full flex flex-col">
            <div className="p-4 border-b border-gray-200 flex justify-between items-center bg-white">
                <h2 className="font-semibold text-gray-700 flex items-center gap-2">
                    <Paperclip size={18} /> AI Context
                </h2>
                <button 
                    onClick={importFiles} 
                    disabled={loading}
                    className="text-gray-500 hover:text-blue-600 transition"
                    title="Import external .md / .txt"
                >
                    <Upload size={18} />
                </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3">
                <p className="text-xs text-gray-500 mb-2 leading-relaxed">
                    Import external files (.txt, .md) to use as context for AI requests. These files remain locally in your browser session.
                </p>

                {error && (
                    <div className="p-3 bg-red-50 border border-red-200 rounded text-red-700 text-sm flex items-start gap-2">
                        <AlertCircle size={16} className="mt-0.5 shrink-0" />
                        <div className="flex-1">
                            <p>{error}</p>
                        </div>
                        <button onClick={clearError} className="shrink-0 opacity-70 hover:opacity-100">
                            <X size={14} />
                        </button>
                    </div>
                )}

                {externalFiles.length === 0 ? (
                    <div className="text-center py-8">
                        <p className="text-sm text-gray-400 italic">No external files imported.</p>
                    </div>
                ) : (
                    externalFiles.map(file => (
                        <div 
                            key={file.id} 
                            className={`p-3 rounded-lg border ${file.isAttached ? 'border-blue-300 bg-blue-50' : 'border-gray-200 bg-white'} transition-colors`}
                        >
                            <div className="flex items-start justify-between mb-2">
                                <div className="flex items-center gap-2 overflow-hidden pr-2">
                                    <FileText size={16} className={file.isAttached ? "text-blue-500" : "text-gray-400"} />
                                    <span className="text-sm font-medium text-gray-700 truncate" title={file.name}>
                                        {file.name}
                                    </span>
                                </div>
                                <button 
                                    onClick={() => removeFile(file.id)}
                                    className="text-gray-400 hover:text-red-500 transition shrink-0"
                                    title="Remove from session"
                                >
                                    <X size={16} />
                                </button>
                            </div>
                            
                            <div className="flex items-center justify-between mt-2 pt-2 border-t border-gray-100/50">
                                <span className="text-xs text-gray-500">
                                    {(file.content.length / 1024).toFixed(1)} KB
                                </span>
                                <button 
                                    onClick={() => toggleAttachment(file.id)}
                                    className={`flex items-center gap-1 text-xs font-medium px-2 py-1 rounded ${
                                        file.isAttached ? 'bg-blue-600 text-white hover:bg-blue-700' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                                    } transition`}
                                >
                                    {file.isAttached ? (
                                        <><CheckSquare size={14} /> Attached</>
                                    ) : (
                                        <><Square size={14} /> Attach</>
                                    )}
                                </button>
                            </div>
                        </div>
                    ))
                )}
            </div>
        </div>
    );
};
