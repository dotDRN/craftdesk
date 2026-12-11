import { create } from 'zustand';

export type FileClipboardMode = 'cut' | 'copy';

export interface FileClipboardEntry {
  path: string;
  name: string;
  kind: 'file' | 'folder';
}

interface FileClipboardState {
  mode: FileClipboardMode | null;
  items: FileClipboardEntry[];
  setClipboard: (mode: FileClipboardMode, items: FileClipboardEntry[]) => void;
  clearClipboard: () => void;
  isCutPath: (path: string) => boolean;
}

export const useFileClipboardStore = create<FileClipboardState>((set, get) => ({
  mode: null,
  items: [],

  setClipboard: (mode, items) => {
    set({ mode, items });
  },

  clearClipboard: () => {
    set({ mode: null, items: [] });
  },

  isCutPath: (path) => {
    const state = get();
    if (state.mode !== 'cut') return false;
    return state.items.some((item) => item.path === path);
  },
}));
