import { create } from 'zustand';
import { useChatStore } from './useChatStore';

export type AppDestination = 'workspace' | 'chat' | 'settings';

const STORAGE_KEY = 'writing-studio-ui-layout';
const ZOOM_STORAGE_KEY = 'writing-studio-zoom';

interface StoredUILayout {
  isLeftSidebarOpen: boolean;
  isRightPanelOpen: boolean;
}

function loadStoredLayout(): StoredUILayout {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          isLeftSidebarOpen:
            typeof parsed.isLeftSidebarOpen === 'boolean' ? parsed.isLeftSidebarOpen : true,
          isRightPanelOpen:
            typeof parsed.isRightPanelOpen === 'boolean' ? parsed.isRightPanelOpen : false,
        };
      }
    }
  } catch {
    // Ignore storage read errors in restricted environments
  }
  return {
    isLeftSidebarOpen: true,
    isRightPanelOpen: false,
  };
}

function loadStoredZoom(): number {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(ZOOM_STORAGE_KEY);
      if (raw) {
        const num = Number(raw);
        if (!isNaN(num) && num > 0) return num;
      }
    }
  } catch {
    // Ignore
  }
  return 100;
}

function saveStoredLayout(layout: StoredUILayout): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          isLeftSidebarOpen: layout.isLeftSidebarOpen,
          isRightPanelOpen: layout.isRightPanelOpen,
        }),
      );
    }
  } catch {
    // Ignore storage write errors
  }
}

function saveStoredZoom(zoom: number): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(ZOOM_STORAGE_KEY, String(zoom));
    }
  } catch {
    // Ignore
  }
}

export interface CursorPosition {
  line: number;
  column: number;
}

export interface LiveStats {
  wordCount: number;
  charCount: number;
}

export interface UIState {
  activeDestination: AppDestination;
  isLeftSidebarOpen: boolean;
  isRightPanelOpen: boolean;
  zoomLevel: number;
  isFocusMode: boolean;
  cursorPosition: CursorPosition;
  liveStats: LiveStats;

  // Saved sidebar states before entering focus mode
  _prevLeftSidebarOpen: boolean;
  _prevRightPanelOpen: boolean;

  setActiveDestination: (destination: AppDestination) => void;
  toggleLeftSidebar: () => void;
  setLeftSidebarOpen: (isOpen: boolean) => void;
  toggleRightPanel: () => void;
  setRightPanelOpen: (isOpen: boolean) => void;
  setZoomLevel: (zoom: number) => void;
  toggleFocusMode: () => void;
  setFocusMode: (isFocus: boolean) => void;
  setCursorPosition: (pos: CursorPosition) => void;
  setLiveStats: (stats: LiveStats) => void;
  resetUILayout: () => void;
}

const initialLayout = loadStoredLayout();
const initialZoom = loadStoredZoom();

export const useUIStore = create<UIState>((set, get) => ({
  activeDestination: 'workspace',
  isLeftSidebarOpen: initialLayout.isLeftSidebarOpen,
  isRightPanelOpen: initialLayout.isRightPanelOpen,
  zoomLevel: initialZoom,
  isFocusMode: false,
  cursorPosition: { line: 1, column: 1 },
  liveStats: { wordCount: 0, charCount: 0 },
  _prevLeftSidebarOpen: initialLayout.isLeftSidebarOpen,
  _prevRightPanelOpen: initialLayout.isRightPanelOpen,

  setActiveDestination: (destination) => {
    set({ activeDestination: destination });
  },

  toggleLeftSidebar: () => {
    const next = !get().isLeftSidebarOpen;
    set({ isLeftSidebarOpen: next });
    saveStoredLayout({
      isLeftSidebarOpen: next,
      isRightPanelOpen: get().isRightPanelOpen,
    });
  },

  setLeftSidebarOpen: (isOpen) => {
    set({ isLeftSidebarOpen: isOpen });
    saveStoredLayout({
      isLeftSidebarOpen: isOpen,
      isRightPanelOpen: get().isRightPanelOpen,
    });
  },

  toggleRightPanel: () => {
    const next = !get().isRightPanelOpen;
    set({ isRightPanelOpen: next });
    useChatStore.getState().setChatPanelOpen(next);
    saveStoredLayout({
      isLeftSidebarOpen: get().isLeftSidebarOpen,
      isRightPanelOpen: next,
    });
  },

  setRightPanelOpen: (isOpen) => {
    set({ isRightPanelOpen: isOpen });
    useChatStore.getState().setChatPanelOpen(isOpen);
    saveStoredLayout({
      isLeftSidebarOpen: get().isLeftSidebarOpen,
      isRightPanelOpen: isOpen,
    });
  },

  setZoomLevel: (zoomLevel) => {
    set({ zoomLevel });
    saveStoredZoom(zoomLevel);
  },

  toggleFocusMode: () => {
    const current = get().isFocusMode;
    if (!current) {
      // Entering focus mode: save current panel states and collapse both
      set({
        isFocusMode: true,
        _prevLeftSidebarOpen: get().isLeftSidebarOpen,
        _prevRightPanelOpen: get().isRightPanelOpen,
        isLeftSidebarOpen: false,
        isRightPanelOpen: false,
      });
    } else {
      // Exiting focus mode: restore previous panel states
      set({
        isFocusMode: false,
        isLeftSidebarOpen: get()._prevLeftSidebarOpen,
        isRightPanelOpen: get()._prevRightPanelOpen,
      });
    }
  },

  setFocusMode: (isFocus) => {
    if (isFocus && !get().isFocusMode) {
      set({
        isFocusMode: true,
        _prevLeftSidebarOpen: get().isLeftSidebarOpen,
        _prevRightPanelOpen: get().isRightPanelOpen,
        isLeftSidebarOpen: false,
        isRightPanelOpen: false,
      });
    } else if (!isFocus && get().isFocusMode) {
      set({
        isFocusMode: false,
        isLeftSidebarOpen: get()._prevLeftSidebarOpen,
        isRightPanelOpen: get()._prevRightPanelOpen,
      });
    }
  },

  setCursorPosition: (cursorPosition) => {
    set({ cursorPosition });
  },

  setLiveStats: (liveStats) => {
    set({ liveStats });
  },

  resetUILayout: () => {
    const defaults = { isLeftSidebarOpen: true, isRightPanelOpen: false };
    set({
      activeDestination: 'workspace',
      ...defaults,
      zoomLevel: 100,
      isFocusMode: false,
      cursorPosition: { line: 1, column: 1 },
      liveStats: { wordCount: 0, charCount: 0 },
      _prevLeftSidebarOpen: true,
      _prevRightPanelOpen: false,
    });
    useChatStore.getState().setChatPanelOpen(false);
    saveStoredLayout(defaults);
    saveStoredZoom(100);
  },
}));
