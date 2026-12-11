import { describe, it, expect, beforeEach } from 'vitest';
import {
  useAIPermissionsStore,
  evaluateToolPermission,
  DEFAULT_AI_PERMISSIONS,
} from '../useAIPermissionsStore';

describe('useAIPermissionsStore', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useAIPermissionsStore.getState().resetDefaults();
  });

  it('defaults to standard safe autonomous permissions', () => {
    const state = useAIPermissionsStore.getState();
    expect(state.preset).toBe('standard');
    expect(state.turboMode).toBe(false);
    expect(state.inFileEdits).toBe('auto_apply');
    expect(state.fileCreateAndOpen).toBe('allow');
    expect(state.fileRenameAndMove).toBe('allow');
    expect(state.editOtherFiles).toBe('allow');
    expect(state.fileDelete).toBe('ask');
    expect(state.folderDelete).toBe('ask');
    expect(state.maxAgentSteps).toBe(6);
  });

  it('applies presets and switches to custom when individual domains change', () => {
    const store = useAIPermissionsStore.getState();

    store.applyPreset('review_first');
    expect(useAIPermissionsStore.getState().preset).toBe('review_first');
    expect(useAIPermissionsStore.getState().inFileEdits).toBe('review_first');
    expect(useAIPermissionsStore.getState().fileCreateAndOpen).toBe('ask');

    store.applyPreset('turbo');
    expect(useAIPermissionsStore.getState().preset).toBe('turbo');
    expect(useAIPermissionsStore.getState().turboMode).toBe(true);
    expect(useAIPermissionsStore.getState().fileDelete).toBe('allow');
    expect(useAIPermissionsStore.getState().folderDelete).toBe('allow');

    store.setDomainPermission('fileDelete', 'deny');
    expect(useAIPermissionsStore.getState().preset).toBe('custom');
    expect(useAIPermissionsStore.getState().turboMode).toBe(false);
    expect(useAIPermissionsStore.getState().fileDelete).toBe('deny');
  });

  it('toggles turbo mode cleanly and evaluates permissions accurately', () => {
    const store = useAIPermissionsStore.getState();
    expect(store.evaluatePermission(null)).toBe('allow');
    expect(store.evaluatePermission('inFileEdits')).toBe('allow');
    expect(store.evaluatePermission('fileDelete')).toBe('ask');

    store.setTurboMode(true);
    expect(useAIPermissionsStore.getState().evaluatePermission('fileDelete')).toBe('allow');
    expect(useAIPermissionsStore.getState().evaluatePermission('folderDelete')).toBe('allow');

    store.setTurboMode(false);
    expect(useAIPermissionsStore.getState().evaluatePermission('fileDelete')).toBe('ask');
    expect(useAIPermissionsStore.getState().preset).toBe('standard');

    const denied = evaluateToolPermission('inFileEdits', {
      ...DEFAULT_AI_PERMISSIONS,
      inFileEdits: 'disabled',
    });
    expect(denied).toBe('deny');
  });

  it('clamps maxAgentSteps between 1 and 25 and persists to localStorage', () => {
    const store = useAIPermissionsStore.getState();
    store.setMaxAgentSteps(99);
    expect(useAIPermissionsStore.getState().maxAgentSteps).toBe(25);
    store.setMaxAgentSteps(0);
    expect(useAIPermissionsStore.getState().maxAgentSteps).toBe(1);

    const stored = JSON.parse(
      window.localStorage.getItem('writing-studio-ai-permissions') || '{}',
    );
    expect(stored.maxAgentSteps).toBe(1);
  });
});
