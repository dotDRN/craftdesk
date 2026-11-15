import React from 'react';
import {
  MessageSquare,
  Plus,
  Trash2,
  Paperclip,
  PenTool,
  Clock,
} from 'lucide-react';
import { useChatStore } from '../../stores/useChatStore';
import { useContextStore } from '../../stores/useContextStore';
import { useUIStore } from '../../stores/useUIStore';

export const ChatSidebar: React.FC = () => {
  const {
    conversations,
    activeConversationId,
    isChatSidebarOpen,
    createNewConversation,
    selectConversation,
    deleteConversation,
  } = useChatStore();

  const attachedFiles = useContextStore((s) => s.attachedFiles);
  const getTotalTokens = useContextStore((s) => s.getTotalTokens);
  const { setActiveDestination } = useUIStore();

  const totalTokens = getTotalTokens();

  const formatTimestamp = (timestamp: number) => {
    return new Date(timestamp).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  return (
    <aside
      data-testid="chat-history-sidebar"
      aria-hidden={!isChatSidebarOpen}
      className={`bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-primary)] h-full flex flex-col overflow-hidden shrink-0 select-none transition-[width,opacity] duration-200 ease-in-out ${
        isChatSidebarOpen
          ? 'w-[260px] border-r opacity-100'
          : 'w-0 border-r-0 opacity-0 pointer-events-none'
      }`}
    >
      <div className="w-[260px] h-full flex flex-col overflow-hidden">
        {/* Top Header & New Conversation CTA */}
        <div className="p-3 border-b border-[var(--border-subtle)] flex flex-col gap-2.5 shrink-0">
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
              Conversations
            </span>
            <span className="text-[11px] font-mono text-[var(--text-muted)]">
              {conversations.length}
            </span>
          </div>

          <button
            type="button"
            onClick={() => createNewConversation()}
            data-testid="new-conversation-btn"
            className="w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium shadow-2xs transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>New Chat</span>
          </button>
        </div>

        {/* Conversation History List */}
        <div
          data-testid="conversation-list"
          className="flex-1 overflow-y-auto p-2 space-y-1"
        >
          {conversations.length === 0 ? (
            <div className="h-44 flex flex-col items-center justify-center text-center px-4 text-[var(--text-muted)]">
              <MessageSquare className="w-6 h-6 mb-2 opacity-40" />
              <p className="text-xs font-medium text-[var(--text-secondary)]">
                No conversations yet
              </p>
              <p className="text-[11px] mt-1 leading-relaxed">
                Start a prompt to brainstorm plot beats, dialogue, or worldbuilding.
              </p>
            </div>
          ) : (
            conversations.map((conv) => {
              const isActive = conv.id === activeConversationId;
              return (
                <div
                  key={conv.id}
                  role="button"
                  tabIndex={0}
                  data-testid={`conversation-item-${conv.id}`}
                  onClick={() => selectConversation(conv.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      selectConversation(conv.id);
                    }
                  }}
                  className={`group flex items-start justify-between gap-2 px-2.5 py-2 rounded-lg text-left transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)] font-medium'
                      : 'text-[var(--text-primary)] hover:bg-[var(--bg-canvas)]'
                  }`}
                >
                  <div className="flex items-start gap-2 min-w-0 flex-1">
                    <MessageSquare
                      className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${
                        isActive ? 'text-[var(--accent-primary)]' : 'text-[var(--text-muted)]'
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs truncate leading-snug" title={conv.title}>
                        {conv.title}
                      </div>
                      <div className="flex items-center gap-2 mt-0.5 text-[10px] text-[var(--text-muted)]">
                        <span className="flex items-center gap-0.5">
                          <Clock className="w-2.5 h-2.5" />
                          {formatTimestamp(conv.updatedAt)}
                        </span>
                        <span>•</span>
                        <span>
                          {conv.messages.length}{' '}
                          {conv.messages.length === 1 ? 'msg' : 'msgs'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    data-testid={`delete-conversation-${conv.id}`}
                    aria-label={`Delete conversation ${conv.title}`}
                    title="Delete conversation"
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteConversation(conv.id);
                    }}
                    className={`p-1 rounded-md text-[var(--text-muted)] hover:text-[var(--status-error)] hover:bg-[var(--bg-surface)] transition-opacity cursor-pointer shrink-0 ${
                      isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                    }`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>

        {/* Footer: Context Summary & Quick Return to Manuscript */}
        <div className="p-3 border-t border-[var(--border-subtle)] bg-[var(--bg-canvas)]/50 space-y-2 shrink-0">
          <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] px-1">
            <span className="flex items-center gap-1.5">
              <Paperclip className="w-3 h-3 text-[var(--accent-primary)]" />
              <span>
                {attachedFiles.length}{' '}
                {attachedFiles.length === 1 ? 'context file' : 'context files'}
              </span>
            </span>
            <span className="font-mono text-[10px] text-[var(--text-muted)]">
              ~{totalTokens.toLocaleString()} tok
            </span>
          </div>

          <button
            type="button"
            onClick={() => setActiveDestination('workspace')}
            data-testid="chat-sidebar-return-workspace-btn"
            className="w-full flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--accent-subtle)] text-[var(--text-secondary)] hover:text-[var(--accent-text)] text-xs font-medium transition-colors cursor-pointer"
          >
            <PenTool className="w-3.5 h-3.5" />
            <span>Return to Manuscript</span>
          </button>
        </div>
      </div>
    </aside>
  );
};
