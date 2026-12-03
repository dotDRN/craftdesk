import React, { useState } from 'react';
import { Paperclip, Bookmark, X } from 'lucide-react';
import { ContextManifest } from './context/ContextManifest';
import { StoryCanonPanel } from './context/StoryCanonPanel';
import { useUIStore } from '../stores/useUIStore';
import { useContextStore } from '../stores/useContextStore';

export const RightPanel: React.FC = () => {
  const { isRightPanelOpen, setRightPanelOpen } = useUIStore();
  const attachedFiles = useContextStore((s) => s.attachedFiles);
  const [activeTab, setActiveTab] = useState<'context' | 'canon'>('context');

  return (
    <aside
      data-testid="right-panel"
      aria-hidden={!isRightPanelOpen}
      className={`bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-primary)] h-full flex flex-col overflow-hidden shrink-0 select-none transition-[width,opacity] duration-200 ease-in-out ${
        isRightPanelOpen
          ? 'w-70 border-l opacity-100'
          : 'w-0 border-l-0 opacity-0 pointer-events-none'
      }`}
    >
      <div className="w-70 h-full flex flex-col overflow-hidden">
        {/* Panel Header */}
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
              data-testid="right-panel-tab-context"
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
              data-testid="right-panel-tab-canon"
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
            onClick={() => setRightPanelOpen(false)}
            data-testid="close-right-panel-btn"
            className="p-1 shrink-0 text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] rounded-md transition-colors cursor-pointer"
            title="Close context panel"
            aria-label="Close context panel"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Panel Content */}
        <div className="flex-1 overflow-hidden">
          {activeTab === 'context' ? <ContextManifest /> : <StoryCanonPanel />}
        </div>
      </div>
    </aside>
  );
};
