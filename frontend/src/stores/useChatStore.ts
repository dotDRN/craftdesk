import { create } from 'zustand';
import { apiClient } from '../api/client';
import {
  compileContextFiles,
  estimateTokenCount,
  useContextStore,
  type AttachedContextFile,
} from './useContextStore';

export type ChatMode = 'auto' | 'brainstorm' | 'research' | 'plan' | 'ask';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: number;
}

export interface ChatConversation {
  id: string;
  title: string;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
}

const CHAT_STORAGE_PREFIX = 'writing-studio-conversations:';

function getChatStorageKey(projectId: string | null): string | null {
  const trimmed = projectId?.trim();
  return trimmed ? `${CHAT_STORAGE_PREFIX}${trimmed}` : null;
}

function generateId(prefix = 'chat'): string {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function deriveConversationTitle(content: string): string {
  const cleaned = content.replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'New Conversation';
  return cleaned.length > 42 ? `${cleaned.slice(0, 42).trim()}...` : cleaned;
}

function loadStoredConversations(projectId: string | null): {
  conversations: ChatConversation[];
  activeConversationId: string | null;
} {
  const key = getChatStorageKey(projectId);
  if (!key) {
    return { conversations: [], activeConversationId: null };
  }
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.conversations)) {
          return {
            conversations: parsed.conversations,
            activeConversationId: parsed.activeConversationId ?? null,
          };
        }
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return { conversations: [], activeConversationId: null };
}

function saveStoredConversations(
  projectId: string | null,
  conversations: ChatConversation[],
  activeConversationId: string | null,
): void {
  const key = getChatStorageKey(projectId);
  if (!key) return;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(
        key,
        JSON.stringify({ conversations, activeConversationId }),
      );
    }
  } catch {
    // Ignore storage write errors
  }
}

export interface ChatState {
  activeProjectId: string | null;
  messages: ChatMessage[];
  conversations: ChatConversation[];
  activeConversationId: string | null;
  isChatSidebarOpen: boolean;
  isStreaming: boolean;
  activeResponse: string;
  isChatPanelOpen: boolean;
  activeRightTab: 'chat' | 'context';
  error: string | null;
  chatMode: ChatMode;
  isTemporaryChat: boolean;
  threadAttachments: AttachedContextFile[];

  switchProject: (projectId: string | null) => Promise<void>;

  addMessage: (msg: { role: 'user' | 'assistant' | 'system'; content: string }) => ChatMessage;
  appendStreamToken: (token: string) => void;
  finishStream: () => void;
  clearMessages: () => void;
  abortStream: () => void;
  toggleChatPanel: () => void;
  setChatPanelOpen: (isOpen: boolean) => void;
  setActiveRightTab: (tab: 'chat' | 'context') => void;
  setError: (error: string | null) => void;
  setStreaming: (isStreaming: boolean) => void;
  setChatMode: (mode: ChatMode) => void;
  toggleTemporaryChat: (force?: boolean) => void;
  attachThreadFile: (path: string, name: string, content: string) => void;
  detachThreadFile: (path: string) => void;
  promoteThreadFileToPin: (path: string) => void;
  getCompiledThreadContext: (maxTokens?: number) => string;

  // Multi-conversation actions
  createNewConversation: (title?: string) => string;
  selectConversation: (id: string) => void;
  deleteConversation: (id: string) => void;
  renameConversation: (id: string, title: string) => void;
  toggleChatSidebar: () => void;
  setChatSidebarOpen: (isOpen: boolean) => void;
  recordInteractionTurn: (
    userPrompt: string,
    assistantReply: string,
    serverConversationId?: string,
  ) => void;
  syncActiveConversationId: (serverConversationId: string) => void;
}

