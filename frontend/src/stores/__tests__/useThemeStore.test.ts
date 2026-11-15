import { describe, it, expect, beforeEach } from 'vitest';
import { useThemeStore, THEMES, type ThemeMode } from '../useThemeStore';

describe('Phase 3: Theme System & Design Tokens - Store & DOM Integration', () => {
  beforeEach(() => {
    localStorage.clear();
    useThemeStore.setState({ theme: 'light' });
    document.documentElement.removeAttribute('data-theme');
  });

  it('initializes with default light theme and sets data-theme attribute on document', () => {
    expect(useThemeStore.getState().theme).toBe('light');
    useThemeStore.getState().setTheme('light');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  });

  it('cycles through all 4 master palettes and updates DOM data-theme attribute', () => {
    const themes: ThemeMode[] = ['dark', 'sepia', 'sage', 'light'];

    for (const theme of themes) {
      useThemeStore.getState().setTheme(theme);
      expect(useThemeStore.getState().theme).toBe(theme);
      expect(document.documentElement.getAttribute('data-theme')).toBe(theme);
    }
  });

  it('provides complete metadata for all 4 palettes meeting design specification', () => {
    const keys: ThemeMode[] = ['light', 'dark', 'sepia', 'sage'];

    for (const key of keys) {
      const info = THEMES[key];
      expect(info).toBeDefined();
      expect(info.id).toBe(key);
      expect(info.name).toBeTruthy();
      expect(info.deskBg).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(info.paperBg).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(info.textColor).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(info.accentColor).toMatch(/^#[0-9A-Fa-f]{6}$/);
    }
  });
});
