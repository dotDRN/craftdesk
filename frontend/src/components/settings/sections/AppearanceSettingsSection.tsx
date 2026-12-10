import React from 'react';
import { Sun, Moon, BookOpen, Leaf, Check, RotateCcw } from 'lucide-react';
import { useThemeStore, THEMES, type ThemeMode } from '../../../stores/useThemeStore';
import { useSettingsStore, type UIDensity } from '../../../stores/useSettingsStore';
import { useToastStore } from '../../../stores/useToastStore';
import {
  SettingRow,
  SettingSlider,
  SettingToggle,
  SettingsGroupCard,
  SettingsSectionHeader,
} from '../SettingsControls';

const THEME_ICONS: Record<ThemeMode, React.ReactNode> = {
  light: <Sun size={18} className="text-amber-500" />,
  dark: <Moon size={18} className="text-sky-400" />,
  sepia: <BookOpen size={18} className="text-amber-700" />,
  sage: <Leaf size={18} className="text-emerald-600" />,
};

const SCALE_PRESETS = [85, 100, 115, 125, 150];
const DENSITY_OPTIONS: Array<{ value: UIDensity; label: string; hint: string }> = [
  { value: 'compact', label: 'Compact', hint: 'Tighter chrome & tree spacing' },
  { value: 'comfortable', label: 'Comfortable', hint: 'Balanced default spacing' },
  { value: 'spacious', label: 'Spacious', hint: 'Extra breathing room' },
];

