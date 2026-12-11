import { create } from 'zustand';

export type AuthorityPreset = 'standard' | 'review_first' | 'turbo' | 'custom';
export type InFileEditPolicy = 'auto_apply' | 'review_first' | 'disabled';
export type ToolPermissionDecision = 'allow' | 'ask' | 'deny';
export type FileDomainPolicy = 'allow' | 'ask' | 'deny';

export type PermissionDomain =
  | 'inFileEdits'
  | 'fileCreateAndOpen'
  | 'fileRenameAndMove'
  | 'editOtherFiles'
  | 'fileDelete'
  | 'folderDelete';

export interface AIPermissionsConfig {
  preset: AuthorityPreset;
  turboMode: boolean;
  inFileEdits: InFileEditPolicy;
  fileCreateAndOpen: FileDomainPolicy;
  fileRenameAndMove: FileDomainPolicy;
  editOtherFiles: FileDomainPolicy;
  fileDelete: FileDomainPolicy;
  folderDelete: FileDomainPolicy;
  maxAgentSteps: number;
  showEditHighlights: boolean;
}

const STORAGE_KEY_PREFIX = 'writing-studio-ai-permissions';

function getPermissionsStorageKey(projectId: string | null): string {
  const trimmed = projectId?.trim();
  return trimmed ? `${STORAGE_KEY_PREFIX}:${trimmed}` : STORAGE_KEY_PREFIX;
}

export const PRESET_CONFIGS: Record<
  Exclude<AuthorityPreset, 'custom'>,
  Omit<AIPermissionsConfig, 'maxAgentSteps' | 'showEditHighlights'>
> = {
  standard: {
    preset: 'standard',
    turboMode: false,
    inFileEdits: 'auto_apply',
    fileCreateAndOpen: 'allow',
    fileRenameAndMove: 'allow',
    editOtherFiles: 'allow',
    fileDelete: 'ask',
    folderDelete: 'ask',
  },
  review_first: {
    preset: 'review_first',
    turboMode: false,
    inFileEdits: 'review_first',
    fileCreateAndOpen: 'ask',
    fileRenameAndMove: 'ask',
    editOtherFiles: 'ask',
    fileDelete: 'ask',
    folderDelete: 'ask',
  },
  turbo: {
    preset: 'turbo',
    turboMode: true,
    inFileEdits: 'auto_apply',
    fileCreateAndOpen: 'allow',
    fileRenameAndMove: 'allow',
    editOtherFiles: 'allow',
    fileDelete: 'allow',
    folderDelete: 'allow',
  },
};

export const DEFAULT_AI_PERMISSIONS: AIPermissionsConfig = {
  ...PRESET_CONFIGS.standard,
  maxAgentSteps: 6,
  showEditHighlights: true,
};

function clampSteps(n: number): number {
  if (!Number.isFinite(n)) return 6;
  return Math.max(1, Math.min(25, Math.round(n)));
}

function loadStoredPermissions(projectId: string | null = null): AIPermissionsConfig {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(getPermissionsStorageKey(projectId));
      if (raw) {
        const parsed = JSON.parse(raw);
        const validPreset: AuthorityPreset =
          parsed.preset === 'standard' ||
          parsed.preset === 'review_first' ||
          parsed.preset === 'turbo' ||
          parsed.preset === 'custom'
            ? parsed.preset
            : 'standard';

        const validInFile: InFileEditPolicy =
          parsed.inFileEdits === 'auto_apply' ||
          parsed.inFileEdits === 'review_first' ||
          parsed.inFileEdits === 'disabled'
            ? parsed.inFileEdits
            : DEFAULT_AI_PERMISSIONS.inFileEdits;

        const validFilePolicy = (val: unknown, fallback: FileDomainPolicy): FileDomainPolicy =>
          val === 'allow' || val === 'ask' || val === 'deny' ? val : fallback;

        return {
          preset: validPreset,
          turboMode: typeof parsed.turboMode === 'boolean' ? parsed.turboMode : false,
          inFileEdits: validInFile,
          fileCreateAndOpen: validFilePolicy(parsed.fileCreateAndOpen, 'allow'),
          fileRenameAndMove: validFilePolicy(parsed.fileRenameAndMove, 'allow'),
          editOtherFiles: validFilePolicy(parsed.editOtherFiles, 'allow'),
          fileDelete: validFilePolicy(parsed.fileDelete, 'ask'),
          folderDelete: validFilePolicy(parsed.folderDelete, 'ask'),
          maxAgentSteps:
            typeof parsed.maxAgentSteps === 'number'
              ? clampSteps(parsed.maxAgentSteps)
              : DEFAULT_AI_PERMISSIONS.maxAgentSteps,
          showEditHighlights:
            typeof parsed.showEditHighlights === 'boolean'
              ? parsed.showEditHighlights
              : DEFAULT_AI_PERMISSIONS.showEditHighlights,
        };
      }
    }
  } catch {
    // Ignore storage read errors in restricted environments
  }
  return { ...DEFAULT_AI_PERMISSIONS };
}

