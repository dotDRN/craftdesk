import React, { useEffect, useState } from 'react';
import { X, Copy, Check, FileText } from 'lucide-react';
import { useContextStore } from '../../stores/useContextStore';

export interface ContextPreviewDialogProps {
  isOpen: boolean;
  onClose: () => void;
}

export const ContextPreviewDialog: React.FC<ContextPreviewDialogProps> = ({
  isOpen,
  onClose,
}) => {
  const { attachedFiles, getCompiledContext, getTotalTokens } = useContextStore();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const compiledContext = getCompiledContext();
  const totalTokens = getTotalTokens();

  const handleCopy = async () => {
    if (!compiledContext) return;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(compiledContext);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }
    } catch (err) {
      console.error('Failed to copy compiled context', err);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="context-preview-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs animate-in fade-in duration-150"
    >
      <div className="bg-white rounded-xl shadow-2xl border border-gray-200 w-full max-w-2xl flex flex-col max-h-[85vh] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-gray-200 bg-gray-50">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 bg-purple-100 text-purple-700 rounded-md">
              <FileText className="w-4 h-4" />
            </div>
            <div>
              <h3 id="context-preview-title" className="text-sm font-semibold text-gray-800">
                Inspect AI Context Manifest
              </h3>
              <p className="text-2xs text-gray-400">
                {attachedFiles.length} {attachedFiles.length === 1 ? 'file' : 'files'} included • ~{totalTokens.toLocaleString()} tokens total
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 p-1.5 rounded-md hover:bg-gray-200/60 transition-colors cursor-pointer"
            title="Close (Escape)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <div className="text-xs text-gray-600">
            Below is the exact text compiled from your pinned workspace notes, formatted and injected into the AI prompt template under the <code className="bg-gray-100 px-1 py-0.5 rounded text-purple-700 font-mono text-2xs">{`{{context}}`}</code> variable.
          </div>

          {compiledContext ? (
            <pre
              data-testid="compiled-context-preview"
              className="p-4 bg-gray-900 text-gray-100 rounded-lg font-mono text-xs leading-relaxed overflow-x-auto whitespace-pre-wrap select-text max-h-[50vh] border border-gray-800"
            >
              {compiledContext}
            </pre>
          ) : (
            <div className="text-center py-12 text-gray-400 text-xs italic bg-gray-50 rounded-lg border border-dashed border-gray-200">
              No files are currently pinned to the AI context manifest.
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-5 py-3 border-t border-gray-200 bg-gray-50">
          <span className="text-2xs text-gray-400">
            Char count: {compiledContext.length.toLocaleString()}
          </span>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!compiledContext}
              onClick={handleCopy}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-gray-700 bg-white border border-gray-300 hover:bg-gray-100 active:bg-gray-200 disabled:opacity-40 disabled:cursor-not-allowed rounded-md transition-colors cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-green-600" />
                  <span className="text-green-700 font-medium">Copied!</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-gray-500" />
                  <span>Copy Text</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 text-xs font-semibold text-white bg-purple-600 hover:bg-purple-700 rounded-md transition-colors cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
