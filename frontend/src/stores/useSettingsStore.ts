import { create } from 'zustand';
import { apiClient } from '../api/client';
import { THEMES, type ThemeMode, useThemeStore } from './useThemeStore';

export type UIDensity = 'compact' | 'comfortable' | 'spacious';
export type SettingsSectionKey =
  | 'general'
  | 'appearance'
  | 'editor'
  | 'layout'
  | 'files'
  | 'ai';

export interface GeneralSettings {
  maxRecentProjects: number;
  toastDurationMs: number;
  maxVisibleToasts: number;
  searchDebounceMs: number;
  searchMaxMatchesPerFile: number;
}

export interface AppearanceSettings {
  uiScale: number;
  uiFontSizePx: number;
  density: UIDensity;
  showMenuBar: boolean;
  showStatusBar: boolean;
  showPageHeadersFooters: boolean;
  reducedMotion: boolean;
}

export interface EditorSettings {
  defaultFontFamily: string;
  defaultFontSizePt: number;
  defaultLineSpacing: number;
  continuousMaxWidthPx: number;
  defaultZoom: number;
  minZoom: number;
  maxZoom: number;
  zoomStep: 5 | 10 | 25;
  readingSpeedWpm: number;
  speakingSpeedWpm: number;
  spellCheck: boolean;
}

export interface PageLayoutSettings {
  defaultLayoutMode: 'paginated' | 'continuous';
  defaultPageSize: 'A4' | 'Letter';
  marginTopPx: number;
  marginBottomPx: number;
  marginLeftPx: number;
  marginRightPx: number;
  pageGapPx: number;
  headingOrphanThresholdPx: number;
}

export type NewFileExtension = '.md' | '.txt' | '.html' | '.rtf' | '.docx';
export type ExportFileFormat = 'docx' | 'md' | 'txt' | 'html' | 'rtf';
export type TreeSortMode = 'nameAsc' | 'nameDesc' | 'type';

export interface FilesSettings {
  trashRetentionDays: number;
  trashWarningDays: number;
  autoSaveEnabled: boolean;
  autoSaveDelayMs: number;
  draftSaveDelayMs: number;
  defaultNewFileExtension: NewFileExtension;
  defaultExportFormat: ExportFileFormat;
  createStarterFileByDefault: boolean;
  starterFileName: string;
  confirmBeforeTrashFile: boolean;
  confirmBeforeTrashFolder: boolean;
  folderAutoExpandDelayMs: number;
  dragThresholdPx: number;
  defaultSortMode: TreeSortMode;
  ignoredFolders: string[];
}

export interface AIContextSettings {
  maxContextTokens: number;
  maxUploadFileSizeMb: number;
  maxContextFileWords: number;
  activeDocExcerptChars: number;
  otherTabsExcerptChars: number;
  readFileMaxChars: number;
  retrievalTopK: number;
}

export interface BackendRuntimeSettings {
  chunk_target_tokens: number;
  chunk_max_tokens: number;
  default_model_context_window: number;
  retrieval_default_top_k: number;
  web_search_max_results: number;
  token_safety_margin: number;
  stream_idle_timeout_sec: number;
  default_temperature: number;
  cross_thread_memory_enabled: boolean;
  cross_thread_max_age_days: number;
}

export interface BackendSettingBound {
  min?: number;
  max?: number;
  step?: number;
  type: 'int' | 'float' | 'bool';
}

export interface AppSettingsSnapshot {
  general: GeneralSettings;
  appearance: AppearanceSettings;
  editor: EditorSettings;
  layout: PageLayoutSettings;
  files: FilesSettings;
  ai: AIContextSettings;
}

export const SYSTEM_IGNORED_FOLDERS = ['.git', '.studio', 'node_modules', '.trash'] as const;
const SETTINGS_STORAGE_KEY = 'writing-studio-settings-v1';

