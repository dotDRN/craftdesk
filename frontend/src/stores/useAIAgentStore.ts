import { create } from 'zustand';
import type { CanonicalDocument } from '../features/formats/CanonicalDocument';
import { extractCanonicalPlainText } from '../features/formats/CanonicalDocument';
import { RESTORE_AI_SNAPSHOT_COMMAND } from '../components/editor/plugins/aiEditorCommands';
import { useProposalStore } from './useProposalStore';
import { useInteractionBarStore } from './useInteractionBarStore';

export type AgentRunStatus =
  | 'idle'
  | 'running'
  | 'awaiting_confirmation'
  | 'completed'
  | 'error';

export type AgentStepStatus =
  | 'pending'
  | 'running'
  | 'done'
  | 'skipped'
  | 'awaiting_confirmation'
  | 'error';

export interface AgentStepLog {
  id: string;
  toolName: string;
  label: string;
  status: AgentStepStatus;
  detail?: string;
  timestamp: number;
}

export interface AIEditSession {
  id: string;
  documentPath: string | null;
  beforeCanonical: CanonicalDocument;
  afterCanonical: CanonicalDocument;
  appliedCount: number;
  affectedBlockKeys: string[];
  operationsSummary: string;
  timestamp: number;
}

export interface PendingToolConfirmation {
  callId: string;
  toolName: string;
  arguments: Record<string, unknown>;
  title: string;
  summary: string;
  targetPath?: string;
  isDestructive: boolean;
  resolve: (approved: boolean) => void;
}

interface AIAgentState {
  status: AgentRunStatus;
  runId: string | null;
  steps: AgentStepLog[];
  activeEditSession: AIEditSession | null;
  pendingConfirmations: PendingToolConfirmation[];
  isDiffModalOpen: boolean;
  isBusyFileOp: boolean;
  undoNotice: string | null;

  startRun: () => void;
  setRunId: (runId: string | null) => void;
  setStatus: (status: AgentRunStatus) => void;
  addStep: (step: AgentStepLog) => void;
  updateStep: (id: string, patch: Partial<AgentStepLog>) => void;
  setActiveEditSession: (session: AIEditSession | null) => void;
  keepChanges: () => void;
  undoAllChanges: () => boolean;
  openDiffModal: () => void;
  closeDiffModal: () => void;
  setBusyFileOp: (busy: boolean) => void;
  clearUndoNotice: () => void;
  requestConfirmation: (
    item: Omit<PendingToolConfirmation, 'resolve'>,
  ) => Promise<boolean>;
  resolveConfirmation: (callId: string, approved: boolean) => void;
  cancelAllConfirmations: () => void;
  finishRun: (status?: AgentRunStatus) => void;
  resetRun: () => void;
}

export const useAIAgentStore = create<AIAgentState>((set, get) => ({
  status: 'idle',
  runId: null,
  steps: [],
  activeEditSession: null,
  pendingConfirmations: [],
  isDiffModalOpen: false,
  isBusyFileOp: false,
  undoNotice: null,

  startRun: () =>
    set({
      status: 'running',
      runId: null,
      steps: [],
      undoNotice: null,
    }),

  setRunId: (runId) => set({ runId }),

  setStatus: (status) => set({ status }),

  addStep: (step) =>
    set((state) => ({
      steps: [...state.steps.filter((s) => s.id !== step.id), step],
    })),

  updateStep: (id, patch) =>
    set((state) => ({
      steps: state.steps.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    })),

  setActiveEditSession: (session) => {
    if (session) {
      const beforePlain = extractCanonicalPlainText(session.beforeCanonical).trim();
      if (beforePlain) {
        useInteractionBarStore.getState().attachBeforeSnippetToLatest(beforePlain.slice(0, 300));
      }
    }
    set({
      activeEditSession: session,
      isDiffModalOpen: false,
      undoNotice: null,
    });
  },

  keepChanges: () => {
    useInteractionBarStore.getState().markLatestEditStatus('accepted');
    set({
      activeEditSession: null,
      isDiffModalOpen: false,
    });
  },

  undoAllChanges: () => {
    const session = get().activeEditSession;
    const editor = useProposalStore.getState().activeEditor;
    if (!session || !editor) {
      return false;
    }

    const dispatched = editor.dispatchCommand(RESTORE_AI_SNAPSHOT_COMMAND, {
      canonical: session.beforeCanonical,
    });
    if (dispatched) {
      editor.focus();
      useInteractionBarStore.getState().markLatestEditStatus('undid');
      set({
        activeEditSession: null,
        isDiffModalOpen: false,
        undoNotice: 'AI edits reverted',
      });
    }
    return dispatched;
  },

  openDiffModal: () => set({ isDiffModalOpen: true }),

  closeDiffModal: () => set({ isDiffModalOpen: false }),

  setBusyFileOp: (isBusyFileOp) => set({ isBusyFileOp }),

  clearUndoNotice: () => set({ undoNotice: null }),

  requestConfirmation: (item) =>
    new Promise<boolean>((resolve) => {
      set((state) => ({
        status: 'awaiting_confirmation',
        pendingConfirmations: [
          ...state.pendingConfirmations,
          { ...item, resolve },
        ],
      }));
    }),

  resolveConfirmation: (callId, approved) => {
    const current = get().pendingConfirmations;
    const target = current.find((c) => c.callId === callId);
    const remaining = current.filter((c) => c.callId !== callId);
    set((state) => ({
      pendingConfirmations: remaining,
      status:
        remaining.length > 0
          ? 'awaiting_confirmation'
          : state.status === 'awaiting_confirmation'
            ? 'running'
            : state.status,
    }));
    target?.resolve(approved);
  },

  cancelAllConfirmations: () => {
    const pending = get().pendingConfirmations;
    set({
      pendingConfirmations: [],
      status: 'idle',
    });
    for (const item of pending) {
      item.resolve(false);
    }
  },

  finishRun: (status = 'completed') =>
    set({
      status,
      runId: null,
    }),

  resetRun: () => {
    const pending = get().pendingConfirmations;
    for (const item of pending) {
      item.resolve(false);
    }
    set({
      status: 'idle',
      runId: null,
      steps: [],
      pendingConfirmations: [],
      isDiffModalOpen: false,
      isBusyFileOp: false,
      undoNotice: null,
    });
  },
}));
