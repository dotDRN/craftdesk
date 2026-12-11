import { create } from 'zustand';
import { useChatStore } from './useChatStore';
import { useSettingsStore } from './useSettingsStore';
import type { LayoutMode, PageSizeName } from '../core/layout/pageConfig';
import type { WorkspaceFile } from '../store/useWorkspaceStore';

export type AppDestination = 'home' | 'workspace' | 'chat' | 'settings';
export type SidebarTabMode = 'files' | 'outline' | 'search';
export type SettingsTabMode =
  | 'general'
  | 'appearance'
  | 'editor'
  | 'layout'
  | 'files'
  | 'ai'
  | 'providers'
  | 'permissions'
  | 'engine'
  | 'storage'
  | 'backup';

const STORAGE_KEY = 'writing-studio-ui-layout';
const ZOOM_STORAGE_KEY = 'writing-studio-zoom';
const LAYOUT_MODE_STORAGE_KEY = 'writing-studio-layout-mode';
const PAGE_SIZE_STORAGE_KEY = 'writing-studio-page-size';
const SIDEBAR_WIDTH_STORAGE_KEY = 'writing-studio-sidebar-width';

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
  return useSettingsStore.getState().editor.defaultZoom;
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

function loadStoredLayoutMode(): LayoutMode {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(LAYOUT_MODE_STORAGE_KEY);
      if (raw === 'continuous' || raw === 'paginated') return raw;
    }
  } catch {
    // Ignore
  }
  return useSettingsStore.getState().layout.defaultLayoutMode;
}

function saveStoredLayoutMode(mode: LayoutMode): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(LAYOUT_MODE_STORAGE_KEY, mode);
    }
  } catch {
    // Ignore
  }
}

function loadStoredPageSize(): PageSizeName {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(PAGE_SIZE_STORAGE_KEY);
      if (raw === 'A4' || raw === 'Letter') return raw;
    }
  } catch {
    // Ignore
  }
  return useSettingsStore.getState().layout.defaultPageSize;
}

function saveStoredPageSize(size: PageSizeName): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(PAGE_SIZE_STORAGE_KEY, size);
    }
  } catch {
    // Ignore
  }
}

function loadStoredSidebarWidth(): number {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY);
      if (raw) {
        const num = Number(raw);
        if (Number.isFinite(num)) return Math.max(180, Math.min(420, num));
      }
    }
  } catch {
    // Ignore
  }
  return 240;
}

function saveStoredSidebarWidth(width: number): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, String(width));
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

export interface PendingSidebarAction {
  type: 'newFile' | 'newFolder' | 'rename';
  targetPath?: string;
  nonce: number;
}

export interface UIState {
  activeDestination: AppDestination;
  isLeftSidebarOpen: boolean;
  leftSidebarWidth: number;
  sidebarTab: SidebarTabMode;
  settingsTab: SettingsTabMode;
  isRightPanelOpen: boolean;
  isContextPopoverOpen: boolean;
  zoomLevel: number;
  layoutMode: LayoutMode;
  pageSize: PageSizeName;
  pageCount: number;
  isFocusMode: boolean;
  cursorPosition: CursorPosition;
  liveStats: LiveStats;
  isCommandPaletteOpen: boolean;
  commandPaletteMode: 'commands' | 'files';
  isTrashModalOpen: boolean;
  isStatsModalOpen: boolean;
  exportTargetFile: WorkspaceFile | null;
  moveTargetNode: { kind: 'file' | 'folder'; path: string; name: string } | null;
  pendingSidebarAction: PendingSidebarAction | null;

  // Saved sidebar states before entering focus mode
  _prevLeftSidebarOpen: boolean;
  _prevRightPanelOpen: boolean;

  setActiveDestination: (destination: AppDestination) => void;
  toggleLeftSidebar: () => void;
  setLeftSidebarOpen: (isOpen: boolean) => void;
  setLeftSidebarWidth: (width: number) => void;
  setSidebarTab: (tab: SidebarTabMode) => void;
  setSettingsTab: (tab: SettingsTabMode) => void;
  toggleRightPanel: () => void;
  setRightPanelOpen: (isOpen: boolean) => void;
  toggleContextPopover: () => void;
  setContextPopoverOpen: (isOpen: boolean) => void;
  setZoomLevel: (zoom: number) => void;
  setLayoutMode: (mode: LayoutMode) => void;
  setPageSize: (size: PageSizeName) => void;
  setPageCount: (count: number) => void;
  toggleFocusMode: () => void;
  setFocusMode: (isFocus: boolean) => void;
  setCursorPosition: (pos: CursorPosition) => void;
  setLiveStats: (stats: LiveStats) => void;
  openCommandPalette: (mode?: 'commands' | 'files') => void;
  closeCommandPalette: () => void;
  setTrashModalOpen: (isOpen: boolean) => void;
  setStatsModalOpen: (isOpen: boolean) => void;
  openExportModalForFile: (file: WorkspaceFile | null) => void;
  setMoveTargetNode: (node: { kind: 'file' | 'folder'; path: string; name: string } | null) => void;
  triggerSidebarAction: (type: PendingSidebarAction['type'], targetPath?: string) => void;
  clearSidebarAction: () => void;
  resetUILayout: () => void;
}

