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
  RotateCcw,
  Globe,
  ExternalLink,
  EyeOff,
  Pin,
} from 'lucide-react';
import { marked } from 'marked';
import { useChatStore, type ChatMode } from '../../stores/useChatStore';
import { useContextStore } from '../../stores/useContextStore';
import { formatResetCountdown, useProviderStore } from '../../stores/useProviderStore';
import { ModelPickerPopover } from '../ai/ModelPickerPopover';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore';
import { useUIStore } from '../../stores/useUIStore';
import { workspaceIndexSync } from '../../core/filesystem/WorkspaceIndexSync';
import { buildWorkspaceContext } from '../../core/context/buildWorkspaceContext';
import { computeChatContextUsage } from '../../core/context/chatContextUsage';
import { aiClient, type ContextUsagePayload, type WebSourceItem } from '../../api/aiClient';
import { ContextPreviewDialog } from '../context/ContextPreviewDialog';
import { ChatMessageItem } from './ChatMessageItem';
import { ContextUsagePopover } from './ContextUsagePopover';

export const ChatContainer: React.FC = () => {
  const {
    messages,
    conversations,
    activeConversationId,
    isChatSidebarOpen,
    isStreaming,
    activeResponse,
    error,
    chatMode,
    isTemporaryChat,
    threadAttachments,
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
    setChatMode,
    toggleTemporaryChat,
    attachThreadFile,
    detachThreadFile,
    promoteThreadFileToPin,
  } = useChatStore();

  const attachedFiles = useContextStore((s) => s.attachedFiles);
  const contextError = useContextStore((s) => s.error);
  const clearContextError = useContextStore((s) => s.clearError);
  const detachFile = useContextStore((s) => s.detachFile);
  const importExternalFiles = useContextStore((s) => s.importExternalFiles);

  const openTabs = useWorkspaceStore((s) => s.openTabs);
  const activeTabPath = useWorkspaceStore((s) => s.activeTabPath);
  const setContextPopoverOpen = useUIStore((s) => s.setContextPopoverOpen);
  const setActiveDestination = useUIStore((s) => s.setActiveDestination);

  const providers = useProviderStore((s) => s.providers);
  const hasAnyAvailableModel = useProviderStore((s) => s.hasAnyAvailableModel);
  const earliestResetAt = useProviderStore((s) => s.earliestResetAt);
  const earliestResetModel = useProviderStore((s) => s.earliestResetModel);
  const resolveSurfaceModel = useProviderStore((s) => s.resolveSurfaceModel);
  const chatSelection = useProviderStore((s) => s.chatSelection);
  const routingPrefs = useProviderStore((s) => s.routingPrefs);
  const quotaStatuses = useProviderStore((s) => s.quotaStatuses);

  const [input, setInput] = useState('');
  const [allowWebSearch, setAllowWebSearch] = useState(false);
  const [isContextPreviewOpen, setIsContextPreviewOpen] = useState(false);
  const [webSources, setWebSources] = useState<WebSourceItem[]>([]);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [switchedNotice, setSwitchedNotice] = useState<string | null>(null);
  const [serverContextUsage, setServerContextUsage] = useState<ContextUsagePayload | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const chatModelOpt = useMemo(
    () => resolveSurfaceModel('chat'),
    [providers, quotaStatuses, chatSelection, routingPrefs, resolveSurfaceModel],
  );
  const activeConversation = conversations.find((c) => c.id === activeConversationId);
  const isRememberCommand = /^(?:remember|save\s+(?:to\s+)?canon|canon|rule)\b/i.test(
    input.trim(),
  );
  const allModelsExhausted = providers.length > 0 && !hasAnyAvailableModel;
  const isAiLocked = allModelsExhausted && !isRememberCommand;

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

  const combinedMeterAttachments = useMemo(
    () => [...attachedFiles, ...threadAttachments],
    [attachedFiles, threadAttachments],
  );

  const contextMetrics = useMemo(
    () =>
      computeChatContextUsage({
        attachedFiles: combinedMeterAttachments,
        openTabs,
        activeTabPath,
        messages,
        draftInput: input,
        serverUsage: serverContextUsage,
        providerContextWindow: chatModelOpt?.contextWindow,
      }),
    [
      combinedMeterAttachments,
      openTabs,
      activeTabPath,
      messages,
      input,
      serverContextUsage,
      chatModelOpt?.contextWindow,
    ],
  );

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
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 180)}px`;
    }
  };

  const streamCurrentMessages = async () => {
    setStreaming(true);
    setError(null);
    setWebSources([]);
    setStatusMessage(null);
    setSwitchedNotice(null);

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
    const threadTempCtx = currentChatState.getCompiledThreadContext();
    const combinedTempCtx = [wsCtx.temporaryContext, threadTempCtx]
      .filter((s) => s && s.trim().length > 0)
      .join('\n\n');
    const activeProjectId = workspaceIndexSync.getCurrentProjectId();

    const isStaleOrAborted = () =>
      controller.signal.aborted || abortControllerRef.current !== controller;

    const resolvedChatModel = useProviderStore.getState().resolveSurfaceModel('chat');

    try {
      await aiClient.streamChat(
        {
          messages: chatPayloadMessages,
          context: wsCtx.combinedExplicitContext || undefined,
          ...(resolvedChatModel
            ? { provider_id: resolvedChatModel.provider.id, model: resolvedChatModel.model }
            : {}),
          ...(combinedTempCtx ? { temporary_context: combinedTempCtx } : {}),
          ...(activeProjectId ? { project_id: activeProjectId } : {}),
          ...(!currentChatState.isTemporaryChat && currentConvId
            ? { conversation_id: currentConvId }
            : {}),
          ...(wsCtx.activeTabPath ? { active_doc_path: wsCtx.activeTabPath } : {}),
          ...(wsCtx.activeDocumentExcerpt
            ? { active_document_excerpt: wsCtx.activeDocumentExcerpt }
            : {}),
          ...(allowWebSearch ? { allow_web_search: true } : {}),
          chat_mode: currentChatState.chatMode,
          ...(currentChatState.isTemporaryChat ? { is_temporary: true } : {}),
          include_context_usage: true,
        },
        {
          onStart: () => {},
          onStatus: (statusPayload) => {
            if (isStaleOrAborted()) return;
            setStatusMessage(statusPayload.message || null);
          },
          onModelSwitched: (sw) => {
            if (isStaleOrAborted()) return;
            setSwitchedNotice(`Switched to ${sw.to_model} (${sw.reason})`);
          },
          onQuotaUpdate: (q) => {
            useProviderStore.getState().applyQuotaUpdate(q);
          },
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
            setStatusMessage(null);
            appendStreamToken(token);
          },
          onDone: (_fullText, meta) => {
            if (isStaleOrAborted()) return;
            setStatusMessage(null);
            finishStream();
            if (meta?.conversation_id && !useChatStore.getState().isTemporaryChat) {
              useChatStore.getState().syncActiveConversationId(meta.conversation_id);
            }
            abortControllerRef.current = null;
          },
          onError: (err) => {
            if (isStaleOrAborted()) return;
            setStatusMessage(null);
            setError(err.message);
            abortControllerRef.current = null;
          },
          onAbort: () => {
            setStatusMessage(null);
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
    if (!trimmed || isStreaming || isAiLocked) return;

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
          <span className="text-xs text-[var(--text-secondary)] ml-1">
            {statusMessage || 'Thinking...'}
          </span>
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
            [&>pre]:bg-[var(--bg-code)] [&>pre]:text-[var(--text-code)] [&>pre]:p-3.5 [&>pre]:rounded-lg [&>pre]:text-xs [&>pre]:font-mono [&>pre]:overflow-x-auto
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

          {/* Model Badge / Picker (Independent for AI Chat) */}
          <ModelPickerPopover surface="chat" />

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
              {combinedMeterAttachments.length}{' '}
              {combinedMeterAttachments.length === 1 ? 'file' : 'files'}
            </span>
          </button>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => toggleTemporaryChat()}
            data-testid="toggle-temp-chat-btn"
            className={`flex items-center gap-1 px-2 py-1 rounded-md text-xs border transition-colors cursor-pointer ${
              isTemporaryChat
                ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)] border-[var(--accent-primary)]/40 font-medium'
                : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--accent-subtle)]'
            }`}
            title={
              isTemporaryChat
                ? 'Temporary Chat active (nothing saved to history)'
                : 'Start a temporary off-the-record chat'
            }
            aria-label="Toggle Temporary Chat"
          >
            <EyeOff className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{isTemporaryChat ? 'Temp On' : 'Temp'}</span>
          </button>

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

      {/* Temporary Chat Banner */}
      {isTemporaryChat && (
        <div
          data-testid="temporary-chat-banner"
          className="px-4 py-1.5 bg-[var(--accent-subtle)]/70 border-b border-[var(--accent-primary)]/20 text-[11px] text-[var(--accent-text)] flex items-center justify-between"
        >
          <span className="flex items-center gap-1.5 font-medium">
            <EyeOff className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
            Temporary Chat: turns stay out of saved thread history and cross-chat memory.
          </span>
          <button
            type="button"
            onClick={() => toggleTemporaryChat(false)}
            className="text-[10px] underline hover:opacity-80 cursor-pointer"
          >
            Exit Temp Chat
          </button>
        </div>
      )}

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
          {allModelsExhausted && (
            <div
              role="status"
              data-testid="chat-exhausted-banner"
              className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-600 dark:text-amber-400 text-xs"
            >
              <div className="flex items-center gap-2 min-w-0">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  All AI models reached their limit
                  {earliestResetAt
                    ? ` · ${earliestResetModel || 'Next model'} resets in ${formatResetCountdown(earliestResetAt)}`
                    : ''}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setActiveDestination('settings')}
                className="px-2.5 py-0.5 rounded bg-[var(--bg-surface)] border border-amber-500/40 text-[11px] font-medium hover:opacity-90 cursor-pointer shrink-0"
              >
                Manage Providers
              </button>
            </div>
          )}

          {switchedNotice && (
            <div
              role="status"
              data-testid="chat-switched-notice"
              className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-[var(--accent-subtle)] border border-[var(--accent-primary)]/30 text-[var(--accent-text)] text-xs"
            >
              <span className="truncate">{switchedNotice}</span>
              <button
                type="button"
                onClick={() => setSwitchedNotice(null)}
                aria-label="Dismiss model switch notice"
                className="p-0.5 hover:opacity-80 cursor-pointer shrink-0"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}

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
          {(attachedFiles.length > 0 || threadAttachments.length > 0) && (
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
              {threadAttachments.map((file) => (
                <div
                  key={`thread-${file.path}`}
                  data-testid={`thread-context-badge-${file.path}`}
                  className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-[var(--bg-canvas)] text-[var(--text-primary)] border border-[var(--border-subtle)] text-[11px]"
                >
                  <FileText className="w-3 h-3 text-[var(--text-secondary)] shrink-0" />
                  <span className="truncate max-w-[140px] font-medium" title={`${file.path} (This thread only)`}>
                    {file.name}
                  </span>
                  <span className="text-[10px] text-[var(--text-muted)] font-mono">
                    ~{file.estimatedTokens}t
                  </span>
                  <button
                    type="button"
                    onClick={() => promoteThreadFileToPin(file.path)}
                    data-testid={`promote-thread-file-${file.path}`}
                    aria-label={`Pin ${file.name} to project`}
                    title="Pin permanently to project context"
                    className="p-0.5 text-[var(--text-muted)] hover:text-[var(--accent-primary)] rounded-xs cursor-pointer"
                  >
                    <Pin className="w-2.5 h-2.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => detachThreadFile(file.path)}
                    aria-label={`Remove ${file.name} from thread`}
                    title={`Detach ${file.name}`}
                    className="p-0.5 hover:bg-[var(--accent-subtle)] rounded-xs cursor-pointer"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Composer Input Box */}
          <div className="flex flex-col bg-[var(--bg-page)] border border-[var(--border-subtle)] focus-within:border-[var(--border-focus)] rounded-xl p-2 shadow-2xs transition">
            <textarea
              ref={textareaRef}
              rows={1}
              value={input}
              onChange={handleTextareaChange}
              onKeyDown={handleKeyDown}
              placeholder={
                isTemporaryChat
                  ? 'Ask Temporary Chat... (not saved to history)'
                  : 'Ask AI Workspace... (Enter to send, Shift+Enter for newline)'
              }
              className="w-full bg-transparent border-0 outline-hidden resize-none text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)] max-h-[180px] leading-relaxed py-0.5"
              data-testid="chat-input"
            />

            <div className="flex items-center justify-between pt-2 mt-1 border-t border-[var(--border-subtle)]/50 gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 flex-wrap">
                {/* Assistant Mode Pills */}
                <div className="flex items-center rounded-md bg-[var(--bg-canvas)] border border-[var(--border-subtle)] p-0.5">
                  {(
                    [
                      { id: 'auto', label: 'Auto' },
                      { id: 'brainstorm', label: 'Brainstorm' },
                      { id: 'research', label: 'Research' },
                      { id: 'plan', label: 'Plan' },
                    ] as Array<{ id: ChatMode; label: string }>
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      data-testid={`chat-mode-${m.id}`}
                      onClick={() => setChatMode(m.id)}
                      className={`px-2 py-0.5 rounded text-[11px] transition-colors cursor-pointer ${
                        chatMode === m.id
                          ? 'bg-[var(--accent-primary)] text-white font-medium'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => importExternalFiles({ onAttach: attachThreadFile })}
                  data-testid="composer-attach-file-btn"
                  className="flex items-center gap-1 px-2 py-1 rounded-md text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-canvas)] transition-colors cursor-pointer"
                  title="Attach temporary file for this chat thread"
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
                      ? 'bg-[var(--accent-subtle)] text-[var(--accent-text)] border-[var(--accent-primary)]/40 font-medium'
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
              </div>

              <div className="flex items-center gap-2">
                <ContextUsagePopover
                  metrics={contextMetrics}
                  attachedFiles={combinedMeterAttachments}
                  onDetachFile={(path) => {
                    detachThreadFile(path);
                    detachFile(path);
                  }}
                  onInspectContext={() => setIsContextPreviewOpen(true)}
                  onManageContext={() => setContextPopoverOpen(true)}
                />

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
                    disabled={!input.trim() || isAiLocked}
                    data-testid="send-message-btn"
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-hover)] disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-medium transition cursor-pointer shrink-0"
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
      </div>

      <ContextPreviewDialog
        isOpen={isContextPreviewOpen}
        onClose={() => setIsContextPreviewOpen(false)}
      />
    </div>
  );
};
