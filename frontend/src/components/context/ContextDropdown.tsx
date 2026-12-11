import React, { useState, useRef, useEffect } from 'react';
import { Paperclip, Bookmark, X } from 'lucide-react';
import { ContextManifest } from './ContextManifest';
import { StoryCanonPanel } from './StoryCanonPanel';
import { useUIStore } from '../../stores/useUIStore';
import { useContextStore } from '../../stores/useContextStore';

export interface ContextDropdownProps {
  onOpen?: () => void;
}

export const ContextDropdown: React.FC<ContextDropdownProps> = ({ onOpen }) => {
  const { isContextPopoverOpen, toggleContextPopover, setContextPopoverOpen } = useUIStore();
  const attachedFiles = useContextStore((s) => s.attachedFiles);
  const maxTokenLimit = useContextStore((s) => s.maxTokenLimit);
  const getTotalTokens = useContextStore((s) => s.getTotalTokens);

  const [activeTab, setActiveTab] = useState<'context' | 'canon'>('context');
  const containerRef = useRef<HTMLDivElement>(null);

  const totalTokens = getTotalTokens();
  const isOverBudget = totalTokens > maxTokenLimit;

  useEffect(() => {
    if (!isContextPopoverOpen) return;

    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (containerRef.current && containerRef.current.contains(target)) {
        return;
      }
      // Keep dropdown open when interacting with modal dialogs (e.g. ContextPreviewDialog portal)
      if (target.closest('[role="dialog"]')) {
        return;
      }
      setContextPopoverOpen(false);
    };

    const handleEscape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // Let modal dialogs (like ContextPreviewDialog) handle Escape first
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) {
        return;
      }
      setContextPopoverOpen(false);
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [isContextPopoverOpen, setContextPopoverOpen]);

  const handleToggle = () => {
    if (!isContextPopoverOpen) {
      onOpen?.();
    }
    toggleContextPopover();
  };

  return (
    <div ref={containerRef} className="relative z-40">
      <button
        type="button"
        data-testid="header-context-btn"
        onMouseDown={(e) => e.preventDefault()}
        onClick={handleToggle}
        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
          isContextPopoverOpen
            ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)] border border-[var(--accent-primary)]/30 font-semibold'
            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] border border-transparent'
        }`}
        title="Open AI Context & Story Canon"
        aria-label="Open Context Panel"
        aria-expanded={isContextPopoverOpen}
        aria-haspopup="dialog"
      >
        <Paperclip size={14} className={attachedFiles.length > 0 ? 'text-[var(--accent-primary)]' : ''} />
        <span className="hidden md:inline">Context</span>
        {attachedFiles.length > 0 && (
          <span
            data-testid="header-context-count"
            className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono text-white shrink-0 ${
              isOverBudget ? 'bg-[var(--status-error)]' : 'bg-[var(--accent-primary)]'
            }`}
          >
            {attachedFiles.length}
          </span>
        )}
      </button>

      {isContextPopoverOpen && (
        <div
          data-testid="context-dropdown-panel"
          className="absolute right-0 top-full mt-1.5 w-[360px] max-w-[calc(100vw-2rem)] h-[520px] max-h-[calc(100vh-5rem)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl shadow-2xl z-50 flex flex-col overflow-hidden text-[var(--text-primary)]"
        >
          {/* Dropdown Header */}
          <div className="h-10 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] flex items-center gap-2 px-2.5 shrink-0">
            <div
              role="tablist"
              aria-label="Context panel sections"
              className="flex-1 min-w-0 grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-[var(--bg-canvas)] border border-[var(--border-subtle)]"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'context'}
                data-testid="context-dropdown-tab-context"
                onClick={() => setActiveTab('context')}
                className={`flex items-center justify-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  activeTab === 'context'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Paperclip className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
                <span>Context</span>
                {attachedFiles.length > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono bg-[var(--accent-primary)] text-white shrink-0">
                    {attachedFiles.length}
                  </span>
                )}
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'canon'}
                data-testid="context-dropdown-tab-canon"
                onClick={() => setActiveTab('canon')}
                className={`flex items-center justify-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  activeTab === 'canon'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Bookmark className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
                <span>Canon</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setContextPopoverOpen(false)}
              data-testid="close-context-dropdown-btn"
              className="p-1 shrink-0 text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] rounded-md transition-colors cursor-pointer"
              title="Close context panel"
              aria-label="Close context panel"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Dropdown Content */}
          <div className="flex-1 overflow-hidden">
            {activeTab === 'context' ? <ContextManifest /> : <StoryCanonPanel />}
          </div>
        </div>
      )}
    </div>
  );
};