export const DEFAULT_APP_SETTINGS: AppSettingsSnapshot = {
  general: {
    maxRecentProjects: 40,
    toastDurationMs: 3500,
    maxVisibleToasts: 5,
    searchDebounceMs: 180,
    searchMaxMatchesPerFile: 12,
  },
  appearance: {
    uiScale: 100,
    uiFontSizePx: 16,
    density: 'comfortable',
    showMenuBar: true,
    showStatusBar: true,
    showPageHeadersFooters: true,
    reducedMotion: false,
  },
  editor: {
    defaultFontFamily: 'Inter, system-ui, sans-serif',
    defaultFontSizePt: 11,
    defaultLineSpacing: 1.5,
    continuousMaxWidthPx: 768,
    defaultZoom: 100,
    minZoom: 70,
    maxZoom: 150,
    zoomStep: 10,
    readingSpeedWpm: 200,
    speakingSpeedWpm: 130,
    spellCheck: true,
  },
  layout: {
    defaultLayoutMode: 'paginated',
    defaultPageSize: 'A4',
    marginTopPx: 72,
    marginBottomPx: 72,
    marginLeftPx: 72,
    marginRightPx: 72,
    pageGapPx: 24,
    headingOrphanThresholdPx: 110,
  },
  files: {
    trashRetentionDays: 30,
    trashWarningDays: 3,
    autoSaveEnabled: true,
    autoSaveDelayMs: 1000,
    draftSaveDelayMs: 500,
    defaultNewFileExtension: '.md',
    defaultExportFormat: 'docx',
    createStarterFileByDefault: true,
    starterFileName: 'Chapter 1.md',
    confirmBeforeTrashFile: false,
    confirmBeforeTrashFolder: true,
    folderAutoExpandDelayMs: 600,
    dragThresholdPx: 6,
    defaultSortMode: 'nameAsc',
    ignoredFolders: [],
  },
  ai: {
    maxContextTokens: 8192,
    maxUploadFileSizeMb: 10,
    maxContextFileWords: 50000,
    activeDocExcerptChars: 32000,
    otherTabsExcerptChars: 4000,
    readFileMaxChars: 16000,
    retrievalTopK: 8,
  },
};

function clampInt(val: unknown, fallback: number, min: number, max: number): number {
  const num = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function clampFloat(val: unknown, fallback: number, min: number, max: number, precision = 2): number {
  const num = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(num)) return fallback;
  const clamped = Math.max(min, Math.min(max, num));
  const factor = 10 ** precision;
  return Math.round(clamped * factor) / factor;
}

function normalizeBool(val: unknown, fallback: boolean): boolean {
  return typeof val === 'boolean' ? val : fallback;
}

function normalizeGeneral(raw?: Partial<GeneralSettings>): GeneralSettings {
  const d = DEFAULT_APP_SETTINGS.general;
  return {
    maxRecentProjects: clampInt(raw?.maxRecentProjects, d.maxRecentProjects, 5, 100),
    toastDurationMs: clampInt(raw?.toastDurationMs, d.toastDurationMs, 1500, 10000),
    maxVisibleToasts: clampInt(raw?.maxVisibleToasts, d.maxVisibleToasts, 1, 8),
    searchDebounceMs: clampInt(raw?.searchDebounceMs, d.searchDebounceMs, 50, 600),
    searchMaxMatchesPerFile: clampInt(raw?.searchMaxMatchesPerFile, d.searchMaxMatchesPerFile, 5, 100),
  };
}

