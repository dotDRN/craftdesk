import { create } from 'zustand';
import { apiClient } from '../api/client';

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

const CHAT_STORAGE_KEY = 'writing-studio-conversations';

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

function loadStoredConversations(): {
  conversations: ChatConversation[];
  activeConversationId: string | null;
} {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(CHAT_STORAGE_KEY);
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
  conversations: ChatConversation[],
  activeConversationId: string | null,
): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(
        CHAT_STORAGE_KEY,
        JSON.stringify({ conversations, activeConversationId }),
      );
    }
  } catch {
    // Ignore storage write errors
  }
}

export interface ChatState {
  messages: ChatMessage[];
  conversations: ChatConversation[];
  activeConversationId: string | null;
  isChatSidebarOpen: boolean;
  isStreaming: boolean;
  activeResponse: string;
  isChatPanelOpen: boolean;
  activeRightTab: 'chat' | 'context';
  error: string | null;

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

const initialStored = loadStoredConversations();
const initialActiveConv = initialStored.conversations.find(
  (c) => c.id === initialStored.activeConversationId,
);

export const useChatStore = create<ChatState>((set, get) => ({
  messages: initialActiveConv ? initialActiveConv.messages : [],
  conversations: initialStored.conversations,
  activeConversationId: initialActiveConv ? initialActiveConv.id : null,
  isChatSidebarOpen: true,
  isStreaming: false,
  activeResponse: '',
  isChatPanelOpen: true,
  activeRightTab: 'chat',
  error: null,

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

      saveStoredConversations(nextConversations, nextActiveId);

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

        saveStoredConversations(nextConversations, nextActiveId);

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

        saveStoredConversations(nextConversations, nextActiveId);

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
    set((state) => {
      const nextConversations = state.conversations.map((c) =>
        c.id === state.activeConversationId ? { ...c, messages: [], updatedAt: Date.now() } : c,
      );
      saveStoredConversations(nextConversations, state.activeConversationId);
      return {
        messages: [],
        conversations: nextConversations,
        activeResponse: '',
        error: null,
        isStreaming: false,
      };
    });

    if (prevActiveId && import.meta.env.MODE !== 'test') {
      apiClient.delete(`/conversations/${encodeURIComponent(prevActiveId)}`).catch(() => {});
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
      saveStoredConversations(nextConversations, id);
      return {
        conversations: nextConversations,
        activeConversationId: id,
        messages: [],
        activeResponse: '',
        error: null,
        isStreaming: false,
      };
    });

    return id;
  },

  selectConversation: (id) => {
    set((state) => {
      const target = state.conversations.find((c) => c.id === id);
      if (!target) return state;
      saveStoredConversations(state.conversations, id);
      return {
        activeConversationId: id,
        messages: target.messages,
        activeResponse: '',
        error: null,
        isStreaming: false,
      };
    });
  },

  deleteConversation: (id) => {
    set((state) => {
      const nextConversations = state.conversations.filter((c) => c.id !== id);
      if (state.activeConversationId === id) {
        const nextActive = nextConversations[0] || null;
        const nextActiveId = nextActive ? nextActive.id : null;
        saveStoredConversations(nextConversations, nextActiveId);
        return {
          conversations: nextConversations,
          activeConversationId: nextActiveId,
          messages: nextActive ? nextActive.messages : [],
          activeResponse: '',
          error: null,
          isStreaming: false,
        };
      }
      saveStoredConversations(nextConversations, state.activeConversationId);
      return {
        conversations: nextConversations,
      };
    });

    if (id && import.meta.env.MODE !== 'test') {
      apiClient.delete(`/conversations/${encodeURIComponent(id)}`).catch(() => {});
    }
  },

  renameConversation: (id, title) => {
    const trimmed = title.trim();
    if (!trimmed) return;
    set((state) => {
      const nextConversations = state.conversations.map((c) =>
        c.id === id ? { ...c, title: trimmed, updatedAt: Date.now() } : c,
      );
      saveStoredConversations(nextConversations, state.activeConversationId);
      return { conversations: nextConversations };
    });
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

        saveStoredConversations(nextConversations, nextActiveId);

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
        saveStoredConversations(nextConversations, finalId);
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
      saveStoredConversations(nextConversations, newConvId);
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
      saveStoredConversations(nextConversations, trimmed);
      return {
        conversations: nextConversations,
        activeConversationId: trimmed,
      };
    });
  },
}));