function saveStoredPermissions(
  config: AIPermissionsConfig,
  projectId: string | null = null,
): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(getPermissionsStorageKey(projectId), JSON.stringify(config));
    }
  } catch {
    // Ignore storage write errors
  }
}

/**
 * Evaluates a permission domain against the current AI permissions configuration.
 * Read-only domains (when domain is null/undefined) are always allowed.
 */
export function evaluateToolPermission(
  domain: PermissionDomain | null | undefined,
  config: AIPermissionsConfig,
): ToolPermissionDecision {
  if (!domain) return 'allow';
  if (config.turboMode) return 'allow';

  if (domain === 'inFileEdits') {
    if (config.inFileEdits === 'auto_apply') return 'allow';
    if (config.inFileEdits === 'review_first') return 'ask';
    return 'deny';
  }

  return config[domain];
}

export interface AIPermissionsState extends AIPermissionsConfig {
  activeProjectId: string | null;
  switchProject: (projectId: string | null) => void;
  applyPreset: (preset: Exclude<AuthorityPreset, 'custom'>) => void;
  setTurboMode: (enabled: boolean) => void;
  setDomainPermission: <K extends PermissionDomain>(
    domain: K,
    value: AIPermissionsConfig[K],
  ) => void;
  setMaxAgentSteps: (steps: number) => void;
  setShowEditHighlights: (show: boolean) => void;
  resetDefaults: () => void;
  getConfigSnapshot: () => AIPermissionsConfig;
  evaluatePermission: (domain: PermissionDomain | null | undefined) => ToolPermissionDecision;
}

function extractConfig(state: AIPermissionsConfig): AIPermissionsConfig {
  return {
    preset: state.preset,
    turboMode: state.turboMode,
    inFileEdits: state.inFileEdits,
    fileCreateAndOpen: state.fileCreateAndOpen,
    fileRenameAndMove: state.fileRenameAndMove,
    editOtherFiles: state.editOtherFiles,
    fileDelete: state.fileDelete,
    folderDelete: state.folderDelete,
    maxAgentSteps: state.maxAgentSteps,
    showEditHighlights: state.showEditHighlights,
  };
}

const initialConfig = loadStoredPermissions();

export const useAIPermissionsStore = create<AIPermissionsState>((set, get) => ({
  ...initialConfig,
  activeProjectId: null,

  switchProject: (projectId) => {
    const cleanId = projectId?.trim() || null;
    const nextConfig = cleanId
      ? loadStoredPermissions(cleanId)
      : { ...DEFAULT_AI_PERMISSIONS };
    set({
      ...nextConfig,
      activeProjectId: cleanId,
    });
  },

  applyPreset: (preset) => {
    const base = PRESET_CONFIGS[preset];
    const next: AIPermissionsConfig = {
      ...extractConfig(get()),
      ...base,
    };
    set(next);
    saveStoredPermissions(next, get().activeProjectId);
  },

  setTurboMode: (enabled) => {
    if (enabled) {
      const next: AIPermissionsConfig = {
        ...extractConfig(get()),
        ...PRESET_CONFIGS.turbo,
      };
      set(next);
      saveStoredPermissions(next, get().activeProjectId);
    } else {
      const current = extractConfig(get());
      const next: AIPermissionsConfig = {
        ...current,
        turboMode: false,
        preset: current.preset === 'turbo' ? 'standard' : current.preset,
        fileDelete: current.preset === 'turbo' ? 'ask' : current.fileDelete,
        folderDelete: current.preset === 'turbo' ? 'ask' : current.folderDelete,
      };
      set(next);
      saveStoredPermissions(next, get().activeProjectId);
    }
  },

  setDomainPermission: (domain, value) => {
    const current = extractConfig(get());
    const next: AIPermissionsConfig = {
      ...current,
      [domain]: value,
      turboMode: false,
      preset: 'custom',
    };
    set(next);
    saveStoredPermissions(next, get().activeProjectId);
  },

  setMaxAgentSteps: (steps) => {
    const next: AIPermissionsConfig = {
      ...extractConfig(get()),
      maxAgentSteps: clampSteps(steps),
    };
    set(next);
    saveStoredPermissions(next, get().activeProjectId);
  },

  setShowEditHighlights: (show) => {
    const next: AIPermissionsConfig = {
      ...extractConfig(get()),
      showEditHighlights: show,
    };
    set(next);
    saveStoredPermissions(next, get().activeProjectId);
  },

  resetDefaults: () => {
    const next: AIPermissionsConfig = { ...DEFAULT_AI_PERMISSIONS };
    set(next);
    saveStoredPermissions(next, get().activeProjectId);
  },

  getConfigSnapshot: () => extractConfig(get()),

  evaluatePermission: (domain) => evaluateToolPermission(domain, extractConfig(get())),
}));
