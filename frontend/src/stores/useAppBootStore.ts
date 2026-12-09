import { create } from 'zustand';
import { invoke } from '@tauri-apps/api/core';
import { getApiOrigin, setApiOrigin } from '../api/client';
import { isDesktopRuntime } from '../core/filesystem/IFileSystemAdapter';
import { useProviderStore } from '../store/useProviderStore';
import { useWorkspaceStore } from '../store/useWorkspaceStore';

export type BackendBootStatus = 'idle' | 'starting' | 'ready' | 'offline';

interface AppBootState {
  backendStatus: BackendBootStatus;
  backendUrl: string;
  bootError: string | null;
  hasBootedOnce: boolean;

  initializeAppInBackground: () => Promise<void>;
  retryConnection: () => Promise<void>;
}

const POLL_DELAYS_MS = [80, 120, 200, 300, 500, 750, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000];

let activeBootPromise: Promise<void> | null = null;

async function pingHealth(origin: string): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1200);
  try {
    const res = await fetch(`${origin}/health`, {
      method: 'GET',
      signal: controller.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export const useAppBootStore = create<AppBootState>((set, get) => ({
  backendStatus: import.meta.env.MODE === 'test' ? 'ready' : 'idle',
  backendUrl: getApiOrigin(),
  bootError: null,
  hasBootedOnce: false,

  initializeAppInBackground: async () => {
    if (import.meta.env.MODE === 'test') {
      set({ backendStatus: 'ready', hasBootedOnce: true, bootError: null });
      return;
    }

    if (activeBootPromise) {
      return activeBootPromise;
    }

    activeBootPromise = (async () => {
      set({ backendStatus: 'starting', bootError: null });

      let targetOrigin = getApiOrigin();
      if (isDesktopRuntime()) {
        try {
          const tauriUrl = await invoke<string>('get_backend_url');
          if (tauriUrl && tauriUrl.trim()) {
            setApiOrigin(tauriUrl);
            targetOrigin = getApiOrigin();
          }
        } catch {
          // Fallback to default loopback origin when command is unavailable
        }
      }
      set({ backendUrl: targetOrigin });

      let healthy = await pingHealth(targetOrigin);
      for (let i = 0; i < POLL_DELAYS_MS.length && !healthy; i++) {
        await new Promise((r) => setTimeout(r, POLL_DELAYS_MS[i]));
        healthy = await pingHealth(targetOrigin);
      }

      if (!healthy) {
        set({
          backendStatus: 'offline',
          bootError: 'Local AI engine is taking longer than expected to respond.',
          hasBootedOnce: true,
        });
        return;
      }

      set({
        backendStatus: 'ready',
        bootError: null,
        hasBootedOnce: true,
      });

      // Run deferred background setup tasks without blocking the UI
      Promise.allSettled([
        useProviderStore.getState().providers.length === 0
          ? useProviderStore.getState().fetchProviders().then(() =>
              useProviderStore.getState().fetchQuotaStatus(),
            )
          : useProviderStore.getState().fetchQuotaStatus(),
        useWorkspaceStore.getState().refreshRecentProjects(),
      ]).catch(() => {});
    })().finally(() => {
      activeBootPromise = null;
    });

    return activeBootPromise;
  },

  retryConnection: async () => {
    if (get().backendStatus === 'starting') return;
    await get().initializeAppInBackground();
  },
}));
