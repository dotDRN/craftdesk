import { create } from 'zustand';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: number;
}

export interface ChatState {
  messages: ChatMessage[];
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
}

export const useChatStore = create<ChatState>((set, get) => ({
  messages: [],
  isStreaming: false,
  activeResponse: '',
  isChatPanelOpen: true,
  activeRightTab: 'chat',
  error: null,

  addMessage: (msg) => {
    const id =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `chat-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const newMessage: ChatMessage = {
      id,
      role: msg.role,
      content: msg.content,
      timestamp: Date.now(),
    };

    set((state) => ({
      messages: [...state.messages, newMessage],
      error: null,
    }));

    return newMessage;
  },

  appendStreamToken: (token: string) => {
    set((state) => ({
      activeResponse: state.activeResponse + token,
      isStreaming: true,
    }));
  },

  finishStream: () => {
    const { activeResponse } = get();
    if (activeResponse.trim()) {
      const id =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `chat-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const assistantMsg: ChatMessage = {
        id,
        role: 'assistant',
        content: activeResponse,
        timestamp: Date.now(),
      };

      set((state) => ({
        messages: [...state.messages, assistantMsg],
        activeResponse: '',
        isStreaming: false,
      }));
    } else {
      set({ isStreaming: false, activeResponse: '' });
    }
  },

  abortStream: () => {
    const { activeResponse } = get();
    if (activeResponse.trim()) {
      const id =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `chat-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const assistantMsg: ChatMessage = {
        id,
        role: 'assistant',
        content: activeResponse,
        timestamp: Date.now(),
      };

      set((state) => ({
        messages: [...state.messages, assistantMsg],
        activeResponse: '',
        isStreaming: false,
      }));
    } else {
      set({ isStreaming: false, activeResponse: '' });
    }
  },

  clearMessages: () => {
    set({
      messages: [],
      activeResponse: '',
      error: null,
      isStreaming: false,
    });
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
    set((state) => ({
      error,
      isStreaming: error ? false : state.isStreaming,
    }));
  },

  setStreaming: (isStreaming: boolean) => {
    set({ isStreaming });
  },
}));