function normalizeAppearance(raw?: Partial<AppearanceSettings>): AppearanceSettings {
  const d = DEFAULT_APP_SETTINGS.appearance;
  const density: UIDensity =
    raw?.density === 'compact' || raw?.density === 'comfortable' || raw?.density === 'spacious'
      ? raw.density
      : d.density;
  return {
    uiScale: clampInt(raw?.uiScale, d.uiScale, 75, 150),
    uiFontSizePx: clampInt(raw?.uiFontSizePx, d.uiFontSizePx, 12, 20),
    density,
    showMenuBar: normalizeBool(raw?.showMenuBar, d.showMenuBar),
    showStatusBar: normalizeBool(raw?.showStatusBar, d.showStatusBar),
    showPageHeadersFooters: normalizeBool(raw?.showPageHeadersFooters, d.showPageHeadersFooters),
    reducedMotion: normalizeBool(raw?.reducedMotion, d.reducedMotion),
  };
}

function normalizeEditor(raw?: Partial<EditorSettings>): EditorSettings {
  const d = DEFAULT_APP_SETTINGS.editor;
  let minZoom = clampInt(raw?.minZoom, d.minZoom, 50, 100);
  let maxZoom = clampInt(raw?.maxZoom, d.maxZoom, 110, 250);
  if (minZoom >= maxZoom) {
    minZoom = Math.min(minZoom, maxZoom - 10);
  }
  const defaultZoom = clampInt(raw?.defaultZoom, d.defaultZoom, minZoom, maxZoom);
  const zoomStep: 5 | 10 | 25 =
    raw?.zoomStep === 5 || raw?.zoomStep === 10 || raw?.zoomStep === 25
      ? raw.zoomStep
      : d.zoomStep;
  const defaultFontFamily =
    typeof raw?.defaultFontFamily === 'string' && raw.defaultFontFamily.trim()
      ? raw.defaultFontFamily.trim()
      : d.defaultFontFamily;

  return {
    defaultFontFamily,
    defaultFontSizePt: clampInt(raw?.defaultFontSizePt, d.defaultFontSizePt, 8, 36),
    defaultLineSpacing: clampFloat(raw?.defaultLineSpacing, d.defaultLineSpacing, 1.0, 3.0, 2),
    continuousMaxWidthPx: clampInt(raw?.continuousMaxWidthPx, d.continuousMaxWidthPx, 560, 1200),
    defaultZoom,
    minZoom,
    maxZoom,
    zoomStep,
    readingSpeedWpm: clampInt(raw?.readingSpeedWpm, d.readingSpeedWpm, 100, 500),
    speakingSpeedWpm: clampInt(raw?.speakingSpeedWpm, d.speakingSpeedWpm, 80, 250),
    spellCheck: normalizeBool(raw?.spellCheck, d.spellCheck),
  };
}

function normalizeLayout(raw?: Partial<PageLayoutSettings>): PageLayoutSettings {
  const d = DEFAULT_APP_SETTINGS.layout;
  return {
    defaultLayoutMode:
      raw?.defaultLayoutMode === 'continuous' || raw?.defaultLayoutMode === 'paginated'
        ? raw.defaultLayoutMode
        : d.defaultLayoutMode,
    defaultPageSize:
      raw?.defaultPageSize === 'A4' || raw?.defaultPageSize === 'Letter'
        ? raw.defaultPageSize
        : d.defaultPageSize,
    marginTopPx: clampInt(raw?.marginTopPx, d.marginTopPx, 24, 144),
    marginBottomPx: clampInt(raw?.marginBottomPx, d.marginBottomPx, 24, 144),
    marginLeftPx: clampInt(raw?.marginLeftPx, d.marginLeftPx, 24, 144),
    marginRightPx: clampInt(raw?.marginRightPx, d.marginRightPx, 24, 144),
    pageGapPx: clampInt(raw?.pageGapPx, d.pageGapPx, 8, 64),
    headingOrphanThresholdPx: clampInt(
      raw?.headingOrphanThresholdPx,
      d.headingOrphanThresholdPx,
      40,
      240,
    ),
  };
}

