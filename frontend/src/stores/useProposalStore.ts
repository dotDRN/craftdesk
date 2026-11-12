import { create } from 'zustand';
import type { LexicalEditor } from 'lexical';
import type { SelectionSnapshot } from '../types/selection';
import type { OperationId } from '../core/operations/OperationRegistry';

export interface ProposalState {
  activeSnapshot: SelectionSnapshot | null;
  liveSelection: SelectionSnapshot | null;
  activeOperationId: OperationId;
  isGenerating: boolean;
  proposedText: string;
  error: string | null;
  isPanelOpen: boolean;
  currentBufferVersion: number;
  activeEditor: LexicalEditor | null;

  setSnapshot: (snapshot: SelectionSnapshot | null, operationId?: OperationId) => void;
  setLiveSelection: (snapshot: SelectionSnapshot | null) => void;
  setOperationId: (operationId: OperationId) => void;
  clearSnapshot: () => void;
  setGenerating: (isGenerating: boolean) => void;
  appendToken: (token: string) => void;
  setProposedText: (text: string) => void;
  setError: (error: string | null) => void;
  openPanel: () => void;
  closePanel: () => void;
  reset: () => void;
  setBufferVersion: (version: number | ((prev: number) => number)) => void;
  incrementBufferVersion: () => void;
  mountProposal: (snapshot: SelectionSnapshot, proposedText: string) => void;
  setActiveEditor: (editor: LexicalEditor | null) => void;
}

export const useProposalStore = create<ProposalState>((set) => ({
  activeSnapshot: null,
  liveSelection: null,
  activeOperationId: 'rewrite',
  isGenerating: false,
  proposedText: '',
  error: null,
  isPanelOpen: false,
  currentBufferVersion: 1,
  activeEditor: null,

  setLiveSelection: (liveSelection) =>
    set({
      liveSelection: liveSelection ? { ...liveSelection } : null,
    }),

  mountProposal: (snapshot: SelectionSnapshot, proposedText: string) =>
    set({
      activeSnapshot: { ...snapshot },
      proposedText,
      isGenerating: false,
      error: null,
      isPanelOpen: true,
    }),

  setSnapshot: (snapshot, operationId) =>
    set((state) => ({
      activeSnapshot: snapshot ? { ...snapshot } : null,
      activeOperationId: operationId || state.activeOperationId || 'rewrite',
      proposedText: '',
      error: null,
      isPanelOpen: snapshot !== null,
    })),

  setOperationId: (activeOperationId) =>
    set({
      activeOperationId,
    }),

  clearSnapshot: () =>
    set({
      activeSnapshot: null,
      isPanelOpen: false,
    }),

  setGenerating: (isGenerating) =>
    set({
      isGenerating,
    }),

  appendToken: (token) =>
    set((state) => ({
      proposedText: state.proposedText + token,
    })),

  setProposedText: (proposedText) =>
    set({
      proposedText,
    }),

  setError: (error) =>
    set({
      error,
      isGenerating: false,
    }),

  openPanel: () =>
    set({
      isPanelOpen: true,
    }),

  closePanel: () =>
    set({
      isPanelOpen: false,
    }),

  reset: () =>
    set({
      activeSnapshot: null,
      activeOperationId: 'rewrite',
      isGenerating: false,
      proposedText: '',
      error: null,
      isPanelOpen: false,
    }),

  setBufferVersion: (version) =>
    set((state) => ({
      currentBufferVersion:
        typeof version === 'function' ? version(state.currentBufferVersion) : version,
    })),

  incrementBufferVersion: () =>
    set((state) => ({
      currentBufferVersion: state.currentBufferVersion + 1,
    })),

  setActiveEditor: (editor) =>
    set({
      activeEditor: editor,
    }),
}));
