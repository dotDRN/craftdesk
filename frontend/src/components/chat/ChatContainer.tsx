import React, { useState, useRef, useEffect } from 'react';
import { Send, Square, Trash2, Paperclip, Sparkles, Bot, AlertCircle } from 'lucide-react';
import { marked } from 'marked';
import { useChatStore } from '../../stores/useChatStore';
import { useContextStore } from '../../stores/useContextStore';
import { useProviderStore } from '../../store/useProviderStore';
import { aiClient } from '../../api/aiClient';
import { ChatMessageItem } from './ChatMessageItem';

export const ChatContainer: React.FC = () => {
  const {
    messages,
    isStreaming,
    activeResponse,
    error,
    addMessage,
    appendStreamToken,
    finishStream,
    abortStream,
    clearMessages,
    setError,
    setStreaming,
    setActiveRightTab,
  } = useChatStore();

  const attachedFiles = useContextStore((s) => s.attachedFiles);
  const providers = useProviderStore((s) => s.providers);

  const [input, setInput] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const activeProvider = providers.find((p) => p.is_active);
  const modelName = activeProvider?.default_model || activeProvider?.name || 'Local AI';

  // Auto-scroll to bottom on new messages or streaming tokens
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, activeResponse]);

  // Cleanup abort controller on unmount
  useEffect(() => {
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, []);

  const handleTextareaChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(e.target.value);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 150)}px`;
    }
  };

  const handleSend = async () => {
    const trimmed = input.trim();
    if (!trimmed || isStreaming) return;

    setInput('');
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }

    addMessage({ role: 'user', content: trimmed });
    setStreaming(true);
    setError(null);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    const currentMessages = useChatStore.getState().messages;
    const chatPayloadMessages = currentMessages.map((m) => ({
      role: m.role,
      content: m.content,
    }));

    const context = useContextStore.getState().getCompiledContext();

    try {
      await aiClient.streamChat(
        {
          messages: chatPayloadMessages,
          context: context || undefined,
        },
        {
          onStart: () => {},
          onToken: (token) => {
            appendStreamToken(token);
          },
          onDone: () => {
            finishStream();
            abortControllerRef.current = null;
          },
          onError: (err) => {
            setError(err.message);
            abortControllerRef.current = null;
          },
          onAbort: () => {
            abortStream();
            abortControllerRef.current = null;
          },
        },
        controller.signal,
      );
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        setError(err instanceof Error ? err.message : String(err));
      }
      abortControllerRef.current = null;
    }
  };

  const handleAbort = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    abortStream();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handlePrefillPrompt = (prompt: string) => {
    setInput(prompt);
    if (textareaRef.current) {
      textareaRef.current.focus();
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 150)}px`;
    }
  };

  const renderActiveStreamingContent = () => {
    if (!activeResponse) {
      return (
        <div className="flex items-center gap-1.5 py-1 text-purple-600">
          <span className="w-1.5 h-1.5 bg-purple-500 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
          <span className="w-1.5 h-1.5 bg-purple-500 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
          <span className="w-1.5 h-1.5 bg-purple-500 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
          <span className="text-3xs text-gray-500 ml-1">Thinking...</span>
        </div>
      );
    }

    try {
      const html = marked.parse(activeResponse, { breaks: true, gfm: true }) as string;
      return (
        <div
          className="text-xs leading-relaxed select-text space-y-2 text-gray-800 font-sans break-words [&>p]:leading-relaxed [&>ul]:list-disc [&>ul]:pl-4 [&>ol]:list-decimal [&>ol]:pl-4"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      );
    } catch {
      return (
        <div className="text-xs whitespace-pre-wrap leading-relaxed select-text font-sans">
          {activeResponse}
        </div>
      );
    }
  };

  return (
    <div data-testid="chat-container" className="flex flex-col h-full bg-gray-50 overflow-hidden">
      {/* Header */}
      <div className="h-11 px-3 bg-white border-b border-gray-200 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div
            data-testid="chat-model-badge"
            className="flex items-center gap-1.5 text-xs font-semibold text-gray-800 truncate"
            title={modelName}
          >
            <Sparkles className="w-3.5 h-3.5 text-purple-600 shrink-0" />
            <span className="truncate max-w-[110px]">{modelName}</span>
          </div>

          <button
            type="button"
            onClick={() => setActiveRightTab('context')}
            data-testid="context-indicator"
            className={`flex items-center gap-1 text-3xs px-2 py-0.5 rounded-full border transition cursor-pointer ${
              attachedFiles.length > 0
                ? 'bg-purple-50 text-purple-700 border-purple-200 hover:bg-purple-100'
                : 'bg-gray-100 text-gray-500 border-gray-200 hover:bg-gray-200'
            }`}
            title="Manage attached context files"
          >
            <Paperclip className="w-2.5 h-2.5 shrink-0" />
            <span>
              {attachedFiles.length} {attachedFiles.length === 1 ? 'file' : 'files'}
            </span>
          </button>
        </div>

        <button
          type="button"
          onClick={clearMessages}
          disabled={messages.length === 0 && !activeResponse}
          data-testid="clear-chat-btn"
          className="p-1 text-gray-400 hover:text-red-600 disabled:opacity-30 disabled:hover:text-gray-400 transition cursor-pointer"
          title="Clear chat history"
          aria-label="Clear chat"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Message Viewport */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-1">
        {messages.length === 0 && !isStreaming && (
          <div className="h-full flex flex-col items-center justify-center text-center px-4 py-8 text-gray-500">
            <div className="w-10 h-10 rounded-full bg-purple-100 text-purple-600 flex items-center justify-center mb-3">
              <Sparkles className="w-5 h-5" />
            </div>
            <h3 className="text-sm font-semibold text-gray-800 mb-1">AI Workspace</h3>
            <p className="text-xs text-gray-500 max-w-[220px] mb-4">
              Brainstorm plot ideas, workshop character dialogue, or explore narrative options with your context.
            </p>

            <div className="w-full space-y-1.5 text-left">
              <button
                type="button"
                onClick={() => handlePrefillPrompt('Brainstorm 3 dramatic plot twists for this scene')}
                className="w-full text-left text-2xs p-2 rounded-md bg-white border border-gray-200 hover:border-purple-300 text-gray-700 hover:text-purple-700 transition cursor-pointer"
              >
                &ldquo;Brainstorm 3 dramatic plot twists for this scene&rdquo;
              </button>
              <button
                type="button"
                onClick={() => handlePrefillPrompt('Critique the pacing and tension in this dialogue')}
                className="w-full text-left text-2xs p-2 rounded-md bg-white border border-gray-200 hover:border-purple-300 text-gray-700 hover:text-purple-700 transition cursor-pointer"
              >
                &ldquo;Critique the pacing and tension in this dialogue&rdquo;
              </button>
              <button
                type="button"
                onClick={() => handlePrefillPrompt('Help me describe the atmosphere and sensory details of the setting')}
                className="w-full text-left text-2xs p-2 rounded-md bg-white border border-gray-200 hover:border-purple-300 text-gray-700 hover:text-purple-700 transition cursor-pointer"
              >
                &ldquo;Help me describe the atmosphere and sensory details&rdquo;
              </button>
            </div>
          </div>
        )}

        {messages.map((message) => (
          <ChatMessageItem key={message.id} message={message} />
        ))}

        {/* Active Streaming Message Bubble */}
        {isStreaming && (
          <div data-testid="streaming-bubble" className="flex items-start gap-2.5 mb-3.5">
            <div className="w-6 h-6 rounded-full flex items-center justify-center shrink-0 mt-0.5 text-3xs bg-white border border-gray-200 text-purple-700 shadow-2xs">
              <Bot className="w-3.5 h-3.5" />
            </div>
            <div className="flex flex-col items-start max-w-[85%]">
              <div className="rounded-xl px-3.5 py-2.5 shadow-2xs bg-white border border-gray-200 rounded-tl-xs">
                {renderActiveStreamingContent()}
                <span className="inline-block w-1.5 h-3.5 ml-1 bg-purple-600 animate-pulse align-middle" />
              </div>
            </div>
          </div>
        )}

        {error && (
          <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-start gap-2 my-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-500" />
            <div className="flex-1">
              <p className="font-medium">Streaming error</p>
              <p className="text-2xs text-red-600 mt-0.5">{error}</p>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Input Box Footer */}
      <div className="p-3 bg-white border-t border-gray-200 shrink-0">
        <div className="flex items-end gap-2 bg-gray-50 border border-gray-200 focus-within:border-purple-400 focus-within:ring-1 focus-within:ring-purple-200 rounded-lg p-2 transition">
          <textarea
            ref={textareaRef}
            rows={1}
            value={input}
            onChange={handleTextareaChange}
            onKeyDown={handleKeyDown}
            placeholder="Ask AI Workspace... (Enter to send, Shift+Enter for newline)"
            className="flex-1 bg-transparent border-0 outline-hidden resize-none text-xs text-gray-800 placeholder-gray-400 max-h-[150px] leading-relaxed py-0.5"
            data-testid="chat-input"
          />

          {isStreaming ? (
            <button
              type="button"
              onClick={handleAbort}
              data-testid="stop-streaming-btn"
              className="p-1.5 rounded-md bg-red-600 hover:bg-red-700 text-white transition cursor-pointer shrink-0"
              title="Stop streaming"
              aria-label="Stop streaming"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSend}
              disabled={!input.trim()}
              data-testid="send-message-btn"
              className="p-1.5 rounded-md bg-purple-600 hover:bg-purple-700 disabled:opacity-40 disabled:hover:bg-purple-600 text-white transition cursor-pointer shrink-0"
              title="Send message"
              aria-label="Send message"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
