import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  Send,
  Square,
  Trash2,
  Paperclip,
  Sparkles,
  Bot,
  AlertCircle,
  PanelLeft,
  Plus,
  X,
  FileText,
  ChevronDown,
  RotateCcw,
  Globe,
  ExternalLink,
  Gauge,
} from 'lucide-react';
import { marked } from 'marked';
import { useChatStore } from '../../stores/useChatStore';
import { useContextStore } from '../../stores/useContextStore';
import { useProviderStore } from '../../store/useProviderStore';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { useUIStore } from '../../stores/useUIStore';
import { workspaceIndexSync } from '../../core/filesystem/WorkspaceIndexSync';
import { buildWorkspaceContext } from '../../core/context/buildWorkspaceContext';
import { computeChatContextUsage } from '../../core/context/chatContextUsage';
import { aiClient, type ContextUsagePayload, type WebSourceItem } from '../../api/aiClient';
import { ContextPreviewDialog } from '../context/ContextPreviewDialog';
import { ChatMessageItem } from './ChatMessageItem';

export const ChatContainer: React.FC = () => {
  const {
    messages,
    conversations,
    activeConversationId,
    isChatSidebarOpen,
    isStreaming,
    activeResponse,
    error,
    addMessage,
    appendStreamToken,
    finishStream,
    abortStream,
    clearMessages,
    createNewConversation,
    toggleChatSidebar,
    setError,
    setStreaming,
    setActiveRightTab,
  } = useChatStore();

  const attachedFiles = useContextStore((s) => s.attachedFiles);
  const contextError = useContextStore((s) => s.error);
  const clearContextError = useContextStore((s) => s.clearError);
  const detachFile = useContextStore((s) => s.detachFile);
  const importExternalFiles = useContextStore((s) => s.importExternalFiles);

  const openTabs = useWorkspaceStore((s) => s.openTabs);
  const activeTabPath = useWorkspaceStore((s) => s.activeTabPath);
  const setContextPopoverOpen = useUIStore((s) => s.setContextPopoverOpen);

  const providers = useProviderStore((s) => s.providers);
  const setActiveProvider = useProviderStore((s) => s.setActiveProvider);

  const [input, setInput] = useState('');
  const [allowWebSearch, setAllowWebSearch] = useState(false);
  const [isModelMenuOpen, setIsModelMenuOpen] = useState(false);
  const [isContextPreviewOpen, setIsContextPreviewOpen] = useState(false);
  const [webSources, setWebSources] = useState<WebSourceItem[]>([]);
  const [serverContextUsage, setServerContextUsage] = useState<ContextUsagePayload | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const modelMenuRef = useRef<HTMLDivElement>(null);

  const activeProvider = providers.find((p) => p.is_active);
  const modelName = activeProvider?.default_model || activeProvider?.name || 'Local AI';
  const activeConversation = conversations.find((c) => c.id === activeConversationId);

  const prevAttachedSignatureRef = useRef<string>(
    attachedFiles.map((f) => `${f.path}:${f.charCount}`).join('|'),
  );
  const prevFirstMsgIdRef = useRef<string | undefined>(messages[0]?.id);

  // Reset server-verified usage telemetry when attachments change, thread clears, or user switches threads
  useEffect(() => {
    const sig = attachedFiles.map((f) => `${f.path}:${f.charCount}`).join('|');
    if (sig !== prevAttachedSignatureRef.current) {
      prevAttachedSignatureRef.current = sig;
      setServerContextUsage(null);
    }
  }, [attachedFiles]);

  useEffect(() => {
    const firstId = messages[0]?.id;
    const prevFirstId = prevFirstMsgIdRef.current;
    if (prevFirstId && firstId !== prevFirstId) {
      setServerContextUsage(null);
    }
    prevFirstMsgIdRef.current = firstId;
  }, [messages]);

  const contextMetrics = useMemo(
    () =>
      computeChatContextUsage({
        attachedFiles,
        openTabs,
        activeTabPath,
        messages,
        draftInput: input,
        serverUsage: serverContextUsage,
      }),
    [attachedFiles, openTabs, activeTabPath, messages, input, serverContextUsage],
  );

  // Auto-scroll to bottom on new messages or streaming tokens
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, activeResponse]);

  // Close model menu on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (modelMenuRef.current && !modelMenuRef.current.contains(e.target as Node)) {
        setIsModelMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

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
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 180)}px`;
    }
  };

  const streamCurrentMessages = async () => {
    setStreaming(true);
    setError(null);
    setWebSources([]);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    const currentChatState = useChatStore.getState();
    const currentMessages = currentChatState.messages;
    const currentConvId = currentChatState.activeConversationId;
    const chatPayloadMessages = currentMessages.map((m) => ({
      role: m.role,
      content: m.content,
    }));

    const wsCtx = buildWorkspaceContext({ proseMode: 'prose' });
    const activeProjectId = workspaceIndexSync.getCurrentProjectId();

    const isStaleOrAborted = () =>
      controller.signal.aborted || abortControllerRef.current !== controller;

    try {
      await aiClient.streamChat(
        {
          messages: chatPayloadMessages,
          context: wsCtx.combinedExplicitContext || undefined,
          ...(activeProjectId ? { project_id: activeProjectId } : {}),
          ...(currentConvId ? { conversation_id: currentConvId } : {}),
          ...(wsCtx.activeTabPath ? { active_doc_path: wsCtx.activeTabPath } : {}),
          ...(wsCtx.activeDocumentExcerpt
            ? { active_document_excerpt: wsCtx.activeDocumentExcerpt }
            : {}),
          ...(allowWebSearch ? { allow_web_search: true } : {}),
          include_context_usage: true,
        },
        {
          onStart: () => {},
          onContextUsage: (usage) => {
            if (isStaleOrAborted()) return;
            setServerContextUsage(usage);
          },
          onContextManifest: (manifest) => {
            if (isStaleOrAborted()) return;
            if (typeof manifest.prompt_tokens === 'number' && manifest.context_window) {
              setServerContextUsage({
                prompt_tokens: manifest.prompt_tokens,
                context_tokens: manifest.total_tokens,
                history_tokens: Math.max(0, manifest.prompt_tokens - manifest.total_tokens),
                context_window: manifest.context_window,
                usage_percent:
                  manifest.usage_percent ??
                  Math.min(100, Math.round((manifest.prompt_tokens / manifest.context_window) * 100)),
                coverage_percent: manifest.coverage_percent ?? 100,
                truncated: Boolean(manifest.truncated),
                file_coverage: manifest.file_coverage,
              });
            }
          },
          onWebSources: (sources) => {
            if (isStaleOrAborted()) return;
            setWebSources(sources);
          },
          onMemorySaved: () => {
            if (isStaleOrAborted()) return;
            workspaceIndexSync.notifyChange();
          },
          onToken: (token) => {
            if (isStaleOrAborted()) return;
            appendStreamToken(token);
          },
          onDone: (_fullText, meta) => {
            if (isStaleOrAborted()) return;
            finishStream();
            if (meta?.conversation_id) {
              useChatStore.getState().syncActiveConversationId(meta.conversation_id);
            }
            abortControllerRef.current = null;
          },
          onError: (err) => {
            if (isStaleOrAborted()) return;
            setError(err.message);
            abortControllerRef.current = null;
          },
          onAbort: () => {
            abortStream();
            if (abortControllerRef.current === controller) {
              abortControllerRef.current = null;
            }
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

  const handleSend = async () => {
    const trimmed = input.trim();
    if (!trimmed || isStreaming) return;

    setInput('');
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }

    addMessage({ role: 'user', content: trimmed });
    await streamCurrentMessages();
  };

  const handleRetry = async () => {
    if (isStreaming || messages.length === 0) return;
    await streamCurrentMessages();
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
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 180)}px`;
    }
  };

  const renderActiveStreamingContent = () => {
    if (!activeResponse) {
      return (
        <div className="flex items-center gap-1.5 py-1 text-[var(--accent-primary)]">
          <span
            className="w-1.5 h-1.5 bg-[var(--accent-primary)] rounded-full animate-bounce"
            style={{ animationDelay: '0ms' }}
          />
          <span
            className="w-1.5 h-1.5 bg-[var(--accent-primary)] rounded-full animate-bounce"
            style={{ animationDelay: '150ms' }}
          />
          <span
            className="w-1.5 h-1.5 bg-[var(--accent-primary)] rounded-full animate-bounce"
            style={{ animationDelay: '300ms' }}
          />
          <span className="text-xs text-[var(--text-secondary)] ml-1">Thinking...</span>
        </div>
      );
    }

    try {
      const html = marked.parse(activeResponse, { breaks: true, gfm: true }) as string;
      return (
        <div
          className="text-sm leading-relaxed select-text space-y-2.5 text-[var(--text-primary)] font-sans break-words
            [&>p]:leading-relaxed
            [&>ul]:list-disc [&>ul]:pl-5
            [&>ol]:list-decimal [&>ol]:pl-5
            [&>pre]:bg-[#16181C] [&>pre]:text-[#E8EAED] [&>pre]:p-3.5 [&>pre]:rounded-lg [&>pre]:text-xs [&>pre]:font-mono [&>pre]:overflow-x-auto
            [&_table]:w-full [&_table]:border-collapse [&_table]:my-2 [&_table]:text-xs
            [&_th]:border [&_th]:border-[var(--border-subtle)] [&_th]:bg-[var(--bg-canvas)] [&_th]:px-3 [&_th]:py-1.5
            [&_td]:border [&_td]:border-[var(--border-subtle)] [&_td]:px-3 [&_td]:py-1.5"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      );
    } catch {
      return (
        <div className="text-sm whitespace-pre-wrap leading-relaxed select-text font-sans">
          {activeResponse}
        </div>
      );
    }
  };

  return (
    <div
      data-testid="chat-container"
      className="flex flex-col h-full w-full bg-[var(--bg-canvas)] text-[var(--text-primary)] overflow-hidden transition-colors duration-150"
    >
      {/* Conversation Thread Header */}
      <div className="h-11 px-4 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={toggleChatSidebar}
            data-testid="toggle-chat-sidebar-btn"
            className={`p-1.5 rounded-md transition-colors cursor-pointer ${
              isChatSidebarOpen
                ? 'text-[var(--accent-primary)] bg-[var(--accent-subtle)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--accent-subtle)]'
            }`}
            title={isChatSidebarOpen ? 'Collapse conversation history' : 'Expand conversation history'}
            aria-label="Toggle Conversation Sidebar"
          >
            <PanelLeft className="w-4 h-4" />
          </button>

          <span
            data-testid="active-conversation-title"
            className="text-xs font-semibold text-[var(--text-primary)] truncate max-w-[200px] sm:max-w-[300px]"
            title={activeConversation?.title || 'AI Workspace'}
          >
            {activeConversation?.title || 'AI Workspace'}
          </span>

          <div className="h-3.5 w-px bg-[var(--border-subtle)] shrink-0" />

          {/* Model Badge / Picker */}
          <div ref={modelMenuRef} className="relative">
            <button
              type="button"
              onClick={() => {
                if (providers.length > 1) {
                  setIsModelMenuOpen((prev) => !prev);
                }
              }}
              data-testid="chat-model-badge"
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--bg-canvas)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-primary)] hover:border-[var(--accent-primary)] transition-colors cursor-pointer"
              title={`Active Model: ${modelName}`}
            >
              <Sparkles className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
              <span className="truncate max-w-[130px]">{modelName}</span>
              {providers.length > 1 && (
                <ChevronDown className="w-3 h-3 text-[var(--text-muted)] shrink-0" />
              )}
            </button>

            {isModelMenuOpen && providers.length > 1 && (
              <div
                role="menu"
                data-testid="chat-model-menu"
                className="absolute left-0 top-full mt-1 w-52 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-lg shadow-xl py-1 z-50 text-xs"
              >
                <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] border-b border-[var(--border-subtle)]">
                  Select AI Provider
                </div>
                {providers.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setActiveProvider(p.id);
                      setIsModelMenuOpen(false);
                    }}
                    className={`w-full text-left px-3 py-2 flex items-center justify-between hover:bg-[var(--accent-subtle)] cursor-pointer ${
                      p.is_active
                        ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)] font-semibold'
                        : 'text-[var(--text-primary)]'
                    }`}
                  >
                    <div className="truncate">
                      <div>{p.name}</div>
                      <div className="text-[10px] text-[var(--text-secondary)]">
                        {p.default_model}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setIsContextPreviewOpen(true);
              setActiveRightTab('context');
            }}
            data-testid="context-indicator"
            className={`flex items-center gap-1 text-xs px-2.5 py-0.5 rounded-full border transition cursor-pointer ${
              attachedFiles.length > 0
                ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)] border-[var(--accent-primary)]/30 hover:opacity-90'
                : 'bg-[var(--bg-canvas)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--text-primary)]'
            }`}
            title="Inspect attached context files"
          >
            <Paperclip className="w-3 h-3 shrink-0" />
            <span>
              {attachedFiles.length} {attachedFiles.length === 1 ? 'file' : 'files'}
            </span>
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => createNewConversation()}
            data-testid="header-new-chat-btn"
            className="flex items-center gap-1 px-2 py-1 rounded-md text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] transition-colors cursor-pointer"
            title="Start a new conversation"
            aria-label="New conversation"
          >
            <Plus className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">New</span>
          </button>

          <button
            type="button"
            onClick={() => {
              clearMessages();
              setServerContextUsage(null);
            }}
            disabled={messages.length === 0 && !activeResponse}
            data-testid="clear-chat-btn"
            className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--status-error)] hover:bg-[var(--bg-canvas)] disabled:opacity-30 disabled:hover:text-[var(--text-muted)] transition cursor-pointer"
            title="Clear chat history"
            aria-label="Clear chat"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Wide Message Thread Viewport */}
      <div className="flex-1 overflow-y-auto px-4 py-6">
        <div className="max-w-3xl w-full mx-auto space-y-2">
          {messages.length === 0 && !isStreaming && (
            <div className="py-12 flex flex-col items-center justify-center text-center px-4 text-[var(--text-secondary)]">
              <div className="w-12 h-12 rounded-2xl bg-[var(--accent-subtle)] text-[var(--accent-primary)] flex items-center justify-center mb-4 shadow-2xs">
                <Sparkles className="w-6 h-6" />
              </div>
              <h3 className="text-base font-semibold text-[var(--text-primary)] mb-1.5">
                AI Workspace
              </h3>
              <p className="text-xs text-[var(--text-secondary)] max-w-md mb-6 leading-relaxed">
                Brainstorm plot ideas, workshop character dialogue, outline chapters, or explore narrative options with your manuscript context.
              </p>

              <div className="w-full max-w-xl grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-left">
                <button
                  type="button"
                  onClick={() =>
                    handlePrefillPrompt('Brainstorm 3 dramatic plot twists for this scene')
                  }
                  className="text-left text-xs p-3 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--accent-primary)] text-[var(--text-primary)] hover:bg-[var(--accent-subtle)]/40 transition shadow-2xs cursor-pointer"
                >
                  <div className="font-medium text-[var(--accent-text)] mb-0.5">Plot Brainstorm</div>
                  <div className="text-[var(--text-secondary)]">
                    &ldquo;Brainstorm 3 dramatic plot twists for this scene&rdquo;
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    handlePrefillPrompt('Critique the pacing and tension in this dialogue')
                  }
                  className="text-left text-xs p-3 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--accent-primary)] text-[var(--text-primary)] hover:bg-[var(--accent-subtle)]/40 transition shadow-2xs cursor-pointer"
                >
                  <div className="font-medium text-[var(--accent-text)] mb-0.5">Dialogue Critique</div>
                  <div className="text-[var(--text-secondary)]">
                    &ldquo;Critique the pacing and tension in this dialogue&rdquo;
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    handlePrefillPrompt(
                      'Help me describe the atmosphere and sensory details of the setting',
                    )
                  }
                  className="text-left text-xs p-3 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--accent-primary)] text-[var(--text-primary)] hover:bg-[var(--accent-subtle)]/40 transition shadow-2xs cursor-pointer"
                >
                  <div className="font-medium text-[var(--accent-text)] mb-0.5">Sensory Setting</div>
                  <div className="text-[var(--text-secondary)]">
                    &ldquo;Help me describe the atmosphere and sensory details&rdquo;
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    handlePrefillPrompt(
                      'Create a structured 5-scene chapter outline with character arcs',
                    )
                  }
                  className="text-left text-xs p-3 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] hover:border-[var(--accent-primary)] text-[var(--text-primary)] hover:bg-[var(--accent-subtle)]/40 transition shadow-2xs cursor-pointer"
                >
                  <div className="font-medium text-[var(--accent-text)] mb-0.5">Chapter Outline</div>
                  <div className="text-[var(--text-secondary)]">
                    &ldquo;Create a structured 5-scene chapter outline&rdquo;
                  </div>
                </button>
              </div>
            </div>
          )}

          {messages.map((message) => (
            <ChatMessageItem key={message.id} message={message} />
          ))}

          {/* Active Streaming Message Bubble */}
          {isStreaming && (
            <div data-testid="streaming-bubble" className="flex items-start gap-3 mb-4">
              <div className="w-7 h-7 rounded-full flex items-center justify-center shrink-0 mt-0.5 text-xs bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--accent-primary)] shadow-2xs">
                <Bot className="w-3.5 h-3.5" />
              </div>
              <div className="flex flex-col items-start max-w-[88%] md:max-w-[82%]">
                <div className="rounded-2xl px-4 py-3 shadow-2xs bg-[var(--bg-page)] border border-[var(--border-subtle)] rounded-tl-xs">
                  {renderActiveStreamingContent()}
                  <span className="inline-block w-1.5 h-3.5 ml-1 bg-[var(--accent-primary)] animate-pulse align-middle" />
                </div>
              </div>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-[var(--status-error)]/10 border border-[var(--status-error)]/30 text-[var(--status-error)] text-xs flex items-start justify-between gap-2.5 my-2">
              <div className="flex items-start gap-2.5 flex-1">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="flex-1">
                  <p className="font-semibold">Streaming error</p>
                  <p className="text-[11px] opacity-90 mt-0.5">{error}</p>
                </div>
              </div>
              {!isStreaming && messages.some((m) => m.role === 'user') && (
                <button
                  type="button"
                  onClick={handleRetry}
                  data-testid="retry-chat-btn"
                  className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-[var(--bg-surface)] border border-[var(--status-error)]/30 text-[var(--status-error)] hover:bg-[var(--status-error)]/10 text-xs font-medium shrink-0 cursor-pointer transition"
                  title="Retry last request"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Retry</span>
                </button>
              )}
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>
      </div>

      {/* Streamlined Composer Footer */}
      <div className="px-3.5 py-2.5 bg-[var(--bg-surface)] border-t border-[var(--border-subtle)] shrink-0">
        <div className="max-w-3xl w-full mx-auto space-y-2">
          {/* Context Ingestion Error Banner */}
          {contextError && (
            <div
              role="alert"
              data-testid="chat-context-error"
              className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-[var(--status-error)]/10 border border-[var(--status-error)]/30 text-[var(--status-error)] text-xs"
            >
              <div className="flex items-center gap-2 min-w-0">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{contextError}</span>
              </div>
              <button
                type="button"
                onClick={clearContextError}
                aria-label="Dismiss context error"
                className="p-0.5 hover:opacity-80 cursor-pointer shrink-0"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}

          {/* Web Citations */}
          {webSources.length > 0 && (
            <div
              data-testid="chat-web-sources"
              className="flex items-center flex-wrap gap-1.5 px-1"
            >
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mr-1">
                Web:
              </span>
              {webSources.map((src, idx) => (
                <a
                  key={`${src.url}-${idx}`}
                  href={src.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--bg-page)] border border-[var(--border-subtle)] text-[11px] text-[var(--accent-primary)] hover:bg-[var(--accent-subtle)] transition-colors"
                  title={src.snippet}
                >
                  <Globe className="w-3 h-3 shrink-0" />
                  <span className="truncate max-w-[160px]">{src.title}</span>
                  <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                </a>
              ))}
            </div>
          )}

          {/* Context Attachment Badges Bar */}
          {attachedFiles.length > 0 && (
            <div
              data-testid="composer-context-badges"
              className="flex items-center flex-wrap gap-1.5 px-1"
            >
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mr-1">
                Context:
              </span>
              {attachedFiles.map((file) => (
                <div
                  key={file.path}
                  data-testid={`context-badge-${file.path}`}
                  className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[var(--accent-subtle)] text-[var(--accent-text)] border border-[var(--accent-primary)]/20 text-[11px]"
                >
                  <FileText className="w-3 h-3 text-[var(--accent-primary)] shrink-0" />
                  <span className="truncate max-w-[140px] font-medium" title={file.path}>
                    {file.name}
                  </span>
                  <span className="text-[10px] opacity-75 font-mono">
                    ~{file.estimatedTokens}t
                  </span>
                  <button
                    type="button"
                    onClick={() => detachFile(file.path)}
                    aria-label={`Remove ${file.name} from context`}
                    title={`Detach ${file.name}`}
                    className="p-0.5 hover:bg-[var(--accent-primary)]/20 rounded-xs cursor-pointer"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Context Usage & Readability Bar */}
          {(() => {
            const barColor =
              contextMetrics.status === 'critical'
                ? 'bg-red-500'
                : contextMetrics.status === 'warning'
                  ? 'bg-amber-500'
                  : 'bg-emerald-500';
            const readabilityColor =
              contextMetrics.status === 'critical'
                ? 'text-red-500'
                : contextMetrics.status === 'warning'
                  ? 'text-amber-500'
                  : 'text-emerald-500';
            const coverageDetail =
              contextMetrics.fileCoverage.length > 0
                ? '\nFiles: ' +
                  contextMetrics.fileCoverage
                    .map((fc) => `${fc.name}: ${fc.coverage_percent}%`)
                    .join(', ')
                : '';
            const tooltip = `System: ~${contextMetrics.breakdown.systemTokens} tok | Attached: ~${contextMetrics.breakdown.attachedTokens} tok | Open Tabs: ~${contextMetrics.breakdown.workspaceTokens} tok | Chat History: ~${contextMetrics.breakdown.historyTokens} tok${coverageDetail}`;

            return (
              <div
                data-testid="chat-context-usage-bar"
                title={tooltip}
                className="flex flex-col gap-1 px-2.5 py-1.5 rounded-lg bg-[var(--bg-canvas)]/80 border border-[var(--border-subtle)] text-[11px]"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                    <Gauge className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
                    <span data-testid="chat-context-usage-percent" className="font-mono font-medium">
                      {contextMetrics.usagePercent}% context ({contextMetrics.usedTokens.toLocaleString()} /{' '}
                      {contextMetrics.contextWindow.toLocaleString()} tok)
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <span
                      data-testid="chat-context-readability"
                      className={`font-medium ${readabilityColor}`}
                    >
                      {!contextMetrics.truncated && contextMetrics.readablePercent === 100
                        ? '100% readable'
                        : `${contextMetrics.readablePercent}% direct fit • Smart excerpts`}
                    </span>
                    <button
                      type="button"
                      data-testid="chat-manage-context-btn"
                      onClick={() => setContextPopoverOpen(true)}
                      className="text-[10px] font-semibold text-[var(--accent-primary)] hover:underline cursor-pointer"
                    >
                      Manage
                    </button>
                  </div>
                </div>

                <div
                  role="progressbar"
                  aria-label="AI Chat context window usage"
                  aria-valuenow={contextMetrics.usagePercent}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  className="w-full h-1.5 rounded-full bg-[var(--border-subtle)] overflow-hidden"
                >
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                    style={{ width: `${Math.min(100, contextMetrics.usagePercent)}%` }}
                  />
                </div>
              </div>
            );
          })()}

          {/* Composer Input Box */}
          <div className="flex flex-col bg-[var(--bg-page)] border border-[var(--border-subtle)] focus-within:border-[var(--border-focus)] rounded-xl p-2 shadow-2xs transition">
            <textarea
              ref={textareaRef}
              rows={1}
              value={input}
              onChange={handleTextareaChange}
              onKeyDown={handleKeyDown}
              placeholder="Ask AI Workspace... (Enter to send, Shift+Enter for newline)"
              className="w-full bg-transparent border-0 outline-hidden resize-none text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)] max-h-[180px] leading-relaxed py-0.5"
              data-testid="chat-input"
            />

            <div className="flex items-center justify-between pt-2 mt-1 border-t border-[var(--border-subtle)]/50">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => importExternalFiles()}
                  data-testid="composer-attach-file-btn"
                  className="flex items-center gap-1 px-2 py-1 rounded-md text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-canvas)] transition-colors cursor-pointer"
                  title="Attach context file from disk"
                >
                  <Paperclip className="w-3.5 h-3.5" />
                  <span>Attach</span>
                </button>

                <button
                  type="button"
                  onClick={() => setAllowWebSearch((prev) => !prev)}
                  data-testid="composer-web-search-toggle"
                  className={`flex items-center gap-1 px-2 py-1 rounded-md text-xs border transition-colors cursor-pointer ${
                    allowWebSearch
                      ? 'bg-sky-500/15 text-sky-400 border-sky-500/40 font-medium'
                      : 'text-[var(--text-secondary)] border-transparent hover:text-[var(--text-primary)] hover:bg-[var(--bg-canvas)]'
                  }`}
                  title={
                    allowWebSearch
                      ? 'Online Web Search Enabled (click to disable)'
                      : 'Enable Online Web Search for factual queries'
                  }
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span>{allowWebSearch ? 'Web On' : 'Web Search'}</span>
                </button>

                <span className="text-[11px] text-[var(--text-muted)] hidden sm:inline">
                  Model: <strong className="font-medium text-[var(--text-secondary)]">{modelName}</strong>
                </span>
              </div>

              {isStreaming ? (
                <button
                  type="button"
                  onClick={handleAbort}
                  data-testid="stop-streaming-btn"
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--status-error)] hover:opacity-90 text-white text-xs font-medium transition cursor-pointer shrink-0"
                  title="Stop streaming"
                  aria-label="Stop streaming"
                >
                  <Square className="w-3 h-3 fill-current" />
                  <span>Stop</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleSend}
                  disabled={!input.trim()}
                  data-testid="send-message-btn"
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] disabled:opacity-40 text-white text-xs font-medium transition cursor-pointer shrink-0"
                  title="Send message"
                  aria-label="Send message"
                >
                  <span>Send</span>
                  <Send className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      <ContextPreviewDialog
        isOpen={isContextPreviewOpen}
        onClose={() => setIsContextPreviewOpen(false)}
      />
    </div>
  );
};
