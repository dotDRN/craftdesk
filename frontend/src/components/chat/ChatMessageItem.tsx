import React, { useState } from 'react';
import { Copy, Check, FileDown, Bot, User } from 'lucide-react';
import { marked } from 'marked';
import type { ChatMessage } from '../../stores/useChatStore';
import { useProposalStore } from '../../stores/useProposalStore';
import { captureEditorSnapshot } from '../../types/selection';

export interface ChatMessageItemProps {
  message: ChatMessage;
}

export const ChatMessageItem: React.FC<ChatMessageItemProps> = ({ message }) => {
  const [copied, setCopied] = useState(false);
  const [inserted, setInserted] = useState(false);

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
    const snapshot = captureEditorSnapshot(editor, bufferVersion);

    proposalStore.mountProposal(snapshot, message.content);
    setInserted(true);
    setTimeout(() => setInserted(false), 2500);
  };

  const renderContent = () => {
    if (isUser) {
      return (
        <div className="text-xs whitespace-pre-wrap leading-relaxed select-text font-sans">
          {message.content}
        </div>
      );
    }

    try {
      const html = marked.parse(message.content, { breaks: true, gfm: true }) as string;
      return (
        <div
          data-testid="assistant-markdown-content"
          className="text-xs leading-relaxed select-text space-y-2 text-gray-800 font-sans break-words [&>p]:leading-relaxed [&>ul]:list-disc [&>ul]:pl-4 [&>ol]:list-decimal [&>ol]:pl-4 [&>blockquote]:border-l-2 [&>blockquote]:border-purple-300 [&>blockquote]:pl-2.5 [&>blockquote]:italic [&>pre]:bg-gray-900 [&>pre]:text-gray-100 [&>pre]:p-2.5 [&>pre]:rounded-md [&>pre]:text-2xs [&>pre]:overflow-x-auto [&>code]:bg-gray-100 [&>code]:text-purple-700 [&>code]:px-1 [&>code]:py-0.5 [&>code]:rounded [&>code]:font-mono [&>code]:text-3xs"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      );
    } catch {
      return (
        <div className="text-xs whitespace-pre-wrap leading-relaxed select-text font-sans">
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
      className={`flex items-start gap-2.5 mb-3.5 group ${isUser ? 'flex-row-reverse' : 'flex-row'}`}
    >
      {/* Avatar */}
      <div
        className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 mt-0.5 text-3xs ${
          isUser
            ? 'bg-purple-600 text-white'
            : 'bg-white border border-gray-200 text-purple-700 shadow-2xs'
        }`}
      >
        {isUser ? <User className="w-3.5 h-3.5" /> : <Bot className="w-3.5 h-3.5" />}
      </div>

      {/* Bubble Container */}
      <div className={`flex flex-col ${isUser ? 'items-end' : 'items-start'} max-w-[85%]`}>
        <div
          className={`rounded-xl px-3.5 py-2.5 shadow-2xs ${
            isUser
              ? 'bg-purple-600 text-white rounded-tr-xs'
              : 'bg-white border border-gray-200 rounded-tl-xs'
          }`}
        >
          {renderContent()}
        </div>

        {/* Footer / Action Toolbar */}
        <div className="flex items-center gap-2 mt-1 px-1 text-3xs text-gray-400">
          <span>{formattedTime}</span>

          {isAssistant && (
            <div className="flex items-center gap-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
              <button
                type="button"
                onClick={handleCopy}
                className="flex items-center gap-1 hover:text-gray-700 transition-colors cursor-pointer"
                title="Copy message"
                aria-label="Copy message"
              >
                {copied ? (
                  <>
                    <Check className="w-3 h-3 text-green-600" />
                    <span className="text-green-600 font-medium">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>Copy</span>
                  </>
                )}
              </button>

              <span className="text-gray-300">•</span>

              <button
                type="button"
                onClick={handleInsertAsProposal}
                className="flex items-center gap-1 text-purple-600 hover:text-purple-800 font-medium transition-colors cursor-pointer"
                title="Review and insert into manuscript"
                aria-label="Insert as Proposal"
              >
                {inserted ? (
                  <>
                    <Check className="w-3 h-3 text-green-600" />
                    <span className="text-green-600 font-medium">Proposal Opened</span>
                  </>
                ) : (
                  <>
                    <FileDown className="w-3 h-3" />
                    <span>Insert as Proposal</span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
