import { create } from 'zustand';
import type { ContextManifestPayload } from '../api/aiClient';
import {
  compileContextFiles,
  estimateTokenCount,
  useContextStore,
  type AttachedContextFile,
} from './useContextStore';

export type BarTurnEditStatus = 'applied' | 'accepted' | 'undid' | 'answered';

export interface InteractionBarTurn {
  id: string;
  prompt: string;
  receipt: string;
  beforeSnippet?: string;
  editStatus?: BarTurnEditStatus;
  timestamp: number;
}

export interface InteractionBarState {
  activeDocumentPath: string | null;
  turns: InteractionBarTurn[];
  tempAttachments: AttachedContextFile[];
  includeChatContext: boolean;
  lastContextManifest: ContextManifestPayload | null;

  recordTurn: (params: {
    prompt: string;
    receipt: string;
    beforeSnippet?: string;
    editStatus?: BarTurnEditStatus;
  }) => void;
  attachBeforeSnippetToLatest: (snippet: string) => void;
  markLatestEditStatus: (status: 'accepted' | 'undid') => void;
  attachTempFile: (path: string, name: string, content: string) => void;
  removeTempFile: (path: string) => void;
  promoteTempFileToPin: (path: string) => void;
  getCompiledTempContext: (maxTokens?: number) => string;
  setIncludeChatContext: (val: boolean) => void;
  setLastContextManifest: (manifest: ContextManifestPayload | null) => void;
  getHistoryMessages: () => Array<{ role: 'user' | 'assistant'; content: string }>;
  resetSession: (newDocPath?: string | null) => void;
}

const MAX_BAR_TURNS = 3;

export const useInteractionBarStore = create<InteractionBarState>((set, get) => ({
  activeDocumentPath: null,
  turns: [],
  tempAttachments: [],
  includeChatContext: false,
  lastContextManifest: null,

  recordTurn: ({ prompt, receipt, beforeSnippet, editStatus }) => {
    const cleanPrompt = prompt.trim();
    const cleanReceipt = receipt.trim().slice(0, 350);
    if (!cleanPrompt && !cleanReceipt) return;
    const entry: InteractionBarTurn = {
      id: `bar-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      prompt: cleanPrompt,
      receipt: cleanReceipt,
      ...(beforeSnippet ? { beforeSnippet: beforeSnippet.trim().slice(0, 300) } : {}),
      editStatus: editStatus ?? 'answered',
      timestamp: Date.now(),
    };
    set((state) => ({
      turns: [...state.turns, entry].slice(-MAX_BAR_TURNS),
    }));
  },

  attachBeforeSnippetToLatest: (snippet) => {
    const clean = snippet.trim().slice(0, 300);
    if (!clean) return;
    set((state) => {
      if (state.turns.length === 0) return state;
      const updated = [...state.turns];
      const last = updated[updated.length - 1];
      updated[updated.length - 1] = { ...last, beforeSnippet: clean, editStatus: 'applied' };
      return { turns: updated };
    });
  },

  markLatestEditStatus: (status) => {
    set((state) => {
      if (state.turns.length === 0) return state;
      const updated = [...state.turns];
      const last = updated[updated.length - 1];
      updated[updated.length - 1] = { ...last, editStatus: status };
      return { turns: updated };
    });
  },

  attachTempFile: (path, name, content) => {
    const trimmed = content.trim();
    if (!trimmed) return;
    const file: AttachedContextFile = {
      path,
      name,
      content,
      charCount: content.length,
      estimatedTokens: estimateTokenCount(content),
      scope: 'temporary',
    };
    set((state) => {
      const idx = state.tempAttachments.findIndex((f) => f.path === path);
      if (idx !== -1) {
        const next = [...state.tempAttachments];
        next[idx] = file;
        return { tempAttachments: next };
      }
      return { tempAttachments: [...state.tempAttachments, file] };
    });
  },

  removeTempFile: (path) => {
    set((state) => ({
      tempAttachments: state.tempAttachments.filter((f) => f.path !== path),
    }));
  },

  promoteTempFileToPin: (path) => {
    const target = get().tempAttachments.find((f) => f.path === path);
    if (!target) return;
    useContextStore.getState().attachFile(target.path, target.name, target.content, 'permanent');
    set((state) => ({
      tempAttachments: state.tempAttachments.filter((f) => f.path !== path),
    }));
  },

  getCompiledTempContext: (maxTokens?: number) => {
    return compileContextFiles(get().tempAttachments, maxTokens);
  },

  setIncludeChatContext: (val) => set({ includeChatContext: val }),

  setLastContextManifest: (manifest) => set({ lastContextManifest: manifest }),

  getHistoryMessages: () => {
    const out: Array<{ role: 'user' | 'assistant'; content: string }> = [];
    for (const t of get().turns.slice(-MAX_BAR_TURNS)) {
      if (t.prompt) {
        out.push({ role: 'user', content: t.prompt });
      }
      const parts: string[] = [];
      if (t.receipt) parts.push(t.receipt);
      if (t.editStatus === 'accepted' || t.editStatus === 'undid') {
        parts.push(`[Edit Status: ${t.editStatus}]`);
      }
      if (t.beforeSnippet) {
        parts.push(`[Prior Text Snippet: "${t.beforeSnippet}"]`);
      }
      if (parts.length > 0) {
        out.push({ role: 'assistant', content: parts.join(' ') });
      }
    }
    return out;
  },

  resetSession: (newDocPath) =>
    set((state) => ({
      activeDocumentPath: newDocPath !== undefined ? newDocPath : state.activeDocumentPath,
      turns: [],
      tempAttachments: [],
      includeChatContext: false,
      lastContextManifest: null,
    })),
}));
