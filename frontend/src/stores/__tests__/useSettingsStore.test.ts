import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  DEFAULT_APP_SETTINGS,
  applyAppearanceSettingsToDOM,
  useSettingsStore,
} from '../useSettingsStore';
import { useThemeStore } from '../useThemeStore';

describe('useSettingsStore', () => {
  beforeEach(() => {
    window.localStorage?.clear();
    useSettingsStore.getState().resetAll();
    useThemeStore.getState().setTheme('light');
  });

  afterEach(() => {
    useSettingsStore.getState().resetAll();
    document.documentElement.style.fontSize = '';
    document.documentElement.removeAttribute('data-density');
    document.documentElement.removeAttribute('data-reduced-motion');
  });

  it('initializes with default values and clamps out-of-range updates', () => {
    const store = useSettingsStore.getState();
    expect(store.files.trashRetentionDays).toBe(30);
    expect(store.appearance.uiScale).toBe(100);
    expect(store.appearance.uiFontSizePx).toBe(16);

    store.updateSection('appearance', { uiScale: 500, uiFontSizePx: 2 });
    expect(useSettingsStore.getState().appearance.uiScale).toBe(150);
    expect(useSettingsStore.getState().appearance.uiFontSizePx).toBe(12);

    store.updateSection('files', { trashRetentionDays: -5 });
    expect(useSettingsStore.getState().files.trashRetentionDays).toBe(0);

    store.updateSection('files', { trashRetentionDays: 999 });
    expect(useSettingsStore.getState().files.trashRetentionDays).toBe(365);
  });

  it('enforces minZoom < maxZoom and clamps defaultZoom inside bounds', () => {
    const store = useSettingsStore.getState();
    store.updateSection('editor', { minZoom: 90, maxZoom: 120, defaultZoom: 180 });
    const ed = useSettingsStore.getState().editor;
    expect(ed.minZoom).toBe(90);
    expect(ed.maxZoom).toBe(120);
    expect(ed.defaultZoom).toBe(120);
  });

  it('applies global UI scale, font size, density, and reducedMotion to documentElement', () => {
    const store = useSettingsStore.getState();
    store.updateSection('appearance', {
      uiScale: 125,
      uiFontSizePx: 16,
      density: 'compact',
      reducedMotion: true,
    });

    expect(document.documentElement.style.fontSize).toBe('20px');
    expect(document.documentElement.getAttribute('data-density')).toBe('compact');
    expect(document.documentElement.getAttribute('data-reduced-motion')).toBe('true');

    store.stepUiScale(-25);
    expect(useSettingsStore.getState().appearance.uiScale).toBe(100);
    expect(document.documentElement.style.fontSize).toBe('16px');

    applyAppearanceSettingsToDOM(DEFAULT_APP_SETTINGS.appearance);
    expect(document.documentElement.style.fontSize).toBe('16px');
  });

  it('exports and imports JSON settings safely and rejects malformed input', () => {
    const store = useSettingsStore.getState();
    store.updateSection('editor', { readingSpeedWpm: 260 });
    store.updateSection('files', { trashRetentionDays: 14 });
    useThemeStore.getState().setTheme('sepia');

    const exported = useSettingsStore.getState().exportSettingsJson();
    useSettingsStore.getState().resetAll();
    useThemeStore.getState().setTheme('light');

    expect(useSettingsStore.getState().editor.readingSpeedWpm).toBe(200);

    const res = useSettingsStore.getState().importSettingsJson(exported);
    expect(res.ok).toBe(true);
    expect(useSettingsStore.getState().editor.readingSpeedWpm).toBe(260);
    expect(useSettingsStore.getState().files.trashRetentionDays).toBe(14);
    expect(useThemeStore.getState().theme).toBe('sepia');

    const bad = useSettingsStore.getState().importSettingsJson('{not valid');
    expect(bad.ok).toBe(false);
    expect(bad.error).toBeTruthy();

    const emptyObj = useSettingsStore.getState().importSettingsJson('{"foo": 123}');
    expect(emptyObj.ok).toBe(false);
  });
});
