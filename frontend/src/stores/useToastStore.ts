import { create } from 'zustand';
import { useSettingsStore } from './useSettingsStore';

export type ToastType = 'info' | 'success' | 'warning' | 'error';

export interface ToastAction {
  label: string;
  onClick: () => void | Promise<void>;
}

export interface ToastItem {
  id: string;
  message: string;
  type: ToastType;
  action?: ToastAction;
  durationMs: number;
}

interface ToastState {
  toasts: ToastItem[];
  addToast: (
    message: string,
    options?: { type?: ToastType; action?: ToastAction; durationMs?: number },
  ) => string;
  dismissToast: (id: string) => void;
  clearToasts: () => void;
}

export const useToastStore = create<ToastState>((set, get) => ({
  toasts: [],

  addToast: (message, options) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const general = useSettingsStore.getState().general;
    const baseDuration = general.toastDurationMs;
    const durationMs =
      options?.durationMs ?? (options?.action ? Math.max(5500, baseDuration) : baseDuration);
    const maxVisible = Math.max(1, general.maxVisibleToasts);
    const toast: ToastItem = {
      id,
      message,
      type: options?.type ?? 'info',
      action: options?.action,
      durationMs,
    };
    set((state) => ({
      toasts: [...state.toasts.slice(-(maxVisible - 1)), toast],
    }));
    if (durationMs > 0 && typeof window !== 'undefined') {
      window.setTimeout(() => {
        if (get().toasts.some((t) => t.id === id)) {
          get().dismissToast(id);
        }
      }, durationMs);
    }
    return id;
  },

  dismissToast: (id) => {
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    }));
  },

  clearToasts: () => {
    set({ toasts: [] });
  },
}));