function normalizeFiles(raw?: Partial<FilesSettings>): FilesSettings {
  const d = DEFAULT_APP_SETTINGS.files;
  const ext =
    raw?.defaultNewFileExtension === '.md' ||
    raw?.defaultNewFileExtension === '.txt' ||
    raw?.defaultNewFileExtension === '.html' ||
    raw?.defaultNewFileExtension === '.rtf' ||
    raw?.defaultNewFileExtension === '.docx'
      ? raw.defaultNewFileExtension
      : d.defaultNewFileExtension;
  const exportFmt =
    raw?.defaultExportFormat === 'docx' ||
    raw?.defaultExportFormat === 'md' ||
    raw?.defaultExportFormat === 'txt' ||
    raw?.defaultExportFormat === 'html' ||
    raw?.defaultExportFormat === 'rtf'
      ? raw.defaultExportFormat
      : d.defaultExportFormat;
  const defaultSortMode: TreeSortMode =
    raw?.defaultSortMode === 'nameAsc' ||
    raw?.defaultSortMode === 'nameDesc' ||
    raw?.defaultSortMode === 'type'
      ? raw.defaultSortMode
      : d.defaultSortMode;

  const starterFileName =
    typeof raw?.starterFileName === 'string' && raw.starterFileName.trim()
      ? raw.starterFileName.trim().slice(0, 120)
      : d.starterFileName;

  const systemSet = new Set<string>(SYSTEM_IGNORED_FOLDERS);
  const ignoredFolders = Array.isArray(raw?.ignoredFolders)
    ? Array.from(
        new Set(
          raw.ignoredFolders
            .filter((item): item is string => typeof item === 'string')
            .map((item) => item.trim())
            .filter((item) => item.length > 0 && !systemSet.has(item)),
        ),
      )
    : [...d.ignoredFolders];

  return {
    trashRetentionDays: clampInt(raw?.trashRetentionDays, d.trashRetentionDays, 0, 365),
    trashWarningDays: clampInt(raw?.trashWarningDays, d.trashWarningDays, 1, 14),
    autoSaveEnabled: normalizeBool(raw?.autoSaveEnabled, d.autoSaveEnabled),
    autoSaveDelayMs: clampInt(raw?.autoSaveDelayMs, d.autoSaveDelayMs, 300, 10000),
    draftSaveDelayMs: clampInt(raw?.draftSaveDelayMs, d.draftSaveDelayMs, 200, 5000),
    defaultNewFileExtension: ext,
    defaultExportFormat: exportFmt,
    createStarterFileByDefault: normalizeBool(
      raw?.createStarterFileByDefault,
      d.createStarterFileByDefault,
    ),
    starterFileName,
    confirmBeforeTrashFile: normalizeBool(raw?.confirmBeforeTrashFile, d.confirmBeforeTrashFile),
    confirmBeforeTrashFolder: normalizeBool(
      raw?.confirmBeforeTrashFolder,
      d.confirmBeforeTrashFolder,
    ),
    folderAutoExpandDelayMs: clampInt(
      raw?.folderAutoExpandDelayMs,
      d.folderAutoExpandDelayMs,
      200,
      1500,
    ),
    dragThresholdPx: clampInt(raw?.dragThresholdPx, d.dragThresholdPx, 3, 16),
    defaultSortMode,
    ignoredFolders,
  };
}

function normalizeAI(raw?: Partial<AIContextSettings>): AIContextSettings {
  const d = DEFAULT_APP_SETTINGS.ai;
  return {
    maxContextTokens: clampInt(raw?.maxContextTokens, d.maxContextTokens, 2048, 128000),
    maxUploadFileSizeMb: clampInt(raw?.maxUploadFileSizeMb, d.maxUploadFileSizeMb, 1, 50),
    maxContextFileWords: clampInt(raw?.maxContextFileWords, d.maxContextFileWords, 5000, 250000),
    activeDocExcerptChars: clampInt(
      raw?.activeDocExcerptChars,
      d.activeDocExcerptChars,
      4000,
      128000,
    ),
    otherTabsExcerptChars: clampInt(
      raw?.otherTabsExcerptChars,
      d.otherTabsExcerptChars,
      1000,
      32000,
    ),
    readFileMaxChars: clampInt(raw?.readFileMaxChars, d.readFileMaxChars, 4000, 64000),
    retrievalTopK: clampInt(raw?.retrievalTopK, d.retrievalTopK, 2, 24),
  };
}

