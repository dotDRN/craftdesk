import { draftManager, type DraftRecord } from '../recovery/DraftManager';
import { workspaceIndexSync } from '../filesystem/WorkspaceIndexSync';
import { useChatStore } from '../../stores/useChatStore';
import { useContextStore } from '../../stores/useContextStore';
import { useAIPermissionsStore } from '../../stores/useAIPermissionsStore';

const CHAT_CACHE_PREFIX = 'writing-studio-conversations:';
const PERMISSIONS_PREFIX = 'writing-studio-ai-permissions:';
const EXPANDED_FOLDERS_PREFIX = 'writing-studio-expanded-folders:';

export interface ClientProjectStorageSnapshot {
  projectId: string;
  drafts: DraftRecord[];
  draftsCount: number;
  draftsBytes: number;
  chatCacheBytes: number;
  permissionsBytes: number;
  expandedFoldersBytes: number;
  totalLocalCacheBytes: number;
}

function safeGetItemSize(key: string): number {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const val = window.localStorage.getItem(key);
      return val ? val.length * 2 : 0;
    }
  } catch {
    // Ignore storage access errors
  }
  return 0;
}

function safeRemoveItem(key: string): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage access errors
  }
}

export function getProjectLocalStorageKeys(projectId: string): {
  chatCacheKey: string;
  permissionsKey: string;
  expandedFoldersKey: string;
} {
  const cleanId = projectId.trim();
  return {
    chatCacheKey: `${CHAT_CACHE_PREFIX}${cleanId}`,
    permissionsKey: `${PERMISSIONS_PREFIX}${cleanId}`,
    expandedFoldersKey: `${EXPANDED_FOLDERS_PREFIX}${cleanId}`,
  };
}

export async function inspectProjectClientStorage(
  projectId: string,
): Promise<ClientProjectStorageSnapshot> {
  const cleanId = projectId.trim();
  const drafts = await draftManager.getAllDraftsForScope(cleanId);
  const draftsBytes = drafts.reduce(
    (sum, d) => sum + (d.content ? d.content.length * 2 : 0),
    0,
  );
  const keys = getProjectLocalStorageKeys(cleanId);
  const chatCacheBytes = safeGetItemSize(keys.chatCacheKey);
  const permissionsBytes = safeGetItemSize(keys.permissionsKey);
  const expandedFoldersBytes = safeGetItemSize(keys.expandedFoldersKey);

  return {
    projectId: cleanId,
    drafts,
    draftsCount: drafts.length,
    draftsBytes,
    chatCacheBytes,
    permissionsBytes,
    expandedFoldersBytes,
    totalLocalCacheBytes: chatCacheBytes + permissionsBytes + expandedFoldersBytes,
  };
}

export async function clearProjectDrafts(projectId: string): Promise<number> {
  return draftManager.clearAllDraftsForScope(projectId.trim());
}

export function clearProjectLocalCache(
  projectId: string,
  options: {
    chatCache?: boolean;
    permissions?: boolean;
    expandedFolders?: boolean;
  } = { chatCache: true, permissions: true, expandedFolders: true },
): void {
  const keys = getProjectLocalStorageKeys(projectId);
  if (options.chatCache !== false) {
    safeRemoveItem(keys.chatCacheKey);
  }
  if (options.permissions !== false) {
    safeRemoveItem(keys.permissionsKey);
    if (useAIPermissionsStore.getState().activeProjectId === projectId) {
      useAIPermissionsStore.getState().switchProject(projectId);
    }
  }
  if (options.expandedFolders !== false) {
    safeRemoveItem(keys.expandedFoldersKey);
  }
}

export async function syncFrontendAfterProjectCleanup(
  projectId: string,
  clearedTargets: string[],
): Promise<void> {
  const cleanId = projectId.trim();
  const targetSet = new Set(clearedTargets);
  const isFullBrain =
    targetSet.has('refresh_ai_brain') || targetSet.has('project_wipe');

  const clearedAllConvs = isFullBrain || targetSet.has('conversations');
  const clearedOldConvs = targetSet.has('old_conversations');

  if (clearedAllConvs || clearedOldConvs) {
    const keys = getProjectLocalStorageKeys(cleanId);
    safeRemoveItem(keys.chatCacheKey);

    if (useChatStore.getState().activeProjectId === cleanId) {
      if (clearedAllConvs) {
        useChatStore.setState({
          messages: [],
          conversations: [],
          activeConversationId: null,
          activeResponse: '',
          isStreaming: false,
          threadAttachments: [],
          error: null,
        });
      } else {
        await useChatStore.getState().switchProject(cleanId);
      }
    }
  }

  const clearedAllPins = isFullBrain || targetSet.has('pins_all');
  const clearedOrphanPins = targetSet.has('pins_orphaned');

  if (workspaceIndexSync.getCurrentProjectId() === cleanId) {
    if (clearedAllPins) {
      useContextStore.getState().resetLocalContext();
    } else if (clearedOrphanPins) {
      await useContextStore.getState().hydrateProjectPins(cleanId);
    }
  }

  if (targetSet.has('project_wipe')) {
    await clearProjectDrafts(cleanId);
    clearProjectLocalCache(cleanId);
  }

  workspaceIndexSync.notifyChange();
}
