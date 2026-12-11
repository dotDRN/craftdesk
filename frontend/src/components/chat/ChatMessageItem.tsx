import React, { useState } from 'react';
import { Copy, Check, FileDown, Bot, User, BookmarkPlus } from 'lucide-react';
import { marked } from 'marked';
import type { ChatMessage } from '../../stores/useChatStore';
import { useProposalStore } from '../../stores/useProposalStore';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { workspaceIndexSync } from '../../core/filesystem/WorkspaceIndexSync';
import { captureEditorSnapshot } from '../../types/selection';

export interface ChatMessageItemProps {
  message: ChatMessage;
}

export const ChatMessageItem: React.FC<ChatMessageItemProps> = ({ message }) => {
  const [copied, setCopied] = useState(false);
  const [inserted, setInserted] = useState(false);
  const [remembered, setRemembered] = useState(false);
  const [showRememberForm, setShowRememberForm] = useState(false);
  const [canonCategory, setCanonCategory] = useState('plot_decision');
  const [canonPriority, setCanonPriority] = useState<'retrievable' | 'always_on'>('retrievable');

  const isUser = message.role === 'user';
  const isAssistant = message.role === 'assistant';

  const handleCopy = async () => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(message.content);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }
    } catch (err) {
      console.error('Failed to copy chat message', err);
    }
  };

  const handleInsertAsProposal = () => {
    const proposalStore = useProposalStore.getState();
    const editor = proposalStore.activeEditor;
    const bufferVersion = proposalStore.currentBufferVersion;
    const activeTabPath = useWorkspaceStore.getState().activeTabPath || undefined;
    const snapshot = captureEditorSnapshot(editor, bufferVersion, activeTabPath);

    proposalStore.mountProposal(snapshot, message.content);
    setInserted(true);
    setTimeout(() => setInserted(false), 2500);
  };

  const handleRememberCanon = async () => {
    const projectId = workspaceIndexSync.getCurrentProjectId();
    if (!projectId) return;
    try {
      const firstLine =
        message.content
          .replace(/[#*_`>-]/g, '')
          .trim()
          .split('\n')[0]
          .slice(0, 48) || 'Chat Decision';
      await workspaceIndexSync.upsertMemory(
        projectId,
        canonCategory,
        firstLine,
        message.content.trim().slice(0, 600),
        'user_confirmed',
        canonPriority,
      );
      setRemembered(true);
      setShowRememberForm(false);
      setTimeout(() => setRemembered(false), 3000);
    } catch {
      // ignore
    }
  };

  const renderContent = () => {
    if (isUser) {
      return (
        <div className="text-sm whitespace-pre-wrap leading-relaxed select-text font-sans">
          {message.content}
        </div>
      );
    }

    try {
      const html = marked.parse(message.content, { breaks: true, gfm: true }) as string;
      return (
        <div
          data-testid="assistant-markdown-content"
          className="text-sm leading-relaxed select-text space-y-2.5 text-[var(--text-primary)] font-sans break-words
            [&>p]:leading-relaxed
            [&>h1]:text-base [&>h1]:font-bold [&>h1]:mt-3 [&>h1]:mb-1.5
            [&>h2]:text-sm [&>h2]:font-bold [&>h2]:mt-2.5 [&>h2]:mb-1
            [&>h3]:text-xs [&>h3]:font-semibold [&>h3]:mt-2 [&>h3]:mb-1
            [&>ul]:list-disc [&>ul]:pl-5 [&>ul]:space-y-1
            [&>ol]:list-decimal [&>ol]:pl-5 [&>ol]:space-y-1
            [&>blockquote]:border-l-3 [&>blockquote]:border-[var(--accent-primary)] [&>blockquote]:pl-3 [&>blockquote]:italic [&>blockquote]:text-[var(--text-secondary)]
            [&>pre]:bg-[#16181C] [&>pre]:text-[#E8EAED] [&>pre]:p-3.5 [&>pre]:rounded-lg [&>pre]:text-xs [&>pre]:font-mono [&>pre]:overflow-x-auto [&>pre]:border [&>pre]:border-[var(--border-subtle)]
            [&>p>code]:bg-[var(--bg-canvas)] [&>p>code]:text-[var(--accent-text)] [&>p>code]:px-1.5 [&>p>code]:py-0.5 [&>p>code]:rounded [&>p>code]:font-mono [&>p>code]:text-xs
            [&_table]:w-full [&_table]:border-collapse [&_table]:my-2.5 [&_table]:text-xs
            [&_th]:border [&_th]:border-[var(--border-subtle)] [&_th]:bg-[var(--bg-canvas)] [&_th]:px-3 [&_th]:py-1.5 [&_th]:text-left [&_th]:font-semibold [&_th]:text-[var(--text-primary)]
            [&_td]:border [&_td]:border-[var(--border-subtle)] [&_td]:px-3 [&_td]:py-1.5 [&_td]:text-[var(--text-primary)]"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      );
    } catch {
      return (
        <div className="text-sm whitespace-pre-wrap leading-relaxed select-text font-sans">
          {message.content}
        </div>
      );
    }
  };

  const formattedTime = new Date(message.timestamp).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <div
      data-testid={`chat-message-${message.role}`}
      className={`flex items-start gap-3 mb-4 group ${isUser ? 'flex-row-reverse' : 'flex-row'}`}
    >
      {/* Avatar */}
      <div
        className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 mt-0.5 text-xs ${
          isUser
            ? 'bg-[var(--accent-primary)] text-white shadow-2xs'
            : 'bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--accent-primary)] shadow-2xs'
        }`}
      >
        {isUser ? <User className="w-3.5 h-3.5" /> : <Bot className="w-3.5 h-3.5" />}
      </div>

      {/* Bubble Container */}
      <div
        className={`flex flex-col ${
          isUser ? 'items-end' : 'items-start'
        } max-w-[88%] md:max-w-[82%] min-w-0`}
      >
        <div
          className={`rounded-2xl px-4 py-3 shadow-2xs w-full overflow-hidden ${
            isUser
              ? 'bg-[var(--accent-primary)] text-white rounded-tr-xs'
              : 'bg-[var(--bg-page)] border border-[var(--border-subtle)] text-[var(--text-primary)] rounded-tl-xs'
          }`}
        >
          {renderContent()}
        </div>

        {/* Footer / Action Toolbar */}
        <div className="flex items-center gap-2.5 mt-1.5 px-1 text-[11px] text-[var(--text-muted)]">
          <span>{formattedTime}</span>

          {isAssistant && (
            <div className="flex items-center gap-2 opacity-80 group-hover:opacity-100 transition-opacity">
              <button
                type="button"
                onClick={handleCopy}
                className="flex items-center gap-1 hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                title="Copy message"
                aria-label="Copy message"
              >
                {copied ? (
                  <>
                    <Check className="w-3 h-3 text-[var(--status-success)]" />
                    <span className="text-[var(--status-success)] font-medium">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>Copy</span>
                  </>
                )}
              </button>

              <span className="text-[var(--border-subtle)]">•</span>

              <button
                type="button"
                onClick={handleInsertAsProposal}
                className="flex items-center gap-1 text-[var(--accent-primary)] hover:text-[var(--accent-hover)] font-medium transition-colors cursor-pointer"
                title="Review and insert into manuscript"
                aria-label="Insert as Proposal"
              >
                {inserted ? (
                  <>
                    <Check className="w-3 h-3 text-[var(--status-success)]" />
                    <span className="text-[var(--status-success)] font-medium">
                      Proposal Opened
                    </span>
                  </>
                ) : (
                  <>
                    <FileDown className="w-3 h-3" />
                    <span>Insert as Proposal</span>
                  </>
                )}
              </button>

              <span className="text-[var(--border-subtle)]">•</span>

              <button
                type="button"
                data-testid="chat-remember-canon-btn"
                onClick={() => setShowRememberForm((prev) => !prev)}
                className="flex items-center gap-1 hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                title="Save this decision to Story Canon"
                aria-label="Remember Decision"
              >
                {remembered ? (
                  <>
                    <Check className="w-3 h-3 text-[var(--status-success)]" />
                    <span className="text-[var(--status-success)] font-medium">
                      Saved to Canon
                    </span>
                  </>
                ) : (
                  <>
                    <BookmarkPlus className="w-3 h-3" />
                    <span>Remember</span>
                  </>
                )}
              </button>
            </div>
          )}

          {isAssistant && showRememberForm && (
            <div
              data-testid="remember-canon-popover"
              className="mt-2 p-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex flex-wrap items-center gap-2 text-[11px]"
            >
              <select
                data-testid="remember-canon-category"
                value={canonCategory}
                onChange={(e) => setCanonCategory(e.target.value)}
                className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded px-1.5 py-0.5 text-[var(--text-primary)]"
              >
                <option value="character">Character</option>
                <option value="lore">Lore</option>
                <option value="worldbuilding">World</option>
                <option value="plot_decision">Plot Decision</option>
                <option value="style_preference">Style Rule</option>
              </select>
              <select
                data-testid="remember-canon-priority"
                value={canonPriority}
                onChange={(e) => setCanonPriority(e.target.value as 'retrievable' | 'always_on')}
                className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded px-1.5 py-0.5 text-[var(--text-primary)]"
              >
                <option value="retrievable">Retrievable (RAG)</option>
                <option value="always_on">Always On</option>
              </select>
              <button
                type="button"
                data-testid="remember-canon-confirm-btn"
                onClick={handleRememberCanon}
                className="px-2 py-0.5 rounded bg-[var(--accent-primary)] text-white font-medium hover:opacity-90 cursor-pointer"
              >
                Save Canon
              </button>
              <button
                type="button"
                onClick={() => setShowRememberForm(false)}
                className="px-1.5 py-0.5 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