function normalizeSnapshot(raw?: Partial<AppSettingsSnapshot> | null): AppSettingsSnapshot {
  return {
    general: normalizeGeneral(raw?.general),
    appearance: normalizeAppearance(raw?.appearance),
    editor: normalizeEditor(raw?.editor),
    layout: normalizeLayout(raw?.layout),
    files: normalizeFiles(raw?.files),
    ai: normalizeAI(raw?.ai),
  };
}

export function applyAppearanceSettingsToDOM(appearance: AppearanceSettings): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const computedPx = Math.round(((appearance.uiFontSizePx * appearance.uiScale) / 100) * 100) / 100;
  root.style.fontSize = `${computedPx}px`;
  root.setAttribute('data-density', appearance.density);
  root.setAttribute('data-reduced-motion', appearance.reducedMotion ? 'true' : 'false');
}

function loadPersistedSettings(): AppSettingsSnapshot {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<AppSettingsSnapshot>;
        return normalizeSnapshot(parsed);
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return normalizeSnapshot(DEFAULT_APP_SETTINGS);
}

function savePersistedSettings(snapshot: AppSettingsSnapshot): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(snapshot));
    }
  } catch {
    // Ignore storage write errors
  }
}

export interface SettingsStoreState extends AppSettingsSnapshot {
  backendSettings: BackendRuntimeSettings | null;
  backendDefaults: BackendRuntimeSettings | null;
  backendBounds: Record<string, BackendSettingBound> | null;
  backendLoading: boolean;
  backendSaving: boolean;
  backendError: string | null;

  updateSection: <K extends SettingsSectionKey>(
    section: K,
    partial: Partial<AppSettingsSnapshot[K]>,
  ) => void;
  stepUiScale: (delta: number) => void;
  resetUiScale: () => void;
  resetSection: (section: SettingsSectionKey) => void;
  resetAll: () => void;
  exportSettingsJson: () => string;
  importSettingsJson: (raw: string) => { ok: boolean; error?: string };

  fetchBackendSettings: () => Promise<void>;
  updateBackendSettings: (patch: Partial<BackendRuntimeSettings>) => Promise<boolean>;
  resetBackendSettings: () => Promise<boolean>;
}

const initialSettings = loadPersistedSettings();
applyAppearanceSettingsToDOM(initialSettings.appearance);

