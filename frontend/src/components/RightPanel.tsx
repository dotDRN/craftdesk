import React, { useState } from 'react';
import { MessageSquare, Paperclip, Bookmark, X } from 'lucide-react';
import { ContextManifest } from './context/ContextManifest';
import { StoryCanonPanel } from './context/StoryCanonPanel';
import { useUIStore } from '../stores/useUIStore';
import { useContextStore } from '../stores/useContextStore';

export const RightPanel: React.FC = () => {
  const { isRightPanelOpen, setRightPanelOpen, setActiveDestination } = useUIStore();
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
        <div className="h-9 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] flex items-center justify-between px-3 shrink-0">
          <div className="flex items-center gap-1">
            <button
              type="button"
              data-testid="right-panel-tab-context"
              onClick={() => setActiveTab('context')}
              className={`flex items-center gap-1 px-2 py-1 rounded text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === 'context'
                  ? 'text-[var(--text-primary)] bg-[var(--accent-subtle)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Paperclip className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
              <span>Context Manifest</span>
              {attachedFiles.length > 0 && (
                <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono bg-[var(--accent-primary)] text-white">
                  {attachedFiles.length}
                </span>
              )}
            </button>

            <button
              type="button"
              data-testid="right-panel-tab-canon"
              onClick={() => setActiveTab('canon')}
              className={`flex items-center gap-1 px-2 py-1 rounded text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === 'canon'
                  ? 'text-[var(--text-primary)] bg-[var(--accent-subtle)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Bookmark className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
              <span>Canon</span>
            </button>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setActiveDestination('chat')}
              data-testid="open-ai-chat-destination-btn"
              className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[var(--accent-text)] hover:bg-[var(--accent-subtle)] rounded-md transition-colors cursor-pointer"
              title="Open Dedicated AI Chat Workspace"
            >
              <MessageSquare className="w-3 h-3" />
              <span>AI Chat</span>
            </button>

            <button
              type="button"
              onClick={() => setRightPanelOpen(false)}
              data-testid="close-right-panel-btn"
              className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] rounded-md transition-colors cursor-pointer"
              title="Close context panel"
              aria-label="Close context panel"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Panel Content */}
        <div className="flex-1 overflow-hidden">
          {activeTab === 'context' ? <ContextManifest /> : <StoryCanonPanel />}
        </div>
      </div>
    </aside>
  );
};