export const useChatStore = create<ChatState>((set, get) => ({
  activeProjectId: null,
  messages: [],
  conversations: [],
  activeConversationId: null,
  isChatSidebarOpen: true,
  isStreaming: false,
  activeResponse: '',
  isChatPanelOpen: true,
  activeRightTab: 'chat',
  error: null,
  chatMode: 'auto',
  isTemporaryChat: false,
  threadAttachments: [],

  switchProject: async (projectId) => {
    const cleanId = projectId?.trim() || null;
    if (!cleanId) {
      set({
        activeProjectId: null,
        messages: [],
        conversations: [],
        activeConversationId: null,
        activeResponse: '',
        isStreaming: false,
        isTemporaryChat: false,
        threadAttachments: [],
        error: null,
      });
      return;
    }

    const stored = loadStoredConversations(cleanId);
    const activeConv =
      stored.conversations.find((c) => c.id === stored.activeConversationId) ||
      stored.conversations[0] ||
      null;

    set({
      activeProjectId: cleanId,
      conversations: stored.conversations,
      activeConversationId: activeConv ? activeConv.id : null,
      messages: activeConv ? activeConv.messages : [],
      activeResponse: '',
      isStreaming: false,
      isTemporaryChat: false,
      threadAttachments: [],
      error: null,
    });

    if (import.meta.env.MODE === 'test') {
      return;
    }

    try {
      const listRes = (await apiClient.get(
        `/conversations?project_id=${encodeURIComponent(cleanId)}`,
      )) as {
        conversations?: Array<{
          id: string;
          title: string;
          created_at: number;
          updated_at: number;
        }>;
      };
      if (get().activeProjectId !== cleanId) return;

      const serverConvs = listRes?.conversations || [];
      if (serverConvs.length === 0) return;

      const currentById = new Map(get().conversations.map((c) => [c.id, c]));
      const merged: ChatConversation[] = serverConvs.map((sc) => {
        const local = currentById.get(sc.id);
        return {
          id: sc.id,
          title: sc.title || local?.title || 'New Conversation',
          messages: local?.messages || [],
          createdAt: sc.created_at || local?.createdAt || Date.now(),
          updatedAt: sc.updated_at || local?.updatedAt || Date.now(),
        };
      });

      const targetActiveId =
        merged.find((c) => c.id === get().activeConversationId)?.id ||
        merged[0]?.id ||
        null;

      let activeMessages: ChatMessage[] =
        merged.find((c) => c.id === targetActiveId)?.messages || [];

      if (targetActiveId && activeMessages.length === 0) {
        try {
          const msgRes = (await apiClient.get(
            `/conversations/${encodeURIComponent(targetActiveId)}/messages?project_id=${encodeURIComponent(cleanId)}`,
          )) as {
            messages?: Array<{
              id: string;
              role: 'user' | 'assistant' | 'system';
              content: string;
              created_at: number;
            }>;
          };
          if (get().activeProjectId !== cleanId) return;
          activeMessages = (msgRes?.messages || []).map((m) => ({
            id: m.id,
            role: m.role,
            content: m.content,
            timestamp: m.created_at || Date.now(),
          }));
          const idx = merged.findIndex((c) => c.id === targetActiveId);
          if (idx >= 0) {
            merged[idx] = { ...merged[idx], messages: activeMessages };
          }
        } catch {
          // Keep cached messages on network failure
        }
      }

      if (get().activeProjectId !== cleanId) return;
      saveStoredConversations(cleanId, merged, targetActiveId);
      set({
        conversations: merged,
        activeConversationId: targetActiveId,
        messages: activeMessages,
      });
    } catch {
      // Offline / backend still starting: keep project-scoped localStorage cache
    }
  },

  addMessage: (msg) => {
    const id = generateId('chat');
    const now = Date.now();
    const newMessage: ChatMessage = {
      id,
      role: msg.role,
      content: msg.content,
      timestamp: now,
    };

    set((state) => {
      const nextMessages = [...state.messages, newMessage];
      if (state.isTemporaryChat) {
        return {
          messages: nextMessages,
          error: null,
        };
      }

      let nextActiveId = state.activeConversationId;
      let nextConversations = [...state.conversations];

      const existingIdx = nextConversations.findIndex((c) => c.id === nextActiveId);
      if (existingIdx >= 0) {
        const currentConv = nextConversations[existingIdx];
        const nextTitle =
          currentConv.title === 'New Conversation' && msg.role === 'user'
            ? deriveConversationTitle(msg.content)
            : currentConv.title;
        const updatedConv: ChatConversation = {
          ...currentConv,
          title: nextTitle,
          messages: nextMessages,
          updatedAt: now,
        };
        nextConversations.splice(existingIdx, 1);
        nextConversations = [updatedConv, ...nextConversations];
      } else {
        const newConvId = generateId('conv');
        nextActiveId = newConvId;
        const newConv: ChatConversation = {
          id: newConvId,
          title: msg.role === 'user' ? deriveConversationTitle(msg.content) : 'New Conversation',
          messages: nextMessages,
          createdAt: now,
          updatedAt: now,
        };
        nextConversations = [newConv, ...nextConversations];
      }

      saveStoredConversations(state.activeProjectId, nextConversations, nextActiveId);

      return {
        messages: nextMessages,
        conversations: nextConversations,
        activeConversationId: nextActiveId,
        error: null,
      };
    });

    return newMessage;
  },

  appendStreamToken: (token) => {
    set((state) => ({
      activeResponse: state.activeResponse + token,
      isStreaming: true,
    }));
  },

  finishStream: () => {
    const { activeResponse } = get();
    if (activeResponse.trim()) {
      const id = generateId('chat');
      const now = Date.now();
      const assistantMsg: ChatMessage = {
        id,
        role: 'assistant',
        content: activeResponse,
        timestamp: now,
      };

      set((state) => {
        const nextMessages = [...state.messages, assistantMsg];
        if (state.isTemporaryChat) {
          return {
            messages: nextMessages,
            activeResponse: '',
            isStreaming: false,
          };
        }

        let nextConversations = [...state.conversations];
        let nextActiveId = state.activeConversationId;

        const existingIdx = nextConversations.findIndex((c) => c.id === nextActiveId);
        if (existingIdx >= 0) {
          const updatedConv: ChatConversation = {
            ...nextConversations[existingIdx],
            messages: nextMessages,
            updatedAt: now,
          };
          nextConversations.splice(existingIdx, 1);
          nextConversations = [updatedConv, ...nextConversations];
        } else {
          const newConvId = generateId('conv');
          nextActiveId = newConvId;
          nextConversations = [
            {
              id: newConvId,
              title: 'New Conversation',
              messages: nextMessages,
              createdAt: now,
              updatedAt: now,
            },
            ...nextConversations,
          ];
        }

        saveStoredConversations(state.activeProjectId, nextConversations, nextActiveId);

        return {
          messages: nextMessages,
          conversations: nextConversations,
          activeConversationId: nextActiveId,
          activeResponse: '',
          isStreaming: false,
        };
      });
    } else {
      set({ isStreaming: false, activeResponse: '' });
    }
  },

  abortStream: () => {
    const { activeResponse } = get();
    if (activeResponse.trim()) {
      const id = generateId('chat');
      const now = Date.now();
      const assistantMsg: ChatMessage = {
        id,
        role: 'assistant',
        content: activeResponse,
        timestamp: now,
      };

      set((state) => {
        const nextMessages = [...state.messages, assistantMsg];
        if (state.isTemporaryChat) {
          return {
            messages: nextMessages,
            activeResponse: '',
            isStreaming: false,
          };
        }

        let nextConversations = [...state.conversations];
        let nextActiveId = state.activeConversationId;

        const existingIdx = nextConversations.findIndex((c) => c.id === nextActiveId);
        if (existingIdx >= 0) {
          const updatedConv: ChatConversation = {
            ...nextConversations[existingIdx],
            messages: nextMessages,
            updatedAt: now,
          };
          nextConversations.splice(existingIdx, 1);
          nextConversations = [updatedConv, ...nextConversations];
        } else {
          const newConvId = generateId('conv');
          nextActiveId = newConvId;
          nextConversations = [
            {
              id: newConvId,
              title: 'New Conversation',
              messages: nextMessages,
              createdAt: now,
              updatedAt: now,
            },
            ...nextConversations,
          ];
        }

        saveStoredConversations(state.activeProjectId, nextConversations, nextActiveId);

        return {
          messages: nextMessages,
          conversations: nextConversations,
          activeConversationId: nextActiveId,
          activeResponse: '',
          isStreaming: false,
        };
      });
    } else {
      set({ isStreaming: false, activeResponse: '' });
    }
  },

  clearMessages: () => {
    const prevActiveId = get().activeConversationId;
    const activeProjectId = get().activeProjectId;
    const wasTemp = get().isTemporaryChat;
    set((state) => {
      if (state.isTemporaryChat) {
        return {
          messages: [],
          activeResponse: '',
          error: null,
          isStreaming: false,
          threadAttachments: [],
        };
      }
      const nextConversations = state.conversations.map((c) =>
        c.id === state.activeConversationId ? { ...c, messages: [], updatedAt: Date.now() } : c,
      );
      saveStoredConversations(state.activeProjectId, nextConversations, state.activeConversationId);
      return {
        messages: [],
        conversations: nextConversations,
        activeResponse: '',
        error: null,
        isStreaming: false,
        threadAttachments: [],
      };
    });

    if (prevActiveId && !wasTemp && import.meta.env.MODE !== 'test') {
      const qs = activeProjectId ? `?project_id=${encodeURIComponent(activeProjectId)}` : '';
      apiClient.delete(`/conversations/${encodeURIComponent(prevActiveId)}/messages${qs}`).catch(() => {});
    }
  },

  createNewConversation: (title = 'New Conversation') => {
    const id = generateId('conv');
    const now = Date.now();
    const newConv: ChatConversation = {
      id,
      title,
      messages: [],
      createdAt: now,
      updatedAt: now,
    };

    set((state) => {
      const nextConversations = [newConv, ...state.conversations];
      saveStoredConversations(state.activeProjectId, nextConversations, id);
      return {
        conversations: nextConversations,
        activeConversationId: id,
        messages: [],
        activeResponse: '',
        error: null,
        isStreaming: false,
        isTemporaryChat: false,
        threadAttachments: [],
      };
    });

    return id;
  },

  selectConversation: (id) => {
    const projectId = get().activeProjectId;
    const targetBefore = get().conversations.find((c) => c.id === id);
    set((state) => {
      const target = state.conversations.find((c) => c.id === id);
      if (!target) return state;
      saveStoredConversations(state.activeProjectId, state.conversations, id);
      return {
        activeConversationId: id,
        messages: target.messages,
        activeResponse: '',
        error: null,
        isStreaming: false,
        isTemporaryChat: false,
        threadAttachments: [],
      };
    });

    if (
      targetBefore &&
      targetBefore.messages.length === 0 &&
      projectId &&
      import.meta.env.MODE !== 'test'
    ) {
      apiClient
        .get(
          `/conversations/${encodeURIComponent(id)}/messages?project_id=${encodeURIComponent(projectId)}`,
        )
        .then((res: any) => {
          if (get().activeProjectId !== projectId || get().activeConversationId !== id) {
            return;
          }
          const fetched: ChatMessage[] = (res?.messages || []).map((m: any) => ({
            id: m.id,
            role: m.role,
            content: m.content,
            timestamp: m.created_at || Date.now(),
          }));
          if (fetched.length === 0) return;
          set((state) => {
            const nextConversations = state.conversations.map((c) =>
              c.id === id ? { ...c, messages: fetched } : c,
            );
            saveStoredConversations(state.activeProjectId, nextConversations, id);
            return {
              conversations: nextConversations,
              messages: state.activeConversationId === id ? fetched : state.messages,
            };
          });
        })
        .catch(() => {});
    }
  },

  deleteConversation: (id) => {
    const activeProjectId = get().activeProjectId;
    set((state) => {
      const nextConversations = state.conversations.filter((c) => c.id !== id);
      if (state.activeConversationId === id) {
        const nextActive = nextConversations[0] || null;
        const nextActiveId = nextActive ? nextActive.id : null;
        saveStoredConversations(state.activeProjectId, nextConversations, nextActiveId);
        return {
          conversations: nextConversations,
          activeConversationId: nextActiveId,
          messages: nextActive ? nextActive.messages : [],
          activeResponse: '',
          error: null,
          isStreaming: false,
        };
      }
      saveStoredConversations(state.activeProjectId, nextConversations, state.activeConversationId);
      return {
        conversations: nextConversations,
      };
    });

    if (id && import.meta.env.MODE !== 'test') {
      const qs = activeProjectId ? `?project_id=${encodeURIComponent(activeProjectId)}` : '';
      apiClient.delete(`/conversations/${encodeURIComponent(id)}${qs}`).catch(() => {});
    }
  },

  renameConversation: (id, title) => {
    const trimmed = title.trim();
    if (!trimmed) return;
    const activeProjectId = get().activeProjectId;
    const isTemp = get().isTemporaryChat;
    set((state) => {
      const nextConversations = state.conversations.map((c) =>
        c.id === id ? { ...c, title: trimmed, updatedAt: Date.now() } : c,
      );
      if (!state.isTemporaryChat) {
        saveStoredConversations(state.activeProjectId, nextConversations, state.activeConversationId);
      }
      return { conversations: nextConversations };
    });
    if (id && !isTemp && import.meta.env.MODE !== 'test') {
      apiClient
        .patch(`/conversations/${encodeURIComponent(id)}`, {
          title: trimmed,
          project_id: activeProjectId,
        })
        .catch(() => {});
    }
  },

  setChatMode: (mode) => {
    set({ chatMode: mode });
  },

  toggleTemporaryChat: (force) => {
    set((state) => {
      const nextTemp = force !== undefined ? force : !state.isTemporaryChat;
      if (nextTemp === state.isTemporaryChat) return state;
      if (nextTemp) {
        return {
          isTemporaryChat: true,
          messages: [],
          activeResponse: '',
          error: null,
          isStreaming: false,
          threadAttachments: [],
        };
      }
      const restored =
        state.conversations.find((c) => c.id === state.activeConversationId) ||
        state.conversations[0] ||
        null;
      return {
        isTemporaryChat: false,
        messages: restored ? restored.messages : [],
        activeResponse: '',
        error: null,
        isStreaming: false,
        threadAttachments: [],
      };
    });
  },

  attachThreadFile: (path, name, content) => {
    if (!content.trim()) return;
    const file: AttachedContextFile = {
      path,
      name,
      content,
      charCount: content.length,
      estimatedTokens: estimateTokenCount(content),
      scope: 'temporary',
    };
    set((state) => ({
      threadAttachments: [
        ...state.threadAttachments.filter((f) => f.path !== path),
        file,
      ],
    }));
  },

  detachThreadFile: (path) => {
    set((state) => ({
      threadAttachments: state.threadAttachments.filter((f) => f.path !== path),
    }));
  },

  promoteThreadFileToPin: (path) => {
    const target = get().threadAttachments.find((f) => f.path === path);
    if (!target) return;
    useContextStore
      .getState()
      .attachFile(target.path, target.name, target.content, 'permanent');
    set((state) => ({
      threadAttachments: state.threadAttachments.filter((f) => f.path !== path),
    }));
  },

  getCompiledThreadContext: (maxTokens = 8000) => {
    return compileContextFiles(get().threadAttachments, maxTokens);
  },

  toggleChatSidebar: () => {
    set((state) => ({ isChatSidebarOpen: !state.isChatSidebarOpen }));
  },

  setChatSidebarOpen: (isOpen) => {
    set({ isChatSidebarOpen: isOpen });
  },

  toggleChatPanel: () => {
    set((state) => ({ isChatPanelOpen: !state.isChatPanelOpen }));
  },

  setChatPanelOpen: (isOpen: boolean) => {
    set({ isChatPanelOpen: isOpen });
  },

  setActiveRightTab: (tab: 'chat' | 'context') => {
    set({ activeRightTab: tab });
  },

  setError: (error: string | null) => {
    set((state) => {
      if (error && state.activeResponse.trim()) {
        const id = generateId('chat');
        const now = Date.now();
        const assistantMsg: ChatMessage = {
          id,
          role: 'assistant',
          content: state.activeResponse,
          timestamp: now,
        };
        const nextMessages = [...state.messages, assistantMsg];
        if (state.isTemporaryChat) {
          return {
            messages: nextMessages,
            activeResponse: '',
            error,
            isStreaming: false,
          };
        }
        let nextConversations = [...state.conversations];
        let nextActiveId = state.activeConversationId;

        const existingIdx = nextConversations.findIndex((c) => c.id === nextActiveId);
        if (existingIdx >= 0) {
          const updatedConv: ChatConversation = {
            ...nextConversations[existingIdx],
            messages: nextMessages,
            updatedAt: now,
          };
          nextConversations.splice(existingIdx, 1);
          nextConversations = [updatedConv, ...nextConversations];
        } else {
          const newConvId = generateId('conv');
          nextActiveId = newConvId;
          nextConversations = [
            {
              id: newConvId,
              title: 'New Conversation',
              messages: nextMessages,
              createdAt: now,
              updatedAt: now,
            },
            ...nextConversations,
          ];
        }

        saveStoredConversations(state.activeProjectId, nextConversations, nextActiveId);

        return {
          messages: nextMessages,
          conversations: nextConversations,
          activeConversationId: nextActiveId,
          activeResponse: '',
          error,
          isStreaming: false,
        };
      }

      return {
        error,
        activeResponse: error ? '' : state.activeResponse,
        isStreaming: error ? false : state.isStreaming,
      };
    });
  },

  setStreaming: (isStreaming: boolean) => {
    set({ isStreaming });
  },

  recordInteractionTurn: (userPrompt, assistantReply, serverConversationId) => {
    const trimmedPrompt = userPrompt.trim();
    const trimmedReply = assistantReply.trim();
    if (!trimmedPrompt && !trimmedReply) return;

    const now = Date.now();
    const newTurnMessages: ChatMessage[] = [];
    if (trimmedPrompt) {
      newTurnMessages.push({
        id: generateId('chat'),
        role: 'user',
        content: trimmedPrompt,
        timestamp: now,
      });
    }
    if (trimmedReply) {
      newTurnMessages.push({
        id: generateId('chat'),
        role: 'assistant',
        content: trimmedReply,
        timestamp: now + 1,
      });
    }

    set((state) => {
      let targetConvId = serverConversationId || state.activeConversationId;
      let nextConversations = [...state.conversations];

      let existingIdx = targetConvId
        ? nextConversations.findIndex((c) => c.id === targetConvId)
        : -1;
      if (existingIdx < 0 && state.activeConversationId) {
        existingIdx = nextConversations.findIndex((c) => c.id === state.activeConversationId);
      }

      if (existingIdx >= 0) {
        const currentConv = nextConversations[existingIdx];
        const finalId = serverConversationId || currentConv.id;
        const nextTitle =
          currentConv.title === 'New Conversation' && trimmedPrompt
            ? deriveConversationTitle(trimmedPrompt)
            : currentConv.title;
        const nextMessages = [...currentConv.messages, ...newTurnMessages];
        const updatedConv: ChatConversation = {
          ...currentConv,
          id: finalId,
          title: nextTitle,
          messages: nextMessages,
          updatedAt: now,
        };
        nextConversations.splice(existingIdx, 1);
        nextConversations = [updatedConv, ...nextConversations];
        saveStoredConversations(state.activeProjectId, nextConversations, finalId);
        return {
          conversations: nextConversations,
          activeConversationId: finalId,
          messages: nextMessages,
        };
      }

      const newConvId = serverConversationId || generateId('conv');
      const newConv: ChatConversation = {
        id: newConvId,
        title: trimmedPrompt ? deriveConversationTitle(trimmedPrompt) : 'New Conversation',
        messages: newTurnMessages,
        createdAt: now,
        updatedAt: now,
      };
      nextConversations = [newConv, ...nextConversations];
      saveStoredConversations(state.activeProjectId, nextConversations, newConvId);
      return {
        conversations: nextConversations,
        activeConversationId: newConvId,
        messages: newTurnMessages,
      };
    });
  },

  syncActiveConversationId: (serverConversationId) => {
    const trimmed = serverConversationId?.trim();
    if (!trimmed) return;

    set((state) => {
      if (state.activeConversationId === trimmed) return state;
      const existingIdx = state.conversations.findIndex(
        (c) => c.id === state.activeConversationId,
      );
      if (existingIdx < 0) return state;

      // Avoid duplicate ID collision if serverConversationId already exists in another entry
      if (state.conversations.some((c, idx) => idx !== existingIdx && c.id === trimmed)) {
        return state;
      }

      const nextConversations = state.conversations.map((c, idx) =>
        idx === existingIdx ? { ...c, id: trimmed } : c,
      );
      saveStoredConversations(state.activeProjectId, nextConversations, trimmed);
      return {
        conversations: nextConversations,
        activeConversationId: trimmed,
      };
    });
  },
}));