export const AppearanceSettingsSection: React.FC = () => {
  const { theme, setTheme } = useThemeStore();
  const appearance = useSettingsStore((s) => s.appearance);
  const updateSection = useSettingsStore((s) => s.updateSection);
  const resetSection = useSettingsStore((s) => s.resetSection);
  const resetUiScale = useSettingsStore((s) => s.resetUiScale);
  const addToast = useToastStore((s) => s.addToast);

  const effectiveRootPx = Math.round(((appearance.uiFontSizePx * appearance.uiScale) / 100) * 10) / 10;

  return (
    <div data-testid="appearance-settings-section" className="flex flex-col gap-6">
      <SettingsSectionHeader
        title="Appearance & Interface Scaling"
        description="Customize color palette, global interface zoom, base typography size, density, and visible workspace chrome."
        onReset={() => {
          resetSection('appearance');
          addToast('Appearance settings reset to defaults', { type: 'info' });
        }}
        resetTestId="reset-appearance-settings-btn"
      />

      {/* Global App UI Scale & Font Size */}
      <SettingsGroupCard
        title="Interface Scale & Typography"
        description="Scale the entire studio UI (sidebar, menus, chat, dialogs) independently of document canvas zoom."
      >
        <div className="py-2 flex flex-col gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-[var(--text-primary)]">
                Global UI Zoom Scale
              </div>
              <div className="text-[11px] text-[var(--text-muted)]">
                Browser-like scaling across all panels ({appearance.uiScale}% · {effectiveRootPx}px effective root).
              </div>
            </div>
            <div className="flex items-center gap-2">
              <SettingSlider
                id="setting-ui-scale"
                testId="slider-ui-scale"
                ariaLabel="Global UI Zoom Scale"
                value={appearance.uiScale}
                min={75}
                max={150}
                step={5}
                suffix="%"
                onChange={(val) => updateSection('appearance', { uiScale: val })}
              />
              <button
                type="button"
                onClick={() => resetUiScale()}
                data-testid="reset-ui-scale-btn"
                title="Reset UI zoom to 100%"
                className="p-1.5 rounded-md border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--accent-subtle)] cursor-pointer"
              >
                <RotateCcw size={12} />
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {SCALE_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                data-testid={`ui-scale-preset-${preset}`}
                onClick={() => updateSection('appearance', { uiScale: preset })}
                className={`px-2.5 py-1 rounded-md text-[11px] font-mono border transition-colors cursor-pointer ${
                  appearance.uiScale === preset
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-subtle)] text-[var(--accent-text)] font-semibold'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {preset}%
              </button>
            ))}
          </div>
        </div>

        <SettingRow
          label="Base Interface Font Size"
          description="Base UI font size before zoom scaling is applied (12px–20px)."
          htmlFor="setting-ui-font-size"
        >
          <SettingSlider
            id="setting-ui-font-size"
            testId="slider-ui-font-size"
            ariaLabel="Base Interface Font Size"
            value={appearance.uiFontSizePx}
            min={12}
            max={20}
            step={1}
            suffix="px"
            onChange={(val) => updateSection('appearance', { uiFontSizePx: val })}
          />
        </SettingRow>

        <SettingRow
          label="Interface Density"
          description="Controls padding and vertical spacing density across studio controls."
        >
          <div className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5">
            {DENSITY_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                data-testid={`density-option-${opt.value}`}
                title={opt.hint}
                onClick={() => updateSection('appearance', { density: opt.value })}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  appearance.density === opt.value
                    ? 'bg-[var(--accent-primary)] text-white shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </SettingRow>
      </SettingsGroupCard>

      {/* Chrome & Accessibility Toggles */}
      <SettingsGroupCard title="Workspace Chrome & Motion">
        <SettingRow
          label="Show Top Menu Bar"
          description="Display the File / Edit / View / Insert / Format / Tools / Window menu bar above the workspace."
          htmlFor="setting-show-menubar"
        >
          <SettingToggle
            id="setting-show-menubar"
            testId="toggle-show-menubar"
            ariaLabel="Show Top Menu Bar"
            checked={appearance.showMenuBar}
            onChange={(checked) => updateSection('appearance', { showMenuBar: checked })}
          />
        </SettingRow>

        <SettingRow
          label="Show Bottom Status Bar"
          description="Display word count, cursor coordinates, autosave status, and zoom selector at the bottom."
          htmlFor="setting-show-statusbar"
        >
          <SettingToggle
            id="setting-show-statusbar"
            testId="toggle-show-statusbar"
            ariaLabel="Show Bottom Status Bar"
            checked={appearance.showStatusBar}
            onChange={(checked) => updateSection('appearance', { showStatusBar: checked })}
          />
        </SettingRow>

        <SettingRow
          label="Show Page Headers & Footers"
          description="Display document title and 'Page X of Y' footers on paginated sheets."
          htmlFor="setting-show-page-hf"
        >
          <SettingToggle
            id="setting-show-page-hf"
            testId="toggle-show-page-hf"
            ariaLabel="Show Page Headers and Footers"
            checked={appearance.showPageHeadersFooters}
            onChange={(checked) => updateSection('appearance', { showPageHeadersFooters: checked })}
          />
        </SettingRow>

        <SettingRow
          label="Reduce Motion"
          description="Minimize UI animations and transitions throughout the studio."
          htmlFor="setting-reduced-motion"
        >
          <SettingToggle
            id="setting-reduced-motion"
            testId="toggle-reduced-motion"
            ariaLabel="Reduce Motion"
            checked={appearance.reducedMotion}
            onChange={(checked) => updateSection('appearance', { reducedMotion: checked })}
          />
        </SettingRow>
      </SettingsGroupCard>

      {/* Theme Palette */}
      <div className="flex flex-col gap-3">
        <div>
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">Theme Palette</h3>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Select a color palette for application chrome, desk canvas, and paper sheet. Theme changes apply instantly and never alter saved manuscripts.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {(Object.keys(THEMES) as ThemeMode[]).map((key) => {
            const item = THEMES[key];
            const isSelected = theme === key;

            return (
              <button
                key={key}
                type="button"
                data-testid={`theme-card-${key}`}
                onClick={() => setTheme(key)}
                className={`flex flex-col text-left p-4 rounded-xl border-2 transition-all cursor-pointer relative bg-[var(--bg-surface)] ${
                  isSelected
                    ? 'border-[var(--accent-primary)] shadow-md ring-2 ring-[var(--accent-primary)]/20'
                    : 'border-[var(--border-subtle)] hover:border-[var(--accent-primary)]/50 shadow-xs'
                }`}
              >
                <div
                  className="w-full h-24 rounded-lg mb-3 p-2.5 flex items-center justify-center relative overflow-hidden border border-black/5"
                  style={{ backgroundColor: item.deskBg }}
                >
                  <div
                    className="w-32 h-16 rounded shadow-xs p-2 flex flex-col justify-between"
                    style={{ backgroundColor: item.paperBg }}
                  >
                    <div className="space-y-1">
                      <div
                        className="w-16 h-1.5 rounded-full"
                        style={{ backgroundColor: item.accentColor }}
                      />
                      <div
                        className="w-24 h-1 rounded-full opacity-60"
                        style={{ backgroundColor: item.textColor }}
                      />
                      <div
                        className="w-20 h-1 rounded-full opacity-40"
                        style={{ backgroundColor: item.textColor }}
                      />
                    </div>
                    <div className="flex justify-end">
                      <div
                        className="w-4 h-1 rounded-full"
                        style={{ backgroundColor: item.accentColor }}
                      />
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between mb-1">
                  <div className="flex items-center gap-2">
                    {THEME_ICONS[key]}
                    <span className="font-semibold text-sm text-[var(--text-primary)]">
                      {item.name}
                    </span>
                  </div>
                  {isSelected && (
                    <span className="flex items-center gap-1 text-[11px] font-semibold text-[var(--accent-primary)] bg-[var(--accent-subtle)] px-2 py-0.5 rounded-full">
                      <Check size={12} /> Active
                    </span>
                  )}
                </div>

                <p className="text-xs text-[var(--text-secondary)] font-medium mb-1">
                  {item.subtitle}
                </p>
                <p className="text-xs text-[var(--text-muted)] line-clamp-2">
                  {item.description}
                </p>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