const initialLayout = loadStoredLayout();
const initialZoom = loadStoredZoom();
const initialLayoutMode = loadStoredLayoutMode();
const initialPageSize = loadStoredPageSize();
const initialSidebarWidth = loadStoredSidebarWidth();

export const useUIStore = create<UIState>((set, get) => ({
  activeDestination: 'home',
  isLeftSidebarOpen: initialLayout.isLeftSidebarOpen,
  leftSidebarWidth: initialSidebarWidth,
  sidebarTab: 'files',
  settingsTab: 'appearance',
  isRightPanelOpen: initialLayout.isRightPanelOpen,
  isContextPopoverOpen: false,
  zoomLevel: initialZoom,
  layoutMode: initialLayoutMode,
  pageSize: initialPageSize,
  pageCount: 1,
  isFocusMode: false,
  cursorPosition: { line: 1, column: 1 },
  liveStats: { wordCount: 0, charCount: 0 },
  isCommandPaletteOpen: false,
  commandPaletteMode: 'commands',
  isTrashModalOpen: false,
  isStatsModalOpen: false,
  exportTargetFile: null,
  moveTargetNode: null,
  pendingSidebarAction: null,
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

  setLeftSidebarWidth: (width) => {
    const clamped = Math.max(180, Math.min(420, Math.round(width)));
    set({ leftSidebarWidth: clamped });
    saveStoredSidebarWidth(clamped);
  },

  setSidebarTab: (sidebarTab) => {
    set({ sidebarTab });
  },

  setSettingsTab: (settingsTab) => {
    set({ settingsTab });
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

  toggleContextPopover: () => {
    set((state) => ({ isContextPopoverOpen: !state.isContextPopoverOpen }));
  },

  setContextPopoverOpen: (isOpen) => {
    set({ isContextPopoverOpen: isOpen });
  },

  setZoomLevel: (zoomLevel) => {
    const { minZoom, maxZoom } = useSettingsStore.getState().editor;
    const clamped = Math.max(minZoom, Math.min(maxZoom, Math.round(zoomLevel)));
    set({ zoomLevel: clamped });
    saveStoredZoom(clamped);
  },

  setLayoutMode: (layoutMode) => {
    set({ layoutMode });
    saveStoredLayoutMode(layoutMode);
  },

  setPageSize: (pageSize) => {
    set({ pageSize });
    saveStoredPageSize(pageSize);
  },

  setPageCount: (pageCount) => {
    set({ pageCount });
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
        isContextPopoverOpen: false,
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
        isContextPopoverOpen: false,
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

  openCommandPalette: (mode = 'commands') => {
    set({ isCommandPaletteOpen: true, commandPaletteMode: mode });
  },

  closeCommandPalette: () => {
    set({ isCommandPaletteOpen: false });
  },

  setTrashModalOpen: (isTrashModalOpen) => {
    set({ isTrashModalOpen });
  },

  setStatsModalOpen: (isStatsModalOpen) => {
    set({ isStatsModalOpen });
  },

  openExportModalForFile: (exportTargetFile) => {
    set({ exportTargetFile });
  },

  setMoveTargetNode: (moveTargetNode) => {
    set({ moveTargetNode });
  },

  triggerSidebarAction: (type, targetPath) => {
    set({
      isLeftSidebarOpen: true,
      sidebarTab: 'files',
      pendingSidebarAction: { type, targetPath, nonce: Date.now() },
    });
  },

  clearSidebarAction: () => {
    set({ pendingSidebarAction: null });
  },

  resetUILayout: () => {
    const defaults = { isLeftSidebarOpen: true, isRightPanelOpen: false };
    set({
      activeDestination: 'workspace',
      ...defaults,
      leftSidebarWidth: 240,
      sidebarTab: 'files',
      settingsTab: 'appearance',
      isContextPopoverOpen: false,
      zoomLevel: 100,
      layoutMode: 'paginated',
      pageSize: 'A4',
      pageCount: 1,
      isFocusMode: false,
      cursorPosition: { line: 1, column: 1 },
      liveStats: { wordCount: 0, charCount: 0 },
      isCommandPaletteOpen: false,
      isTrashModalOpen: false,
      isStatsModalOpen: false,
      exportTargetFile: null,
      moveTargetNode: null,
      pendingSidebarAction: null,
      _prevLeftSidebarOpen: true,
      _prevRightPanelOpen: false,
    });
    useChatStore.getState().setChatPanelOpen(false);
    saveStoredLayout(defaults);
    saveStoredSidebarWidth(248);
    saveStoredZoom(100);
    saveStoredLayoutMode('paginated');
    saveStoredPageSize('A4');
  },
}));