export const useSettingsStore = create<SettingsStoreState>((set, get) => ({
  ...initialSettings,
  backendSettings: null,
  backendDefaults: null,
  backendBounds: null,
  backendLoading: false,
  backendSaving: false,
  backendError: null,

  updateSection: (section, partial) => {
    const state = get();
    const currentSnapshot: AppSettingsSnapshot = {
      general: state.general,
      appearance: state.appearance,
      editor: state.editor,
      layout: state.layout,
      files: state.files,
      ai: state.ai,
    };

    const mergedSection = { ...currentSnapshot[section], ...partial };
    const nextSnapshot = normalizeSnapshot({
      ...currentSnapshot,
      [section]: mergedSection,
    });

    if (section === 'appearance') {
      applyAppearanceSettingsToDOM(nextSnapshot.appearance);
    }
    savePersistedSettings(nextSnapshot);
    set(nextSnapshot);
  },

  stepUiScale: (delta) => {
    const curr = get().appearance.uiScale;
    get().updateSection('appearance', { uiScale: curr + delta });
  },

  resetUiScale: () => {
    get().updateSection('appearance', { uiScale: DEFAULT_APP_SETTINGS.appearance.uiScale });
  },

  resetSection: (section) => {
    const state = get();
    const currentSnapshot: AppSettingsSnapshot = {
      general: state.general,
      appearance: state.appearance,
      editor: state.editor,
      layout: state.layout,
      files: state.files,
      ai: state.ai,
    };
    const nextSnapshot = normalizeSnapshot({
      ...currentSnapshot,
      [section]: DEFAULT_APP_SETTINGS[section],
    });
    if (section === 'appearance') {
      applyAppearanceSettingsToDOM(nextSnapshot.appearance);
    }
    savePersistedSettings(nextSnapshot);
    set(nextSnapshot);
  },

  resetAll: () => {
    const fresh = normalizeSnapshot(DEFAULT_APP_SETTINGS);
    applyAppearanceSettingsToDOM(fresh.appearance);
    savePersistedSettings(fresh);
    set(fresh);
  },

  exportSettingsJson: () => {
    const s = get();
    const theme = useThemeStore.getState().theme;
    return JSON.stringify(
      {
        version: 1,
        exportedAt: new Date().toISOString(),
        theme,
        settings: {
          general: s.general,
          appearance: s.appearance,
          editor: s.editor,
          layout: s.layout,
          files: s.files,
          ai: s.ai,
        },
      },
      null,
      2,
    );
  },

  importSettingsJson: (raw) => {
    try {
      const parsed = JSON.parse(raw) as {
        version?: number;
        theme?: string;
        settings?: Partial<AppSettingsSnapshot>;
      } & Partial<AppSettingsSnapshot>;

      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { ok: false, error: 'Invalid settings file: expected a JSON object.' };
      }

      const candidate = parsed.settings && typeof parsed.settings === 'object'
        ? parsed.settings
        : parsed;

      const hasKnownSection = ['general', 'appearance', 'editor', 'layout', 'files', 'ai'].some(
        (key) => key in candidate && typeof (candidate as Record<string, unknown>)[key] === 'object',
      );
      if (!hasKnownSection) {
        return { ok: false, error: 'No valid settings sections found in file.' };
      }

      const next = normalizeSnapshot(candidate);
      applyAppearanceSettingsToDOM(next.appearance);
      savePersistedSettings(next);
      set(next);

      if (typeof parsed.theme === 'string' && parsed.theme in THEMES) {
        useThemeStore.getState().setTheme(parsed.theme as ThemeMode);
      }
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Could not parse JSON settings file.' };
    }
  },

  fetchBackendSettings: async () => {
    set({ backendLoading: true, backendError: null });
    try {
      const res = await apiClient.get('/settings');
      set({
        backendSettings: res.settings ?? null,
        backendDefaults: res.defaults ?? null,
        backendBounds: res.bounds ?? null,
        backendLoading: false,
      });
    } catch (err: any) {
      set({
        backendLoading: false,
        backendError: err?.message || 'Unable to load backend runtime settings.',
      });
    }
  },

  updateBackendSettings: async (patch) => {
    set({ backendSaving: true, backendError: null });
    try {
      const res = await apiClient.put('/settings', patch);
      set({
        backendSettings: res.settings ?? null,
        backendDefaults: res.defaults ?? null,
        backendBounds: res.bounds ?? null,
        backendSaving: false,
      });
      return true;
    } catch (err: any) {
      set({
        backendSaving: false,
        backendError: err?.message || 'Failed to save backend runtime settings.',
      });
      return false;
    }
  },

  resetBackendSettings: async () => {
    set({ backendSaving: true, backendError: null });
    try {
      const res = await apiClient.post('/settings/reset');
      set({
        backendSettings: res.settings ?? null,
        backendDefaults: res.defaults ?? null,
        backendBounds: res.bounds ?? null,
        backendSaving: false,
      });
      return true;
    } catch (err: any) {
      set({
        backendSaving: false,
        backendError: err?.message || 'Failed to reset backend runtime settings.',
      });
      return false;
    }
  },
}));
